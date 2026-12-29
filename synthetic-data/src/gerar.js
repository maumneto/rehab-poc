// Gera os pacientes com o Synthea e seleciona os recursos usados pela PoC.
//
// Uso: npm run dados:gerar -- [--pacientes 100] [--recursos 50 | todos]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { PASTA, SHA256_PADRAO, SYNTHEA } from "./parametros.js";
import { selecionar } from "./selecao.js";

async function sha256(arquivo) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(arquivo), hash);
  return hash.digest("hex");
}

async function obterSynthea() {
  const jar = path.join(PASTA, `synthea-${SYNTHEA.versao}.jar`);
  if (!existsSync(jar)) {
    console.log("Baixando o Synthea (cerca de 190 MB)...");
    const resposta = await fetch(SYNTHEA.url);
    if (!resposta.ok) throw new Error(`download do Synthea: HTTP ${resposta.status}`);
    await pipeline(Readable.fromWeb(resposta.body), createWriteStream(`${jar}.parcial`));
    renameSync(`${jar}.parcial`, jar);
  }
  const obtido = await sha256(jar);
  if (obtido !== SYNTHEA.sha256) {
    throw new Error(`${jar} não confere com o esperado (sha256 ${obtido}); apague-o e tente de novo`);
  }
  return jar;
}

/** Java 17 ou mais novo da máquina ou, na falta dele, o de um contêiner. */
function comandoJava() {
  const { stderr = "", status } = spawnSync("java", ["-version"], { encoding: "utf8" });
  const versao = Number(/version "(\d+)/.exec(stderr)?.[1]);
  if (status === 0 && versao >= 17) return ["java"];
  console.log("Java 17+ não encontrado; usando um contêiner Docker.");
  const usuario = `${process.getuid()}:${process.getgid()}`;
  return ["docker", "run", "--rm", "-u", usuario, "-v", `${PASTA}:${PASTA}`, "-w", PASTA, "eclipse-temurin:25-jre", "java"];
}

function executarSynthea(jar, destino, pacientes) {
  const [programa, ...prefixo] = comandoJava();
  const argumentos = [
    // Fuso e idioma fixos: sem isto, as datas e os números mudariam conforme a máquina.
    "-Xmx2g", "-Duser.timezone=UTC", "-Duser.language=en", "-Duser.country=US", "-Dfile.encoding=UTF-8",
    "-jar", jar,
    "-s", SYNTHEA.semente, "-cs", SYNTHEA.semente, "-r", SYNTHEA.dataDeReferencia,
    // Sem a data final, a simulação iria até o instante da execução e mudaria a cada dia.
    "-e", SYNTHEA.dataDeReferencia, "-p", pacientes,
    `--exporter.baseDirectory=${destino}`,
    "--generate.only_alive_patients=true",
    // Nomes com acento impedem o Synthea de gravar o arquivo em alguns ambientes.
    "--exporter.use_uuid_filenames=true",
    "--exporter.fhir.use_us_core_ig=false",
    SYNTHEA.estado,
  ].map(String);
  console.log(`Gerando ${pacientes} pacientes...`);
  const { status, stderr, error } = spawnSync(programa, [...prefixo, ...argumentos], {
    cwd: PASTA,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "ignore", "pipe"],
  });
  if (error) throw error;
  // O Synthea registra exceções de um paciente e segue em frente, com código de saída zero.
  if (status !== 0 || /Exception/.test(stderr)) throw new Error(`o Synthea falhou:\n${stderr.slice(-3000)}`);
}

function inteiroPositivo(nome, texto) {
  const valor = Number(texto);
  if (!Number.isInteger(valor) || valor < 1) throw new Error(`--${nome} deve ser um inteiro positivo`);
  return valor;
}

async function main() {
  const { values } = parseArgs({
    options: {
      pacientes: { type: "string", default: "100" },
      recursos: { type: "string", default: "50" },
    },
  });
  const pacientes = inteiroPositivo("pacientes", values.pacientes);
  const limite = values.recursos === "todos" ? Infinity : inteiroPositivo("recursos", values.recursos);

  mkdirSync(PASTA, { recursive: true });
  const jar = await obterSynthea();
  const temporaria = mkdtempSync(path.join(PASTA, "synthea-"));
  try {
    executarSynthea(jar, temporaria, pacientes);

    const origem = path.join(temporaria, "fhir");
    const totais = {};
    const selecionados = [];
    for (const nome of readdirSync(origem).filter((n) => !/Information\d+\.json$/.test(n))) {
      const selecao = selecionar(JSON.parse(readFileSync(path.join(origem, nome), "utf8")), limite);
      for (const { resourceType } of [selecao.paciente, ...selecao.recursos]) {
        totais[resourceType] = (totais[resourceType] ?? 0) + 1;
      }
      selecionados.push(selecao);
    }
    if (selecionados.length !== pacientes) {
      throw new Error(`o Synthea gerou ${selecionados.length} de ${pacientes} pacientes`);
    }
    selecionados.sort((a, b) => (a.paciente.id < b.paciente.id ? -1 : 1));

    const dados = selecionados.map((selecao) => `${JSON.stringify(selecao)}\n`).join("");
    writeFileSync(path.join(PASTA, "pacientes.ndjson"), dados);
    const manifesto = {
      synthea: SYNTHEA,
      recursosPorPaciente: values.recursos,
      pacientes: selecionados.length,
      totais,
      // Igual em qualquer máquina e data, com os mesmos parâmetros.
      sha256: createHash("sha256").update(dados).digest("hex"),
    };
    writeFileSync(path.join(PASTA, "manifesto.json"), `${JSON.stringify(manifesto, null, 2)}\n`);
    console.log(manifesto.totais);
    console.log(`Pronto: ${selecionados.length} pacientes em synthetic-data/output (sha256 ${manifesto.sha256.slice(0, 12)}).`);
    const padrao = values.pacientes === "100" && values.recursos === "50";
    if (padrao && !manifesto.sha256.startsWith(SHA256_PADRAO)) {
      throw new Error(`os dados diferem dos de referência (esperado ${SHA256_PADRAO}); não os use nos experimentos`);
    }
  } finally {
    rmSync(temporaria, { recursive: true, force: true });
  }
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}`);
  process.exit(1);
});
