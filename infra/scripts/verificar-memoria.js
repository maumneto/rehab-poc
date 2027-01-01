// Impede que a PoC trave o computador: antes de começar, confere se cabe na memória livre o que os
// contêineres ainda podem ocupar, até os seus limites, mais uma folga para o sistema.
//
// Uso: node scripts/verificar-memoria.js [--folga <MiB>]   (na pasta infra/)
// REHAB_MEMORIA_SEM=<serviço>: não conta o limite de um serviço que será parado antes da carga.
"use strict";

const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { parseArgs } = require("node:util");

const MIB = 1024 * 1024;
const UNIDADES = { B: 1, KIB: 1024, MIB, GIB: 1024 * MIB };

/** "512.3MiB / 600MiB", do docker stats, para MiB em uso. */
function memoriaEmUso(texto) {
  const [, valor, unidade] = /^([\d.]+)\s*([A-Za-z]+)/.exec(texto.trim()) ?? [];
  return valor ? (Number(valor) * (UNIDADES[unidade.toUpperCase()] ?? 1)) / MIB : 0;
}

const memoriaDisponivel = (meminfo) => Number(/^MemAvailable:\s+(\d+) kB/m.exec(meminfo)?.[1]) / 1024;

/** Quanto falta, em MiB; zero ou menos se cabe. */
const faltam = ({ limites, emUso, folga, disponivel }) =>
  Math.ceil(Math.max(0, limites - emUso) + folga - disponivel);

/** Soma dos limites do docker compose, em MiB. */
const somarLimites = (services, sem) =>
  Object.entries(services).reduce((soma, [nome, s]) => soma + (nome === sem ? 0 : Number(s.mem_limit ?? 0)), 0) / MIB;

const docker = (...argumentos) =>
  execFileSync("docker", argumentos, {
    cwd: path.join(__dirname, ".."),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

function main() {
  // No macOS, o Docker já fica restrito à memória da sua máquina virtual.
  if (process.platform !== "linux" || process.env.REHAB_IGNORAR_MEMORIA === "1") return;
  const { values } = parseArgs({ options: { folga: { type: "string", default: "1024" } } });

  let limites;
  let emUso;
  try {
    if (docker("info", "--format", "{{.OperatingSystem}}").includes("Docker Desktop")) {
      console.error(
        "Aviso: você está no Docker Desktop, que reserva memória para uma máquina virtual e já travou o\n" +
          "computador com a PoC. Feche-o e use o Docker Engine: docker context use default",
      );
    }
    const { services } = JSON.parse(docker("compose", "--profile", "completo", "config", "--format", "json"));
    limites = somarLimites(services, process.env.REHAB_MEMORIA_SEM);
    const ids = docker("compose", "--profile", "completo", "ps", "-q").split("\n").filter(Boolean);
    emUso = ids.length
      ? docker("stats", "--no-stream", "--format", "{{.MemUsage}}", ...ids)
          .split("\n")
          .reduce((soma, linha) => soma + memoriaEmUso(linha), 0)
      : 0;
  } catch {
    console.error("Aviso: não consegui consultar a memória dos contêineres; sigo sem conferir.");
    return;
  }

  const disponivel = memoriaDisponivel(readFileSync("/proc/meminfo", "utf8"));
  const falta = faltam({ limites, emUso, folga: Number(values.folga), disponivel });
  const gib = (mib) => `${(mib / 1024).toFixed(1).replace(".", ",")} GiB`;
  if (falta > 0) {
    console.error(
      `Memória insuficiente: ${gib(disponivel)} disponíveis, e faltam ${gib(falta)}.\n` +
        "Feche o navegador, o editor e outros programas e tente de novo. Para seguir assim mesmo, sob o\n" +
        "risco de travar o computador: REHAB_IGNORAR_MEMORIA=1",
    );
    process.exit(1);
  }
  console.log(`Memória: ${gib(disponivel)} disponíveis; a PoC pode usar até ${gib(limites)}.`);
}

if (require.main === module) main();

module.exports = { memoriaEmUso, memoriaDisponivel, faltam, somarLimites };
