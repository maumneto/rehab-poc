import assert from "node:assert/strict";
import { it } from "node:test";
import { NonceQueue } from "../src/adapters/ledger/nonces.ts";

it("não repete um nonce quando o nó responde com atraso", async () => {
  const answers = [5, 5, 6, 5]; // o nó ainda não viu as transações anteriores
  const queue = new NonceQueue(async () => answers.shift()!);
  const used = await Promise.all(Array.from({ length: 4 }, () => queue.send("a", async (n) => n)));
  assert.deepEqual(used, [5, 6, 7, 8]);
});

it("acompanha o nó quando outro programa usa a mesma conta", async () => {
  const answers = [1, 9];
  const queue = new NonceQueue(async () => answers.shift()!);
  assert.equal(await queue.send("a", async (n) => n), 1);
  assert.equal(await queue.send("a", async (n) => n), 9);
});

it("depois de uma falha, volta ao que o nó informa e não trava a fila", async () => {
  const queue = new NonceQueue(async () => 3);
  assert.equal(await queue.send("a", async (n) => n), 3);
  const failed = queue.send("a", async () => {
    throw new Error("recusada");
  });
  const following = queue.send("a", async (n) => n);
  await assert.rejects(failed, /recusada/);
  assert.equal(await following, 3);
});

it("mantém uma sequência por conta", async () => {
  const queue = new NonceQueue(async () => 0);
  const send = (address: string) => queue.send(address, async (n) => n);
  assert.deepEqual(await Promise.all([send("a"), send("b"), send("a"), send("b")]), [0, 0, 1, 1]);
});

it("com a fila em movimento, não consulta o nó a cada envio, mas volta a consultar depois de uma falha", async () => {
  let asked = 0;
  const queue = new NonceQueue(async () => {
    asked++;
    return 7;
  });
  const used = await Promise.all(Array.from({ length: 5 }, () => queue.send("a", async (n) => n)));
  assert.deepEqual(used, [7, 8, 9, 10, 11]);
  assert.equal(asked, 1);

  const sent = [1, 2, 3].map((i) =>
    queue.send("b", async (n) => {
      if (i === 2) throw new Error("recusada");
      return n;
    }),
  );
  const results = await Promise.allSettled(sent);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
  assert.equal(asked, 3); // no início e depois da falha
});
