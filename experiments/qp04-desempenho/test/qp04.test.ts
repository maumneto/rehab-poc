import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { idDaPolitica } from "../src/cadeia.ts";
import { Confirmador } from "../src/confirmador.ts";
import { resumirK6 } from "../src/k6.ts";
import { COMBINACOES, chaveDe, planejar } from "../src/plano.ts";
import { lerLinha } from "../src/recursos.ts";
import { agrupar, classificar, comparar, estatistica } from "../src/resumir.ts";
import { esperarPares } from "../src/rede.ts";
import { Rpc } from "../src/rpc.ts";
import { ConteinerReiniciou, Vigia } from "../src/vigia.ts";

describe("plano", () => {
  it("tem os blocos B1 e B2, com o ponto em comum medido uma vez", () => {
    assert.equal(COMBINACOES.length, 8);
    assert.equal(COMBINACOES.filter((c) => c.clientes === 100 && c.atraso === 0).length, 1);
  });
  it("repete tudo 5 vezes, em ordem sorteada mas reproduzível", () => {
    const plano = planejar(4).filter((p) => p.repeticao > 0);
    // 8 combinações × 5 operações, 5 leituras sem blockchain e 4 efeitos da revogação.
    assert.equal(plano.length, 5 * (8 * 5 + 5 + 4));
    assert.equal(new Set(plano.map(chaveDe)).size, plano.length);
    assert.deepEqual(planejar(4), planejar(4));
    const ordem = (r: number) => plano.filter((p) => p.repeticao === r).map((p) => `${p.clientes}/${p.atraso}`).join();
    assert.notEqual(ordem(1), ordem(2));
    assert.ok(!planejar(7).some((p) => p.operacao === "leitura-sem-blockchain"));
  });
  it("mede a revogação logo depois da concessão das mesmas políticas", () => {
    const plano = planejar(7);
    plano.forEach((p, i) => {
      if (p.operacao === "revogacao") assert.equal(chaveDe({ ...p, operacao: "concessao" }), chaveDe(plano[i - 1]!));
    });
  });
});

describe("medidas", () => {
  it("calcula a vazão do primeiro envio à última conclusão", () => {
    const valores = (v: object) => ({ values: v });
    const medida = resumirK6({
      latencia: valores({ avg: 1000, med: 900, "p(95)": 1500, "p(99)": 1600, max: 1700 }),
      inicio: valores({ min: 1_000_000 }), fim: valores({ max: 1_010_000 }), sucessos: valores({ count: 50 }),
    });
    assert.equal(medida.vazao, 5);
    assert.equal(medida.erros, 0);
    assert.equal(medida.p95, 1500);
  });
  it("lê o docker stats, inclusive com códigos do terminal", () => {
    const linha = '\u001b[2J\u001b[H{"Name":"rehab-besu-validator-1-1","CPUPerc":"12.50%","MemUsage":"1.5GiB / 2GiB"}';
    assert.deepEqual(lerLinha(linha), { nome: "besu-validator-1", cpu: 12.5, memoria: 1536 });
    assert.equal(lerLinha('{"Name":"x","CPUPerc":"--","MemUsage":"-- / --"}'), null);
  });
  it("agrega as repetições com média e desvio padrão amostral", () => {
    assert.deepEqual(estatistica([1, 2, 3]), { media: 2, desvio: 1 });
    const execucao = (media: number) =>
      ({ operacao: "leitura", validadores: 4, clientes: 10, atraso: 0, medida: { media, sucessos: 5, erros: 1 } }) as any;
    const [grupo] = agrupar([execucao(10), execucao(20)]);
    assert.equal(grupo!.repeticoes, 2);
    assert.equal(grupo!.erros, 2);
    assert.equal(grupo!.valores.media!.media, 15);
  });
});

// Que o id é o do contrato, a própria medição mostra: com outro id, toda revogação seria revertida.
it("dá um id diferente a cada política", () => {
  const [paciente, medico] = ["0x70997970C51812dc3A010C7d01b50e0d17dc79C8", "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"];
  assert.match(idDaPolitica(paciente, medico, 0), /^0x[0-9a-f]{64}$/);
  assert.notEqual(idDaPolitica(paciente, medico, 0), idDaPolitica(paciente, medico, 1));
});

