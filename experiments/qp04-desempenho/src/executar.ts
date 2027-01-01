// Mede a rede que está no ar. A bateria com 4 e 7 validadores é feita por bateria.sh.
//
// Uso: npm run qp04 -- [--ensaio] [--sem-atraso]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { Cadeia, type Lotes } from "./cadeia.ts";
import { Confirmador } from "./confirmador.ts";
import { K6, encerrarK6, obterK6, rodarK6, type Medida } from "./k6.ts";
import { Leitura } from "./leitura.ts";
import {
  AMOSTRAS_EFEITO, COMBINACOES, SEGUNDOS_LEITURA, SEGUNDOS_VERIFICACAO, VALIDADORES, chaveDe, planejar,
  transacoesPorCliente, type Passo,
} from "./plano.ts";
import { coletar } from "./recursos.ts";
import { esperarPares } from "./rede.ts";
import { RESULTADOS, abrirResultados, hashDoCodigo, lerLinhas } from "./resultados.ts";
import { Rpc } from "./rpc.ts";
import { ConteinerReiniciou, Vigia } from "./vigia.ts";

const PASTA = path.join(import.meta.dirname, "..");
const RAIZ = path.join(PASTA, "../..");
const GERADOS = path.join(RAIZ, "infra/generated");
const BESU = process.env.BESU_RPC_URL ?? "http://127.0.0.1:8545";
const GATEWAY = process.env.GATEWAY_URL ?? "https://127.0.0.1:3000";
const SEM_BLOCKCHAIN = process.env.GATEWAY_SEM_BLOCKCHAIN_URL ?? "https://127.0.0.1:3001";

const ENSAIO = [
  { clientes: 10, atraso: 0 },
  { clientes: 100, atraso: 0 },
  { clientes: 100, atraso: 50 },
  { clientes: 500, atraso: 0 },
];

