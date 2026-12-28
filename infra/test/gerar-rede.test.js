"use strict";

const assert = require("node:assert/strict");
const { X509Certificate, createPrivateKey } = require("node:crypto");
const { test } = require("node:test");
const { computeAddress, decodeRlp } = require("ethers");
const { gerarCertificados } = require("../scripts/certificados.js");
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

test("cada usuário do Keycloak corresponde a uma conta, com o mesmo sub e papel", () => {
  const { realm, contas } = gerarRede({ validadores: 4, periodo: 1 });
  assert.equal(realm.users.length, 5);
  for (const usuario of realm.users) {
    const conta = contas[usuario.username];
    assert.equal(usuario.id, conta.sub);
    assert.deepEqual(usuario.realmRoles, [conta.papel]);
    assert.equal(usuario.credentials[0].value, conta.senha);
  }
  assert.equal(new Set(Object.values(contas).map((c) => c.address)).size, 7);
});

test("certificado dos serviços é assinado pela autoridade local e vale para os endereços usados", async () => {
  const arquivos = await gerarCertificados();
  const ca = new X509Certificate(arquivos["ca.crt"]);
  const servidor = new X509Certificate(arquivos["servidor.crt"]);
  assert.ok(ca.ca && ca.verify(ca.publicKey));
  assert.ok(!servidor.ca && servidor.verify(ca.publicKey));
  assert.ok(servidor.checkPrivateKey(createPrivateKey(arquivos["servidor.key"])));
  assert.equal(servidor.checkIP("127.0.0.1"), "127.0.0.1");
  assert.equal(servidor.checkHost("openbao"), "openbao");
});

test("recusa menos de 4 validadores e valores inválidos", () => {
  assert.throws(() => gerarRede({ validadores: 3, periodo: 1 }), /--validadores/);
  assert.throws(() => gerarRede({ validadores: NaN, periodo: 1 }), /--validadores/);
  assert.throws(() => gerarRede({ validadores: 4, periodo: 0 }), /--periodo/);
});
