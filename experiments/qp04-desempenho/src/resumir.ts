// Reúne as execuções em CSV e em um resumo. Uso: npm run qp04:resumo -- [--ensaio]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { RESULTADOS, lerLinhas, type Execucao } from "./resultados.ts";

const MEDIDAS = ["media", "p50", "p95", "p99", "maximo", "vazao"] as const;
type Nome = (typeof MEDIDAS)[number];

export interface Grupo {
  operacao: string;
  validadores: number;
  clientes: number;
  atraso: number;
  repeticoes: number;
  sucessos: number;
  erros: number;
  valores: Record<Nome, Estatistica | null>;
}
/** O desvio é null quando só há uma repetição. */
interface Estatistica {
  media: number;
  desvio: number | null;
}

/** Média e desvio padrão amostral entre as repetições. */
export function estatistica(valores: number[]): Estatistica | null {
  if (valores.length === 0) return null;
  const media = valores.reduce((a, b) => a + b, 0) / valores.length;
  const desvio = valores.length < 2 ? null : Math.sqrt(valores.reduce((s, v) => s + (v - media) ** 2, 0) / (valores.length - 1));
  return { media, desvio };
}

export function agrupar(execucoes: Execucao[]): Grupo[] {
  const grupos = new Map<string, Execucao[]>();
  for (const e of execucoes) {
    const chave = [e.operacao, e.validadores, e.clientes, e.atraso].join("|");
    grupos.set(chave, [...(grupos.get(chave) ?? []), e]);
  }
  return [...grupos.values()]
    .map((lista) => {
      const { operacao, validadores, clientes, atraso } = lista[0]!;
      const de = (nome: Nome) => estatistica(lista.map((e) => e.medida[nome]).filter((v) => v !== null));
      return {
        operacao, validadores, clientes, atraso,
        repeticoes: lista.length,
        sucessos: lista.reduce((s, e) => s + e.medida.sucessos, 0),
        erros: lista.reduce((s, e) => s + e.medida.erros, 0),
        valores: Object.fromEntries(MEDIDAS.map((nome) => [nome, de(nome)])) as Grupo["valores"],
      };
    })
    .sort((a, b) => a.operacao.localeCompare(b.operacao) || a.validadores - b.validadores || a.atraso - b.atraso || a.clientes - b.clientes);
}

/** Condição da REHAB mais próxima da dos estudos, em nós e em carga, fixada no protocolo. */
const CONDICAO: Record<string, { validadores: number; clientes: number; atraso: number }> = {
  concessao: { validadores: 7, clientes: 500, atraso: 0 },
  revogacao: { validadores: 7, clientes: 500, atraso: 0 },
  "efeito-da-revogacao": { validadores: 4, clientes: 100, atraso: 0 },
};

export function classificar(latencia: number, estudos: number[]): "melhor" | "dentro da faixa" | "pior" {
  if (latencia <= Math.min(...estudos)) return "melhor";
  return latencia <= Math.max(...estudos) ? "dentro da faixa" : "pior";
}

/** Uma linha por operação que tem equivalente nos estudos. */
export function comparar(grupos: Grupo[], estudos: { estudo: string; medidas: { operacao: string; latenciaMs: number }[] }[]) {
  return Object.entries(CONDICAO).map(([operacao, c]) => {
    const deles = estudos.flatMap((e) => e.medidas.filter((m) => m.operacao === operacao).map((m) => ({ ...m, estudo: e.estudo })));
    const valores = deles.map((m) => m.latenciaMs);
    const rehab = grupos.find(
      (g) => g.operacao === operacao && g.validadores === c.validadores && g.clientes === c.clientes && g.atraso === c.atraso,
    )?.valores.media;
    return {
      operacao, ...c, rehab: rehab ?? null, menor: Math.min(...valores), maior: Math.max(...valores),
      estudos: [...new Set(deles.map((m) => m.estudo))],
      resultado: rehab ? classificar(rehab.media, valores) : null,
    };
  });
}

const csv = (linhas: (string | number | null)[][]) => `${linhas.map((l) => l.map((v) => v ?? "").join(",")).join("\n")}\n`;
const tabela = ([cabecalho, ...linhas]: (string | number)[][]) =>
  [cabecalho!, cabecalho!.map(() => "---"), ...linhas].map((l) => `| ${l.join(" | ")} |`).join("\n");
const numero = (v: number) => (v < 10 ? v.toFixed(1) : v.toFixed(0)).replace(".", ",");
const comDesvio = (v: Estatistica | null) =>
  v ? numero(v.media) + (v.desvio === null ? "" : ` ± ${numero(v.desvio)}`) : "—";

