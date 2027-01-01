// Execuções guardadas uma a uma, para uma bateria interrompida continuar de onde parou.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Medida } from "./k6.ts";
import type { Passo } from "./plano.ts";
import type { Uso } from "./recursos.ts";

export const RESULTADOS = path.join(import.meta.dirname, "../resultados");

export interface Execucao extends Passo {
  validadores: number;
  inicio: string;
  segundos: number;
  /** Ida e volta medida entre dois validadores, em ms; null se não houve medição. */
  rtt: number | null;
  medida: Medida;
  recursos: Record<string, Uso>;
}

/** Impressão digital do que define a medida: mudou, os resultados não se misturam. */
export function hashDoCodigo(): string {
  const raiz = path.join(import.meta.dirname, "..");
  const hash = createHash("sha256").update(readFileSync(path.join(raiz, "netem.sh")));
  for (const pasta of ["src", "k6"]) {
    for (const nome of readdirSync(path.join(raiz, pasta)).sort()) {
      if (nome !== "resumir.ts") hash.update(readFileSync(path.join(raiz, pasta, nome)));
    }
  }
  return hash.digest("hex").slice(0, 12);
}

export const lerLinhas = (arquivo: string) =>
  readFileSync(arquivo, "utf8").split("\n").flatMap((linha) => {
    try {
      return [JSON.parse(linha)];
    } catch {
      return []; // fim do arquivo ou linha cortada pela interrupção
    }
  });

export function abrirResultados(arquivo: string, condicoes: Record<string, unknown>) {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  let feitas: Execucao[] = [];
  if (existsSync(arquivo)) {
    const [cabecalho, ...linhas] = lerLinhas(arquivo);
    if (cabecalho?.codigo !== condicoes.codigo) {
      throw new Error(
        `${arquivo} foi gerado por outra versão do experimento; mova-o antes de medir de novo, para não misturar`,
      );
    }
    feitas = linhas;
    writeFileSync(arquivo, [cabecalho, ...linhas].map((l) => `${JSON.stringify(l)}\n`).join(""));
  } else {
    writeFileSync(arquivo, `${JSON.stringify(condicoes)}\n`);
  }
  return { feitas, anotar: (execucao: Execucao) => appendFileSync(arquivo, `${JSON.stringify(execucao)}\n`) };
}
