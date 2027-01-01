// Uso: npm run qp03 -- [--pacientes 100] [--sem-rede]
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { TIPOS, extrairFatos } from "./fatos.ts";
import { medirEsforco, preparar, trocarProntuario, type Conformidade, type Troca } from "./medir.ts";
import { abrirParcial } from "./parcial.ts";
import { Rehab, emParalelo, semRede } from "./rehab.ts";
import { gravar, resumir } from "./relatorio.ts";

const RAIZ = path.join(import.meta.dirname, "../../..");
const RESULTADOS = path.join(import.meta.dirname, "../resultados");

const git = (...argumentos: string[]) => {
  try {
    return execFileSync("git", argumentos, { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "?";
  }
};

/** Impressão digital do código do experimento, inclusive o que ainda não está no Git. */
function hashDoCodigo() {
  const hash = createHash("sha256");
  for (const nome of (readdirSync(import.meta.dirname, { recursive: true }) as string[]).sort()) {
    if (nome.endsWith(".ts")) hash.update(readFileSync(path.join(import.meta.dirname, nome)));
  }
  return hash.digest("hex").slice(0, 12);
}

async function main() {
  const { values } = parseArgs({
    options: { pacientes: { type: "string" }, "sem-rede": { type: "boolean", default: false } },
  });
  const arquivo = path.join(RAIZ, "synthetic-data/output/pacientes.ndjson");
  if (!existsSync(arquivo)) throw new Error("não há dados sintéticos; rode antes: npm run dados:gerar");
  const conteudo = readFileSync(arquivo);
  const todos = conteudo.toString("utf8").trimEnd().split("\n").map((linha) => extrairFatos(JSON.parse(linha)));
  const quantidade = values.pacientes === undefined ? todos.length : Number(values.pacientes);
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > todos.length) {
    throw new Error(`--pacientes deve ser um inteiro de 1 a ${todos.length}`);
  }
  const prontuarios = todos.slice(0, quantidade);
  const semRehab = values["sem-rede"];

  // Os catálogos vêm de todos os dados, para o esforço não depender da amostra.
  const { ambiente, conceitos } = preparar(todos);
  const rehab = semRehab ? null : new Rehab();
  if (rehab) {
    // Encerra com a explicação se a máquina não tiver memória para a medição.
    const { status } = spawnSync("node", [path.join(RAIZ, "infra/scripts/verificar-memoria.js"), "--folga", "1536"], {
      stdio: "inherit",
    });
    if (status !== 0) process.exit(1);
  }
  await rehab?.conferir(prontuarios.map((p) => p.paciente.id));

  const registros = prontuarios.reduce((n, p) => n + TIPOS.reduce((m, t) => m + (t === "paciente" ? 1 : p[t].length), 0), 0);
  console.log(`${prontuarios.length} pacientes, ${registros} registros, 6 direções, 2 configurações${semRehab ? " (sem a REHAB)" : ""}.`);

  const sha256 = createHash("sha256").update(conteudo).digest("hex").slice(0, 12);
  type Parte = Awaited<ReturnType<typeof trocarProntuario>>;
  const parcial = abrirParcial<Parte>(
    path.join(RESULTADOS, semRehab ? "parcial-sem-rede.ndjson" : "parcial.ndjson"),
    JSON.stringify({ dados: sha256, codigo: hashDoCodigo(), pacientes: quantidade }),
  );
  const retomados = parcial.prontos.size;
  if (retomados > 0) console.log(`Continuando uma medição interrompida: ${retomados} pacientes já concluídos.`);

  const inicio = Date.now();
  let prontos = retomados;
  const partes = await emParalelo(prontuarios, 4, async (prontuario) => {
    const anterior = parcial.prontos.get(prontuario.paciente.id);
    if (anterior) return anterior;
    const trocar = () => trocarProntuario(ambiente, rehab ?? semRede, prontuario);
    const parte = await (rehab ? rehab.comConsentimento(prontuario.paciente.id, trocar) : trocar());
    parcial.anotar(prontuario.paciente.id, parte);
    prontos++;
    if (rehab) console.log(`  ${prontos} de ${prontuarios.length} pacientes (${Math.round((Date.now() - inicio) / 1000)} s)`);
    return parte;
  });

  const execucao = {
    trocas: partes.flatMap((p): Troca[] => p.trocas),
    conformidade: partes.flatMap((p): Conformidade[] => p.conformidade),
    esforco: medirEsforco(ambiente, conceitos),
    comRehab: !semRehab,
    valido: !semRehab && quantidade === todos.length,
    ambiente: {
      data: new Date(inicio).toISOString(),
      duração: `${Math.round((Date.now() - inicio) / 1000)} s`,
      transporte: semRehab ? "em memória, sem a REHAB" : "REHAB em execução",
      pacientes: prontuarios.length,
      "pacientes de uma execução interrompida": retomados,
      registros,
      "conceitos clínicos distintos": conceitos,
      "sha256 dos dados": sha256,
      commit: git("rev-parse", "--short", "HEAD") + (git("status", "--porcelain") ? " (com alterações locais)" : ""),
      máquina: `${os.type()} ${os.release()} (${os.arch()})`,
      cpu: `${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos lógicos`,
      node: process.version,
    },
  };
  const pasta = path.join(RESULTADOS, new Date(inicio).toISOString().slice(0, 19).replaceAll(":", "-"));
  gravar(pasta, execucao);
  parcial.concluir();
  console.log(`\n${resumir(execucao)}\nArquivos em ${path.relative(RAIZ, pasta)}`);
}

main().catch((erro) => {
  const causas = [];
  for (let causa = erro; causa; causa = causa.cause) causas.push(causa.message ?? causa);
  console.error(`Erro: ${causas.join(": ")}\nConfira os serviços com npm run diagnostico e repita o comando: a medição continua de onde parou.`);
  process.exit(1);
});
