"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { test } = require("node:test");
const { PORTAS, PORTA_DO_GATEWAY, portasOcupadas } = require("../scripts/verificar-portas.js");

const escutar = () =>
  new Promise((resolve) => {
    const servidor = net.createServer().listen(0, "0.0.0.0", () => resolve(servidor));
  });

test("aponta só as portas ocupadas, mesmo por quem escuta em todas as interfaces", async () => {
  const ocupada = await escutar();
  const liberada = await escutar();
  const portas = new Map([
    [ocupada.address().port, "a"],
    [liberada.address().port, "b"],
  ]);
  await new Promise((resolve) => liberada.close(resolve));
  assert.deepEqual(await portasOcupadas(portas), [{ porta: ocupada.address().port, servico: "a" }]);
  ocupada.close();
});

test("a lista confere com as portas publicadas no Compose", () => {
  const compose = readFileSync(path.join(__dirname, "../docker-compose.yml"), "utf8");
  const publicadas = [...compose.matchAll(/127\.0\.0\.1:(\d+):\d+/g)].map(([, porta]) => Number(porta));
  const daQp04 = 3001; // o gateway sem blockchain, que só existe durante o experimento
  assert.deepEqual(publicadas.filter((porta) => porta !== daQp04).sort(), [...PORTAS.keys(), ...PORTA_DO_GATEWAY.keys()].sort());
});
