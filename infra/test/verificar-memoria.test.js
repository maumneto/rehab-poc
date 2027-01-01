"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { it } = require("node:test");
const { faltam, memoriaDisponivel, memoriaEmUso, somarLimites } = require("../scripts/verificar-memoria.js");

it("lê as medidas do Docker e do Linux", () => {
  assert.equal(memoriaEmUso("512MiB / 600MiB"), 512);
  assert.equal(memoriaEmUso("1.5GiB / 2.148GiB"), 1536);
  assert.equal(memoriaEmUso("0B / 0B"), 0);
  assert.equal(memoriaDisponivel("MemTotal: 15000000 kB\nMemAvailable:    2097152 kB\n"), 2048);
});

it("desconta o que os contêineres já usam e recusa quando não cabe", () => {
  assert.ok(faltam({ limites: 6696, emUso: 0, folga: 1024, disponivel: 8800 }) <= 0);
  assert.equal(faltam({ limites: 6696, emUso: 0, folga: 1024, disponivel: 2048 }), 5672);
  assert.ok(faltam({ limites: 6696, emUso: 5000, folga: 1536, disponivel: 3500 }) <= 0);
});

it("todo serviço tem limite de memória e só reinicia depois de falha", () => {
  const infra = path.join(__dirname, "..");
  const compose = readFileSync(path.join(infra, "docker-compose.yml"), "utf8");
  // Os dois nós IPFS herdam do bloco comum: 5 definições para 6 serviços.
  assert.equal(compose.match(/^\s+mem_limit: \d+m$/gm)?.length, 5);
  assert.equal(compose.match(/^\s+restart: on-failure:5$/gm)?.length, 5);
  assert.doesNotMatch(compose, /unless-stopped|restart: always/);
  assert.match(readFileSync(path.join(infra, "scripts/gerar-rede.js"), "utf8"), /mem_limit: limite/);
});

it("soma os limites, podendo deixar de fora o serviço que será parado", () => {
  const services = { "hapi-fhir": { mem_limit: String(2200 * 2 ** 20) }, besu: { mem_limit: String(1100 * 2 ** 20) }, x: {} };
  assert.equal(somarLimites(services), 3300);
  assert.equal(somarLimites(services, "hapi-fhir"), 1100);
});

it("sem acesso ao Docker, avisa e não impede", { skip: process.platform !== "linux" }, () => {
  execFileSync(process.execPath, [path.join(__dirname, "../scripts/verificar-memoria.js")], {
    env: { PATH: "/nao-existe" },
    stdio: "ignore",
  });
});