function main() {
  const { values } = parseArgs({ options: { ensaio: { type: "boolean", default: false } } });
  const pasta = path.join(RESULTADOS, values.ensaio ? "ensaio" : "oficial");
  const arquivos = existsSync(pasta) ? readdirSync(pasta).filter((nome) => nome.endsWith(".ndjson")) : [];
  if (arquivos.length === 0) throw new Error(`não há resultados em ${pasta}`);
  const lidos = arquivos.map((nome) => lerLinhas(path.join(pasta, nome)));
  const condicoes = lidos.map(([cabecalho]) => cabecalho);
  const execucoes: Execucao[] = lidos.flatMap(([, ...linhas]) => linhas);
  const grupos = agrupar(execucoes);
  const escrever = (nome: string, conteudo: string) => writeFileSync(path.join(pasta, nome), conteudo);

  escrever(
    "execucoes.csv",
    csv([
      ["operacao", "validadores", "clientes", "atraso_ms", "rtt_ms", "repeticao", "inicio", "segundos", "sucessos", "erros", "vazao", "media_ms", "p50_ms", "p95_ms", "p99_ms", "maximo_ms"],
      ...execucoes.map((e) => [
        e.operacao, e.validadores, e.clientes, e.atraso, e.rtt, e.repeticao, e.inicio, e.segundos,
        e.medida.sucessos, e.medida.erros, e.medida.vazao, e.medida.media, e.medida.p50, e.medida.p95, e.medida.p99, e.medida.maximo,
      ]),
    ]),
  );
  escrever(
    "recursos.csv",
    csv([
      ["operacao", "validadores", "clientes", "atraso_ms", "repeticao", "conteiner", "cpu_media_pct", "cpu_maxima_pct", "memoria_media_mib", "memoria_maxima_mib"],
      ...execucoes.flatMap((e) =>
        Object.entries(e.recursos).map(([nome, u]) => [
          e.operacao, e.validadores, e.clientes, e.atraso, e.repeticao, nome, u.cpuMedia, u.cpuMaxima, u.memoriaMedia, u.memoriaMaxima,
        ]),
      ),
    ]),
  );

  const valida = execucoes.length > 0 && !values.ensaio;
  const custo = grupos
    .filter((g) => g.operacao === "leitura-sem-blockchain")
    .map((sem) => {
      const com = grupos.find((g) => g.operacao === "leitura" && g.validadores === sem.validadores && g.clientes === sem.clientes && g.atraso === 0);
      const [a, b] = [com?.valores.media, sem.valores.media];
      return [sem.clientes, comDesvio(a ?? null), comDesvio(b), a && b ? `${numero(a.media - b.media)} ms` : "—"];
    });
  const { estudos } = JSON.parse(readFileSync(path.join(import.meta.dirname, "../referencias.json"), "utf8"));
  escrever(
    "resumo.md",
    `# Resultado do experimento de desempenho (QP04)

${valida ? "" : "> **Ensaio, não usar como resultado.**\n\n"}Definições em [PROTOCOLO.md](../../PROTOCOLO.md). Valores: média ± desvio padrão entre as repetições. Latências em ms.

## Operações

${tabela([
  ["Operação", "Validadores", "Clientes", "Atraso (ms)", "Rep.", "Média", "p50", "p95", "p99", "Vazão (/s)", "Sucessos", "Erros"],
  ...grupos.map((g) => [
    g.operacao, g.validadores, g.clientes, g.atraso, g.repeticoes, comDesvio(g.valores.media), comDesvio(g.valores.p50),
    comDesvio(g.valores.p95), comDesvio(g.valores.p99), comDesvio(g.valores.vazao), g.sucessos, g.erros,
  ]),
])}

## Custo da blockchain na leitura

${custo.length ? tabela([["Clientes", "Com blockchain (média)", "Sem blockchain (média)", "Diferença"], ...custo]) : "Sem medidas da leitura sem blockchain."}

## Comparação com os estudos (P-08)

Latência média da REHAB, em ms, na condição mais próxima da dos estudos. O que limita cada comparação está em [referencias.json](../../referencias.json).

${tabela([
  ["Operação", "Condição da REHAB", "REHAB", "Menor dos estudos", "Maior dos estudos", "Estudos", "Resultado"],
  ...comparar(grupos, estudos).map((c) => [
    c.operacao, `${c.validadores} validadores, ${c.clientes} clientes, sem atraso`, comDesvio(c.rehab), numero(c.menor), numero(c.maior),
    c.estudos.join("; "), c.resultado ?? "sem medida",
  ]),
])}

## Ambiente

${condicoes.map((c) => `### ${c.validadores} validadores\n\n${Object.entries(c).map(([k, v]) => `- **${k}:** ${v}`).join("\n")}`).join("\n\n")}
`,
  );
  console.log(`${execucoes.length} execuções. Arquivos em ${path.relative(process.cwd(), pasta)}: resumo.md, execucoes.csv e recursos.csv`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
