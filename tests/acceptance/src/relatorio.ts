import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { RAIZ, lerGerado, provedor } from "./ambiente.ts";
import type { Caso } from "./casos.ts";

export interface Resultado extends Omit<Caso, "executar"> {
  passou: boolean;
  obtido: string;
  duracaoMs: number;
}

const git = (...argumentos: string[]) => {
  try {
    return execFileSync("git", argumentos, { cwd: RAIZ, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};

async function ambiente() {
  const rede = lerGerado<{ validadores: number; periodoSegundos: number }>("rede.json");
  return {
    commit: git("describe", "--always", "--dirty", "--tags") || "desconhecido",
    branch: git("rev-parse", "--abbrev-ref", "HEAD") || "desconhecida",
    maquina: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: `${os.cpus()[0]?.model.trim() ?? "desconhecida"}, ${os.cpus().length} núcleos lógicos`,
    memoriaGiB: Math.round(os.totalmem() / 2 ** 30),
    node: process.version,
    besu: (await provedor.send("web3_clientVersion", [])) as string,
    validadores: rede.validadores,
    segundosPorBloco: rede.periodoSegundos,
  };
}

const celula = (texto: string) => texto.replaceAll("|", "\\|").replaceAll(/\s*\n\s*/g, " ");

/** Grava o relatório em JSON e Markdown e devolve o caminho do Markdown. */
export async function gravarRelatorio(inicio: Date, resultados: Resultado[]): Promise<string> {
  const dados = await ambiente();
  const aprovados = resultados.filter((r) => r.passou).length;
  const markdown = [
    "# Relatório dos casos de teste de aceitação",
    "",
    `**${aprovados} de ${resultados.length} casos aprovados**, em ${inicio.toLocaleString("pt-BR")}.`,
    "",
    "| Caso | Requisito | Cenário | Esperado | Obtido | Resultado | Duração |",
    "|---|---|---|---|---|---|---|",
    ...resultados.map(
      (r) =>
        `| ${r.id} | ${r.requisito} | ${celula(r.cenario)} | ${celula(r.esperado)} | ${celula(r.obtido)} | ${r.passou ? "✅ Passou" : "❌ Falhou"} | ${(r.duracaoMs / 1000).toFixed(1)} s |`,
    ),
    "",
    "A duração inclui a preparação de cada caso e não serve como medida de desempenho (QP04).",
    "",
    "## Ambiente",
    "",
    ...Object.entries(dados).map(([chave, valor]) => `- **${chave}:** ${valor}`),
    "",
  ].join("\n");

  const pasta = path.join(import.meta.dirname, "../relatorios");
  mkdirSync(pasta, { recursive: true });
  const nome = path.join(pasta, `aceitacao-${inicio.toISOString().slice(0, 19).replaceAll(":", "")}`);
  const json = { inicio: inicio.toISOString(), aprovados, total: resultados.length, ambiente: dados, resultados };
  writeFileSync(`${nome}.json`, `${JSON.stringify(json, null, 2)}\n`);
  writeFileSync(`${nome}.md`, markdown);
  return path.relative(RAIZ, `${nome}.md`);
}