const lerJson = (arquivo: string) => JSON.parse(readFileSync(arquivo, "utf8"));
const tentar = (comando: string, ...argumentos: string[]) => {
  try {
    return execFileSync(comando, argumentos, { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "?";
  }
};
const netem = (...argumentos: string[]) =>
  execFileSync("bash", [path.join(PASTA, "netem.sh"), ...argumentos], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

function conferirReferencias() {
  const { estudos } = lerJson(path.join(PASTA, "referencias.json"));
  const vazios = estudos.filter((e: any) => e.medidas.length === 0 && !e.observacao).map((e: any) => e.chave);
  if (vazios.length) {
    throw new Error(
      `faltam em referencias.json os valores de: ${vazios.join(", ")}. O critério clínico (P-08) precisa estar ` +
        "fixado antes da medição oficial. Para um ensaio, use --ensaio",
    );
  }
}

/** Aplica o atraso e confere, com ping, se é o pedido. Devolve a ida e volta medida. */
function aplicarAtraso(atraso: number): number {
  if (atraso === 0) netem("clear");
  else netem("apply", String(atraso), String(atraso / 10));
  const rtt = Number(netem("medir"));
  if (Number.isNaN(rtt) || Math.abs(rtt - 2 * atraso) > 3 + 0.3 * atraso) {
    throw new Error(`atraso de ${atraso} ms por validador, mas a ida e volta medida foi de ${rtt} ms`);
  }
  return rtt;
}

const arquivoDe = (validadores: number, ensaio: boolean) =>
  path.join(RESULTADOS, ensaio ? "ensaio" : "oficial", `validadores-${validadores}.ndjson`);

function jaMedido(validadores: number, ensaio: boolean): boolean {
  const arquivo = arquivoDe(validadores, ensaio);
  if (!existsSync(arquivo)) return false;
  const [cabecalho, ...feitas] = lerLinhas(arquivo);
  if (cabecalho?.codigo !== hashDoCodigo()) return false; // a medição vai acusar a diferença
  const prontas = new Set(feitas.map(chaveDe));
  const plano = planejar(validadores, ensaio ? { combinacoes: ENSAIO, repeticoes: 1 } : {});
  return plano.every((p) => p.repeticao === 0 || prontas.has(chaveDe(p)));
}

async function main() {
  const { values } = parseArgs({
    options: {
      ensaio: { type: "boolean", default: false },
      "sem-atraso": { type: "boolean", default: false },
      "ja-medido": { type: "string" },
    },
  });
  const { ensaio } = values;
  if (values["sem-atraso"] && !ensaio) throw new Error("--sem-atraso só vale com --ensaio");
  // Para a bateria não recriar uma rede que já foi toda medida: sai com 0 se não falta nada.
  if (values["ja-medido"]) process.exit(jaMedido(Number(values["ja-medido"]), ensaio) ? 0 : 1);
  if (!ensaio) conferirReferencias();
  if (!existsSync(path.join(GERADOS, "rede.json"))) throw new Error("não há rede; use npm run qp04:bateria");
  const { validadores, periodoSegundos, imagem } = lerJson(path.join(GERADOS, "rede.json"));
  if (!VALIDADORES.includes(validadores)) throw new Error(`a rede tem ${validadores} validadores; o protocolo usa ${VALIDADORES.join(" e ")}`);

  const combinacoes = (ensaio ? ENSAIO : COMBINACOES).filter((c) => !values["sem-atraso"] || c.atraso === 0);
  const plano = planejar(validadores, ensaio ? { combinacoes, repeticoes: 1 } : {});
  const usaBanco = plano.some((p) => p.operacao === "leitura-sem-blockchain");

  const rpc = new Rpc(BESU);
  await esperarPares(rpc, validadores - 1);
  for (const url of [GATEWAY, ...(usaBanco ? [SEM_BLOCKCHAIN] : [])]) {
    const saude = await fetch(`${url}/health`).catch(() => null);
    if (saude?.status !== 200) throw new Error(`o gateway em ${url} não está pronto`);
  }

  const condicoes = {
    codigo: hashDoCodigo(),
    ensaio,
    validadores,
    periodoSegundos,
    besu: imagem,
    k6: K6,
    commit: tentar("git", "rev-parse", "--short", "HEAD") + (tentar("git", "status", "--porcelain") ? " (com alterações locais)" : ""),
    maquina: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: `${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos lógicos`,
    memoriaGiB: Math.round(os.totalmem() / 2 ** 30),
    docker: tentar("docker", "info", "--format", "{{.OperatingSystem}}, {{.ServerVersion}}"),
    node: process.version,
  };
  const arquivo = arquivoDe(validadores, ensaio);
  const { feitas, anotar } = abrirResultados(arquivo, condicoes);
  const prontas = new Set(feitas.map(chaveDe));
  // O aquecimento é repetido a cada início, porque os serviços podem ter sido reiniciados.
  const pendentes = plano.filter((p) => p.repeticao > 0 && !prontas.has(chaveDe(p)));
  if (pendentes.length === 0) {
    console.log(`${validadores} validadores: já medido.`);
    return;
  }
  const passos = [...plano.filter((p) => p.repeticao === 0), ...pendentes];
  if (feitas.length) console.log(`Continuando: ${plano.length - passos.length} execuções já feitas.`);

  const k6 = await obterK6();
  const temporarios = path.join(GERADOS, "qp04/temporarios");
  const confirmador = new Confirmador(rpc);
  const urlConfirmador = await confirmador.iniciar();
  const cadeia = await Cadeia.abrir(rpc, confirmador, path.join(GERADOS, "qp04"), path.join(RAIZ, "contracts/artifacts/src"));
  console.log("Preparando os recursos para leitura...");
  const leituras = { leitura: new Leitura(GATEWAY, GERADOS), "leitura-sem-blockchain": new Leitura(SEM_BLOCKCHAIN, GERADOS) };
  await leituras.leitura.preparar();
  if (usaBanco) await leituras["leitura-sem-blockchain"].preparar();

  const transacoes = (lotes: Lotes) =>
    rodarK6(k6, "transacoes.js", temporarios, { nome: "LOTES", valor: lotes }, { BESU, CONFIRMADOR: urlConfirmador });
  const consultas = (pedidos: unknown[], clientes: number, segundos: number, esperado: string, pausa: boolean) =>
    rodarK6(k6, "consultas.js", temporarios, { nome: "PEDIDOS", valor: pedidos }, {
      CLIENTES: String(clientes), SEGUNDOS: String(segundos), ESPERADO: esperado, PAUSA: pausa ? "1" : "0",
    });

  /** Prepara fora do tempo medido e devolve a função que mede. */
  let revogacoes: (() => Promise<Lotes>) | null = null;
  const preparar = async ({ operacao, clientes }: Passo): Promise<() => Promise<Medida>> => {
    const quantidade = transacoesPorCliente(clientes);
    switch (operacao) {
      case "concessao": {
        const { conceder, revogar } = await cadeia.concessoes(clientes, quantidade);
        revogacoes = revogar;
        return () => transacoes(conceder);
      }
      case "revogacao": {
        // Se a bateria foi retomada entre as duas, é preciso criar as políticas antes.
        if (!revogacoes) {
          const { conceder, revogar } = await cadeia.concessoes(clientes, quantidade);
          await transacoes(conceder);
          revogacoes = revogar;
        }
        const lotes = await revogacoes();
        revogacoes = null;
        return () => transacoes(lotes);
      }
      case "auditoria": {
        const lotes = await cadeia.auditorias(clientes, quantidade);
        return () => transacoes(lotes);
      }
      case "verificacao": {
        const pedidos = (await cadeia.verificacoes(clientes)).map((consulta) => ({
          url: BESU,
          headers: { "content-type": "application/json" },
          corpo: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [consulta, "latest"] }),
        }));
        return () => consultas(pedidos, clientes, SEGUNDOS_VERIFICACAO, `${"0".repeat(63)}1"`, false);
      }
      case "leitura":
      case "leitura-sem-blockchain": {
        const pedidos = await leituras[operacao].pedidos();
        return () => consultas(pedidos, clientes, SEGUNDOS_LEITURA, '"resourceType":"Observation"', true);
      }
      case "efeito-da-revogacao":
        return async () => {
          const inicio = performance.now();
          const tempos = (await cadeia.efeitoDaRevogacao(AMOSTRAS_EFEITO)).sort((a, b) => a - b);
          const p = (q: number) => tempos[Math.min(tempos.length - 1, Math.ceil(q * tempos.length) - 1)]!;
          return {
            sucessos: tempos.length, erros: 0, vazao: (1000 * tempos.length) / (performance.now() - inicio),
            media: tempos.reduce((a, b) => a + b, 0) / tempos.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), maximo: p(1),
          };
        };
    }
  };

  const controlaRede = !values["sem-atraso"];
  // O validador FHIR só serve à gravação, que não é medida, e ocupa a memória de que os nós Besu precisam.
  if (controlaRede) execFileSync("docker", ["compose", "stop", "hapi-fhir"], { cwd: path.join(RAIZ, "infra"), stdio: "ignore" });
  const vigia = controlaRede ? await Vigia.iniciar() : null;
  const limpar = () => {
    try {
      if (controlaRede) netem("clear");
    } catch {
      console.error("Aviso: não consegui remover o atraso de rede; a próxima execução o remove antes de medir.");
    }
  };
  for (const sinal of ["SIGINT", "SIGTERM"] as const) {
    process.once(sinal, () => {
      console.error("\nInterrompido. Removendo o atraso de rede; repita o comando para continuar.");
      limpar();
      process.exit(130);
    });
  }

  const comeco = Date.now();
  try {
    let atual: number | null = null;
    let rtt: number | null = null;
    const executarPasso = async (i: number, passo: Passo) => {
      if (controlaRede && atual !== passo.atraso) {
        rtt = aplicarAtraso(passo.atraso);
        atual = passo.atraso;
      }
      const medir = await preparar(passo);
      await cadeia.esvaziar();
      const inicio = new Date();
      const encerrar = coletar();
      const medida = await medir().finally(() => confirmador.esquecer());
      const recursos = encerrar();
      const segundos = (Date.now() - inicio.getTime()) / 1000;
      await vigia?.conferir();
      if (passo.repeticao > 0) {
        anotar({ ...passo, validadores, inicio: inicio.toISOString(), segundos, rtt, medida, recursos });
      }
      const minutos = Math.round((Date.now() - comeco) / 60_000);
      console.log(
        `[${i + 1}/${passos.length}, ${minutos} min] ${passo.repeticao === 0 ? "aquecimento" : `rep. ${passo.repeticao}`}` +
          `, ${passo.clientes} clientes, ${passo.atraso} ms, ${passo.operacao}: ` +
          `média ${medida.media?.toFixed(0) ?? "—"} ms, p95 ${medida.p95?.toFixed(0) ?? "—"} ms, ` +
          `${medida.vazao.toFixed(1)}/s, ${medida.erros} erros`,
      );
    };
    for (const [i, passo] of passos.entries()) {
      await Promise.race([executarPasso(i, passo), ...(vigia ? [vigia.falha] : [])]);
    }
  } catch (erro) {
    // A falha de um passo pode ser só a consequência do reinício: vale a causa.
    const causa = erro instanceof ConteinerReiniciou ? erro : await vigia?.conferir().then(() => erro, (e) => e) ?? erro;
    if (causa instanceof ConteinerReiniciou) writeFileSync(path.join(GERADOS, "qp04/refazer"), "");
    throw causa;
  } finally {
    vigia?.parar();
    encerrarK6();
    limpar();
    await confirmador.parar();
  }
  console.log(`\nConcluído: ${path.relative(RAIZ, arquivo)}\nPara o resumo: npm run qp04:resumo${ensaio ? " -- --ensaio" : ""}`);
}

main().then(
  () => process.exit(0),
  (erro) => {
    const causas = [];
    for (let causa = erro; causa; causa = causa.cause) causas.push(causa.message ?? causa);
    console.error(`Erro: ${causas.join(": ")}\nO que já foi medido está guardado: repita o comando para continuar.`);
    process.exit(1);
  },
);
