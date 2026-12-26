"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { computeAddress, decodeRlp } = require("ethers");
const { gerarRede } = require("../scripts/gerar-rede.js");

for (const validadores of [4, 7, 10]) {
  test(`gera uma rede coerente com ${validadores} validadores`, () => {
    const rede = gerarRede({ validadores, periodo: 2 });

    const [vanity, enderecos, votos, rodada, selos] = decodeRlp(rede.genesis.extraData);
    assert.equal(vanity, `0x${"00".repeat(32)}`);
    assert.deepEqual([votos, rodada, selos], [[], "0x", []]);
    assert.deepEqual(
      enderecos,
      rede.chaves.map((chave) => computeAddress(chave).toLowerCase()).sort(),
    );

    assert.equal(new Set(rede.staticNodes).size, validadores);
    assert.equal(Object.keys(rede.compose.services).length, validadores);
    assert.equal(rede.genesis.config.qbft.blockperiodseconds, 2);
  });
}

test("cada enode aponta para o IP do próprio validador", () => {
  const { staticNodes, compose } = gerarRede({ validadores: 4, periodo: 1 });
  Object.values(compose.services).forEach((servico, i) => {
    const ip = servico.networks["besu-p2p"].ipv4_address;
    assert.ok(staticNodes[i].endsWith(`@${ip}:30303`));
  });
});

test("recusa menos de 4 validadores e valores inválidos", () => {
  assert.throws(() => gerarRede({ validadores: 3, periodo: 1 }), /--validadores/);
  assert.throws(() => gerarRede({ validadores: NaN, periodo: 1 }), /--validadores/);
  assert.throws(() => gerarRede({ validadores: 4, periodo: 0 }), /--periodo/);
});