it("o confirmador avisa na inclusão, acusa a transação revertida e não perde blocos", async () => {
  let bloco = 1;
  const blocos: Record<number, object[]> = {
    2: [{ transactionHash: "0xa", status: "0x1" }],
    3: [{ transactionHash: "0xb", status: "0x0" }],
  };
  const no = createServer(async (pedido, resposta) => {
    let corpo = "";
    for await (const parte of pedido) corpo += parte;
    const lote = JSON.parse(corpo).map(({ id, method, params }: any) => ({
      id, result: method === "eth_blockNumber" ? `0x${bloco.toString(16)}` : blocos[Number(params[0])] ?? [],
    }));
    resposta.end(JSON.stringify(lote));
  });
  await new Promise<void>((pronto) => no.listen(0, "127.0.0.1", pronto));
  const confirmador = new Confirmador(new Rpc(`http://127.0.0.1:${(no.address() as AddressInfo).port}`));
  const url = await confirmador.iniciar();
  const respostas = Promise.all(["0xa", "0xb"].map(async (hash) => (await fetch(`${url}/${hash}`)).text()));
  setTimeout(() => (bloco = 3), 50); // dois blocos de uma vez
  assert.deepEqual(await respostas, ["ok", "falhou"]);
  assert.equal(await confirmador.esperar("0xa"), true); // já incluída antes de alguém perguntar
  assert.equal(await confirmador.esperar("0xc", 50), null);
  await confirmador.parar();
  no.closeAllConnections();
  no.close();
});

it("espera os validadores se conectarem e, no fim do prazo, diz o que falta", async () => {
  const respostas = ["0x0", "0x2", "0x2", "0x3"];
  const no = { chamar: async () => respostas.shift() ?? "0x2" } as unknown as Rpc;
  await esperarPares(no, 3, 5000, 1);
  assert.equal(respostas.length, 0);
  await assert.rejects(esperarPares(no, 3, 20, 1), /deveria ter 3 pares e tem 2/);
  const fora = { chamar: async () => Promise.reject(new Error("ECONNREFUSED")) } as unknown as Rpc;
  await assert.rejects(esperarPares(fora, 3, 20, 1), /não responde/);
});

it("o vigia acusa o contêiner que reiniciou ou sumiu, e tolera uma consulta que falha", async () => {
  const antes = new Map([["besu-validator-1", "running 10:15"], ["gateway", "running 10:16"]]);
  const respostas = [antes, new Error("docker ocupado"), antes, new Map([...antes, ["besu-validator-1", "running 10:26"]])];
  const vigia = await Vigia.iniciar(async () => {
    const resposta = respostas.length > 1 ? respostas.shift()! : respostas[0]!;
    if (resposta instanceof Error) throw resposta;
    return resposta as Map<string, string>;
  }, 5);
  await assert.rejects(vigia.falha, (erro) => erro instanceof ConteinerReiniciou && /besu-validator-1/.test(erro.message));
  assert.equal(respostas.length, 1);
  await assert.rejects(vigia.conferir(), ConteinerReiniciou);
  vigia.parar();
  let lista = antes;
  const outro = await Vigia.iniciar(async () => lista, 60_000);
  await outro.conferir();
  lista = new Map([["besu-validator-1", "running 10:15"]]);
  await assert.rejects(outro.conferir(), /gateway/);
  outro.parar();
});

it("classifica a latência diante dos estudos, na condição fixada no protocolo", () => {
  assert.deepEqual([300, 340, 341, 5200, 5201].map((v) => classificar(v, [5200, 340, 730])), [
    "melhor", "melhor", "dentro da faixa", "dentro da faixa", "pior",
  ]);
  const { estudos } = JSON.parse(readFileSync(new URL("../referencias.json", import.meta.url), "utf8"));
  const grupo = (validadores: number, clientes: number, media: number) =>
    ({ operacao: "concessao", validadores, clientes, atraso: 0, valores: { media: { media, desvio: null } } }) as any;
  const linhas = comparar([grupo(4, 500, 100), grupo(7, 500, 1365)], estudos);
  assert.deepEqual(linhas.map((l) => [l.operacao, l.menor, l.maior, l.resultado]), [
    ["concessao", 340, 5200, "dentro da faixa"],
    ["revogacao", 360, 5300, null],
    ["efeito-da-revogacao", 1800, 1840, null],
  ]);
});
