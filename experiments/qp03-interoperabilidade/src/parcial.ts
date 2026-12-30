// Guarda cada paciente concluído, para uma medição interrompida continuar de onde parou.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/** `condicoes` identifica dados, código e transporte: se algo mudou, o parcial é descartado. */
export function abrirParcial<R>(arquivo: string, condicoes: string) {
  const prontos = new Map<string, R>();
  if (existsSync(arquivo)) {
    const [cabecalho, ...linhas] = readFileSync(arquivo, "utf8").split("\n");
    if (cabecalho === condicoes) {
      for (const linha of linhas) {
        try {
          const [paciente, resultado] = JSON.parse(linha) as [string, R];
          prontos.set(paciente, resultado);
        } catch {
          // Linha vazia no fim ou cortada pela interrupção: o paciente é refeito.
        }
      }
    }
  }
  mkdirSync(path.dirname(arquivo), { recursive: true });
  const linha = (paciente: string, resultado: R) => `${JSON.stringify([paciente, resultado])}\n`;
  writeFileSync(arquivo, `${condicoes}\n${[...prontos].map(([p, r]) => linha(p, r)).join("")}`);
  return {
    prontos,
    anotar: (paciente: string, resultado: R) => appendFileSync(arquivo, linha(paciente, resultado)),
    concluir: () => rmSync(arquivo),
  };
}
