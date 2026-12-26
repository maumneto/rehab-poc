// Falha se a cobertura de funções dos contratos ficar abaixo do mínimo (requisitos, seção 7.4).
const { readFileSync } = require("node:fs");
const path = require("node:path");

const MINIMO = 90;
const resumo = JSON.parse(
  readFileSync(path.join(__dirname, "../coverage/coverage-summary.json"), "utf8"),
);
const { pct } = resumo.total.functions;

if (!(pct >= MINIMO)) {
  console.error(`Cobertura de funções: ${pct}% (mínimo: ${MINIMO}%)`);
  process.exit(1);
}
console.log(`Cobertura de funções: ${pct}% (mínimo: ${MINIMO}%)`);
