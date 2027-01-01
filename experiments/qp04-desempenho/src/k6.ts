import { execFile, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const VERSAO = "2.0.0";
const SHA256 = "2ae87d976f6cdba17185bdd980d8819a3a98e9092c6f0638cd58272ecefc8b90";
const PASTA = path.join(import.meta.dirname, "..");
const FERRAMENTAS = path.join(PASTA, "ferramentas");
const executar = promisify(execFile);
let emExecucao: ChildProcess | undefined;

export const K6 = `k6 ${VERSAO}`;

export interface Medida {
  sucessos: number;
  erros: number;
  /** Operações por segundo, do primeiro envio à última conclusão. */
  vazao: number;
  media: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  maximo: number | null;
}

/** Baixa o k6 na primeira vez e confere o SHA-256. */
export async function obterK6(): Promise<string> {
  const nome = `k6-v${VERSAO}-linux-amd64`;
  const binario = path.join(FERRAMENTAS, nome, "k6");
  if (existsSync(binario)) return binario;
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error("a QP04 só roda em Linux x64, a máquina de experimentos (requisitos, seção 14)");
  }
  console.log(`Baixando o k6 ${VERSAO}...`);
  mkdirSync(FERRAMENTAS, { recursive: true });
  const pacote = path.join(FERRAMENTAS, "k6.tar.gz");
  await executar("curl", ["-fsSL", "-o", pacote, `https://github.com/grafana/k6/releases/download/v${VERSAO}/${nome}.tar.gz`]);
  const sha256 = createHash("sha256").update(readFileSync(pacote)).digest("hex");
  if (sha256 !== SHA256) {
    rmSync(pacote);
    throw new Error(`o k6 baixado não confere (sha256 ${sha256})`);
  }
  await executar("tar", ["xzf", pacote, "-C", FERRAMENTAS]);
  rmSync(pacote);
  chmodSync(binario, 0o755);
  return binario;
}

export function resumirK6(metricas: any): Medida {
  const { latencia, inicio, fim } = metricas;
  const contar = (nome: string): number => metricas[nome]?.values.count ?? 0;
  const segundos = (fim.values.max - inicio.values.min) / 1000;
  const v = latencia?.values;
  return {
    sucessos: contar("sucessos"),
    erros: contar("erros"),
    vazao: contar("sucessos") / segundos,
    media: v?.avg ?? null,
    p50: v?.med ?? null,
    p95: v?.["p(95)"] ?? null,
    p99: v?.["p(99)"] ?? null,
    maximo: v?.max ?? null,
  };
}

/** Para a carga em andamento, se houver. */
export const encerrarK6 = () => emExecucao?.kill();

/** Roda um roteiro do k6. `dados` vai para um arquivo, que o roteiro lê pela variável `nome`. */
export async function rodarK6(
  binario: string,
  roteiro: string,
  temporarios: string,
  dados: { nome: string; valor: unknown },
  variaveis: Record<string, string>,
): Promise<Medida> {
  mkdirSync(temporarios, { recursive: true });
  const entrada = path.join(temporarios, "entrada.json");
  const saida = path.join(temporarios, "saida.json");
  rmSync(saida, { force: true });
  // Pode conter o token de acesso: só o dono lê.
  writeFileSync(entrada, JSON.stringify(dados.valor), { mode: 0o600 });
  const ca = process.env.NODE_EXTRA_CA_CERTS;
  try {
    const execucao = executar(binario, ["run", "--quiet", "--no-usage-report", path.join(PASTA, "k6", roteiro)], {
      env: { ...process.env, ...variaveis, [dados.nome]: entrada, SAIDA: saida, ...(ca ? { SSL_CERT_FILE: path.resolve(ca) } : {}) },
      maxBuffer: 64 * 1024 * 1024,
    });
    emExecucao = execucao.child;
    const { stderr } = await execucao;
    const falhas = stderr.split("\n").filter((linha) => linha.includes("falhou"));
    if (falhas.length) console.error(`    ${falhas.length} clientes com falha; a primeira: ${falhas[0]!.slice(0, 300)}`);
  } finally {
    rmSync(entrada, { force: true });
  }
  return resumirK6(JSON.parse(readFileSync(saida, "utf8")));
}
