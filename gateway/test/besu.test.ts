import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { Transaction, Wallet } from "ethers";
import { BesuLedger } from "../src/adapters/ledger/besu.ts";
import { AppError } from "../src/domain.ts";

const ZERO = `0x${"0".repeat(64)}`;

/** Nó falso que aceita a transação e cai na segunda consulta ao recibo: toda conexão é cortada. */
async function noQueCai() {
  let caiu = false;
  let bloco = 1;
  let recibos = 0;
  const respostas: Record<string, (params: any[]) => unknown> = {
    eth_blockNumber: () => `0x${(bloco++).toString(16)}`,
    eth_getBlockByNumber: () => ({
      hash: ZERO, parentHash: ZERO, number: "0x1", timestamp: "0x1", nonce: "0x0000000000000000", difficulty: "0x1",
      gasLimit: "0x1", gasUsed: "0x0", miner: `0x${"0".repeat(40)}`, extraData: "0x", transactions: [],
    }),
    eth_gasPrice: () => "0x0",
    eth_getTransactionCount: () => "0x0",
    eth_estimateGas: () => "0x5208",
    eth_sendRawTransaction: ([bruta]) => Transaction.from(bruta).hash,
    eth_getTransactionReceipt: () => {
      caiu = ++recibos > 1;
      return null;
    },
  };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const parte of request) body += parte;
    if (caiu) return void request.socket.destroy();
    const pedidos = [JSON.parse(body)].flat();
    const lote = pedidos.map(({ id, method, params }) => ({ jsonrpc: "2.0", id, result: respostas[method]?.(params) ?? null }));
    if (caiu) return void request.socket.destroy();
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(Array.isArray(JSON.parse(body)) ? lote : lote[0]));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, caiu: () => caiu, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

it("se o nó Besu cai enquanto a transação é confirmada, responde 503 e o gateway continua no ar", async () => {
  const { server, caiu, url } = await noQueCai();
  const [gateway, paciente] = [Wallet.createRandom(), Wallet.createRandom()];
  const contrato = Wallet.createRandom().address;
  const ledger = new BesuLedger({
    url,
    chainId: 2027,
    contracts: { ConsentContract: contrato, AuditContract: contrato, ResourceRegistry: contrato },
    gatewayKey: gateway.privateKey,
    userKeys: new Map([[paciente.address, paciente.privateKey]]),
    receiptTimeoutMs: 1500,
  });
  // Uma rejeição sem tratamento encerraria o processo do gateway.
  const soltas: unknown[] = [];
  const anotar = (erro: unknown) => soltas.push(erro);
  process.on("unhandledRejection", anotar);
  try {
    await assert.rejects(
      ledger.revokeConsent(paciente.address, `0x${"1".repeat(64)}`),
      (erro) => erro instanceof AppError && erro.status === 503,
    );
    assert.ok(caiu(), "a falha deve ocorrer na espera pelo recibo, e não antes");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(soltas, []);
  } finally {
    process.off("unhandledRejection", anotar);
    ledger.close();
    server.closeAllConnections();
    server.close();
  }
});
