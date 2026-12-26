// Confirma que todos os validadores estão conectados entre si e que a rede produz blocos.
"use strict";

const { readFileSync } = require("node:fs");
const path = require("node:path");

async function rpc(porta, method, params = []) {
  const resposta = await fetch(`http://127.0.0.1:${porta}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(5000),
  });
  const { result, error } = await resposta.json();
  if (error) throw new Error(`${method}: ${error.message}`);
  return result;
}

async function main() {
  const { validadores, periodoSegundos } = JSON.parse(
    readFileSync(path.join(__dirname, "../generated/rede.json"), "utf8"),
  );
  const portas = Array.from({ length: validadores }, (_, i) => 8545 + i);

  for (const porta of portas) {
    const pares = Number(await rpc(porta, "net_peerCount"));
    if (pares !== validadores - 1) {
      throw new Error(`porta ${porta}: ${pares} pares, esperados ${validadores - 1}`);
    }
  }
  const ativos = await rpc(portas[0], "qbft_getValidatorsByBlockNumber", ["latest"]);
  if (ativos.length !== validadores) throw new Error(`${ativos.length} validadores ativos`);

  const antes = Number(await rpc(portas[0], "eth_blockNumber"));
  await new Promise((resolve) => setTimeout(resolve, (periodoSegundos * 2 + 1) * 1000));
  const depois = Number(await rpc(portas[0], "eth_blockNumber"));
  if (depois <= antes) throw new Error(`a rede parou no bloco ${antes}`);

  console.log(`${validadores} validadores conectados; bloco ${depois}.`);
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}`);
  process.exit(1);
});
