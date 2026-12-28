// Confere, antes de subir os contêineres, se as portas da PoC estão livres nesta máquina e lista
// de uma vez todas as ocupadas. O Docker pararia na primeira.
"use strict";

const { readFileSync } = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const PORTAS = new Map([
  [5001, "ipfs-node-1"],
  [5002, "ipfs-node-2"],
  [8081, "hapi-fhir"],
  [8443, "keycloak"],
  [18200, "openbao"],
]);
const PORTA_DO_GATEWAY = new Map([[3000, "gateway"]]);

function livre(porta) {
  return new Promise((resolve) => {
    const servidor = net.createServer();
    servidor.once("error", () => resolve(false));
    servidor.listen({ port: porta, host: "127.0.0.1", exclusive: true }, () =>
      servidor.close(() => resolve(true)),
    );
  });
}

async function portasOcupadas(portas) {
  const ocupadas = [];
  for (const [porta, servico] of portas) {
    if (!(await livre(porta))) ocupadas.push({ porta, servico });
  }
  return ocupadas;
}

function portasDaRede() {
  const { validadores } = JSON.parse(
    readFileSync(path.join(__dirname, "../generated/rede.json"), "utf8"),
  );
  const portas = new Map(PORTAS);
  for (let i = 1; i <= validadores; i++) portas.set(8544 + i, `besu-validator-${i}`);
  return portas;
}

async function main() {
  const portas = process.argv.includes("--gateway") ? PORTA_DO_GATEWAY : portasDaRede();

  const ocupadas = await portasOcupadas(portas);
  if (ocupadas.length === 0) return;
  console.error("Estas portas já estão em uso por outro programa:");
  for (const { porta, servico } of ocupadas) console.error(`  ${porta} (necessária para ${servico})`);
  console.error("Para ver quem usa uma porta: sudo lsof -nP -iTCP:<porta> -sTCP:LISTEN");
  process.exitCode = 1;
}

module.exports = { PORTAS, PORTA_DO_GATEWAY, portasOcupadas };

if (require.main === module) main();
