// CPU e memória dos contêineres durante uma execução, com docker stats (ADR 023).
import { spawn } from "node:child_process";

export interface Uso {
  cpuMedia: number; // % de um núcleo
  cpuMaxima: number;
  memoriaMedia: number; // MiB
  memoriaMaxima: number;
}
const MIB: Record<string, number> = { B: 1 / 1048576, KiB: 1 / 1024, MiB: 1, GiB: 1024 };

/** Uma linha de `docker stats --format json`. */
export function lerLinha(linha: string) {
  // O modo contínuo inclui códigos de controle do terminal.
  const json = linha.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").trim();
  if (!json.startsWith("{")) return null;
  const { Name, CPUPerc, MemUsage } = JSON.parse(json);
  const [, valor, unidade] = /^([\d.]+)\s*(\w+)/.exec(MemUsage) ?? [];
  const cpu = Number.parseFloat(CPUPerc);
  if (!valor || Number.isNaN(cpu)) return null;
  return { nome: String(Name).replace(/^rehab-(.*)-1$/, "$1"), cpu, memoria: Number(valor) * (MIB[unidade!] ?? 0) };
}

/** Começa a coletar; a função devolvida encerra e resume, por contêiner. */
export function coletar(): () => Record<string, Uso> {
  const amostras = new Map<string, { cpu: number[]; memoria: number[] }>();
  const processo = spawn("docker", ["stats", "--format", "json"], { stdio: ["ignore", "pipe", "ignore"] });
  processo.on("error", () => {}); // sem Docker, segue sem as medidas
  let resto = "";
  processo.stdout.setEncoding("utf8").on("data", (texto: string) => {
    const linhas = (resto + texto).split("\n");
    resto = linhas.pop()!;
    for (const linha of linhas) {
      const lida = lerLinha(linha);
      if (!lida) continue;
      const serie = amostras.get(lida.nome) ?? { cpu: [], memoria: [] };
      serie.cpu.push(lida.cpu);
      serie.memoria.push(lida.memoria);
      amostras.set(lida.nome, serie);
    }
  });
  return () => {
    processo.kill();
    const media = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    return Object.fromEntries(
      [...amostras].map(([nome, { cpu, memoria }]) => [
        nome,
        { cpuMedia: media(cpu), cpuMaxima: Math.max(...cpu), memoriaMedia: media(memoria), memoriaMaxima: Math.max(...memoria) },
      ]),
    );
  };
}
