// Gera, em infra/generated, tudo o que a rede QBFT precisa para subir: gênese, chaves dos
// validadores, contas de desenvolvimento, realm do Keycloak, certificados TLS, chaves do IPFS e do
// OpenBao e o arquivo Compose dos validadores.
//
// Uso: node infra/scripts/gerar-rede.js [--validadores 4] [--periodo 1]
"use strict";

const { randomBytes, randomUUID } = require("node:crypto");
const { existsSync, mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { Wallet, concat, encodeRlp, zeroPadValue } = require("ethers");
const { gerarCertificados } = require("./certificados.js");

const INFRA = path.join(__dirname, "..");
const BESU_IMAGE = "hyperledger/besu:26.12.1";
const CHAIN_ID = 2027;
const ORIGENS_WEB = ["https://127.0.0.1:3000", "https://localhost:3000"];
const CONTAS_DE_SERVICO = ["implantador", "gateway"];
// Usuários fictícios. O gateway guarda a conta blockchain de cada um (ADR 003).
const USUARIOS = {
  paciente: { papel: "paciente", referencia: "Patient/paciente", nome: ["Paciente", "Sintético"] },
  medicoA: { papel: "medico", referencia: "Practitioner/medico-a", nome: ["Médico", "A"] },
  medicoB: { papel: "medico", referencia: "Practitioner/medico-b", nome: ["Médico", "B"] },
  cuidador: { papel: "cuidador", referencia: "RelatedPerson/cuidador", nome: ["Cuidador", "Sintético"] },
  sistemaExterno: { papel: "sistema", referencia: "Device/sistema-externo", nome: ["Sistema", "Externo"] },
};

const ipDoValidador = (indice) => `172.28.0.${10 + indice}`;

/** extraData do QBFT: RLP([vanity, validadores, votos, rodada, selos]). */
function extraData(enderecos) {
  const vanity = zeroPadValue("0x", 32);
  return encodeRlp([vanity, enderecos, [], "0x", []]);
}

function genese(enderecos, periodo) {
  return {
    config: {
      chainId: CHAIN_ID,
      berlinBlock: 0,
      londonBlock: 0,
      shanghaiTime: 0,
      cancunTime: 0,
      zeroBaseFee: true,
      qbft: {
        epochlength: 30000,
        blockperiodseconds: periodo,
        requesttimeoutseconds: periodo * 2,
      },
    },
    nonce: "0x0",
    timestamp: "0x0",
    gasLimit: "0x1fffffffffffff",
    difficulty: "0x1",
    // Valor fixo que identifica blocos de protocolos BFT no Besu.
    mixHash: "0x63746963616c2062797a616e74696e65206661756c7420746f6c6572616e6365",
    coinbase: "0x0000000000000000000000000000000000000000",
    extraData: extraData(enderecos),
    alloc: {},
  };
}

function enode(carteira, indice) {
  const chavePublica = carteira.signingKey.publicKey.slice(4); // sem "0x04"
  return `enode://${chavePublica}@${ipDoValidador(indice)}:30303`;
}

function compose(total) {
  const services = {};
  const volumes = {};
  for (let i = 1; i <= total; i++) {
    const nome = `besu-validator-${i}`;
    // O validador 1 também atende o gateway e os clientes da QP04, e consome mais (ADR 022).
    const limite = i === 1 ? "1400m" : "1100m";
    volumes[nome] = {};
    services[nome] = {
      image: BESU_IMAGE,
      environment: { BESU_OPTS: "-Xmx${BESU_HEAP:-256m}", MALLOC_ARENA_MAX: "2" },
      command: [
        "--data-path=/opt/besu/data",
        "--genesis-file=/config/genesis.json",
        "--node-private-key-file=/config/validador/key",
        "--static-nodes-file=/config/static-nodes.json",
        "--discovery-enabled=false",
        "--nat-method=NONE",
        `--p2p-host=${ipDoValidador(i)}`,
        "--sync-mode=FULL",
        // O formato padrão, Bonsai, mantém caches do estado que passam de 1 GB por nó (ADR 022).
        "--data-storage-format=FOREST",
        "--Xplugin-rocksdb-cache-capacity=33554432",
        "--min-gas-price=0",
        "--rpc-http-enabled",
        "--rpc-http-host=0.0.0.0",
        // O padrão, 80, recusaria parte dos clientes da QP04: mediria a porta de entrada, e não a rede.
        "--rpc-http-max-active-connections=2000",
        // O gateway audita com uma só conta, e o padrão, 200 pendentes por conta, recusaria eventos.
        "--tx-pool-max-future-by-sender=5000",
        "--rpc-http-api=ETH,NET,WEB3,QBFT,TXPOOL",
        "--host-allowlist=*",
      ],
      volumes: [
        `${nome}:/opt/besu/data`,
        "./generated/genesis.json:/config/genesis.json:ro",
        "./generated/static-nodes.json:/config/static-nodes.json:ro",
        `./generated/validador-${i}:/config/validador:ro`,
      ],
      ports: [`127.0.0.1:${8544 + i}:8545`],
      networks: { "besu-p2p": { ipv4_address: ipDoValidador(i) }, app: {} },
      healthcheck: {
        test: ["CMD", "bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8545"],
        interval: "5s",
        timeout: "3s",
        retries: 24,
      },
      mem_limit: limite,
      memswap_limit: limite,
      restart: "on-failure:5",
    };
  }
  return { services, volumes };
}

const novaSenha = () => randomBytes(18).toString("base64url");

function novaConta() {
  const { address, privateKey } = Wallet.createRandom();
  return { address, privateKey };
}

function gerarContas() {
  const servicos = CONTAS_DE_SERVICO.map((nome) => [nome, novaConta()]);
  const usuarios = Object.entries(USUARIOS).map(([usuario, { papel, referencia, nome }]) => [
    usuario,
    { ...novaConta(), sub: randomUUID(), papel, referencia, nome: nome.join(" "), senha: novaSenha() },
  ]);
  return Object.fromEntries([...servicos, ...usuarios]);
}

/** Realm importado pelo Keycloak ao iniciar. O "sub" de cada usuário é o id definido aqui. */
function realm(contas) {
  const audiencia = {
    name: "audiencia-gateway",
    protocol: "openid-connect",
    protocolMapper: "oidc-audience-mapper",
    config: { "included.custom.audience": "rehab-gateway", "access.token.claim": "true" },
  };
  return {
    realm: "rehab",
    enabled: true,
    sslRequired: "all",
    roles: { realm: [...new Set(Object.values(USUARIOS).map((u) => u.papel))].map((name) => ({ name })) },
    clients: [
      {
        clientId: "rehab-cli",
        enabled: true,
        publicClient: true,
        standardFlowEnabled: false,
        // Login por usuário e senha, para uso nos testes automatizados.
        directAccessGrantsEnabled: true,
        protocolMappers: [audiencia],
      },
      {
        // Página web servida pelo gateway: código de autorização com PKCE.
        clientId: "rehab-web",
        enabled: true,
        publicClient: true,
        standardFlowEnabled: true,
        directAccessGrantsEnabled: false,
        redirectUris: ORIGENS_WEB.map((origem) => `${origem}/app/`),
        webOrigins: ORIGENS_WEB,
        attributes: {
          "pkce.code.challenge.method": "S256",
          "post.logout.redirect.uris": ORIGENS_WEB.map((origem) => `${origem}/app/`).join("##"),
        },
        protocolMappers: [audiencia],
      },
    ],
    users: Object.entries(USUARIOS).map(([username, { papel, nome }]) => ({
      id: contas[username].sub,
      username,
      firstName: nome[0],
      lastName: nome[1],
      email: `${username.toLowerCase()}@example.org`,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: "password", value: contas[username].senha, temporary: false }],
      realmRoles: [papel],
    })),
  };
}

function gerarRede({ validadores, periodo }) {
  if (!Number.isInteger(validadores) || validadores < 4 || validadores > 100) {
    throw new Error("--validadores deve ser um inteiro entre 4 e 100 (DA2: mínimo de 4)");
  }
  if (!Number.isInteger(periodo) || periodo < 1) {
    throw new Error("--periodo deve ser um inteiro de segundos, a partir de 1");
  }
  const carteiras = Array.from({ length: validadores }, () => Wallet.createRandom());
  // O QBFT exige os endereços em ordem crescente na gênese.
  const enderecos = carteiras.map((c) => c.address.toLowerCase()).sort();
  const contas = gerarContas();
  return {
    chaves: carteiras.map((c) => c.privateKey),
    genesis: genese(enderecos, periodo),
    staticNodes: carteiras.map((c, i) => enode(c, i + 1)),
    contas,
    realm: realm(contas),
    swarmKey: `/key/swarm/psk/1.0.0/\n/base16/\n${randomBytes(32).toString("hex")}\n`,
    seloDoCofre: randomBytes(32).toString("base64"),
    compose: compose(validadores),
    rede: { chainId: CHAIN_ID, validadores, periodoSegundos: periodo, imagem: BESU_IMAGE },
  };
}

function gravar(rede, certificados, destino) {
  const json = (valor) => `${JSON.stringify(valor, null, 2)}\n`;
  const gravarEm = (nome, conteudo) => writeFileSync(path.join(destino, nome), conteudo);

  mkdirSync(destino, { recursive: true });
  rede.chaves.forEach((chave, i) => {
    mkdirSync(path.join(destino, `validador-${i + 1}`), { recursive: true });
    gravarEm(`validador-${i + 1}/key`, chave);
  });
  gravarEm("genesis.json", json(rede.genesis));
  gravarEm("static-nodes.json", json(rede.staticNodes));
  gravarEm("contas.json", json(rede.contas));
  gravarEm("keycloak-realm.json", json(rede.realm));
  gravarEm("swarm.key", rede.swarmKey);
  gravarEm("openbao-selo.key", rede.seloDoCofre);
  mkdirSync(path.join(destino, "tls"), { recursive: true });
  for (const [nome, conteudo] of Object.entries(certificados)) gravarEm(`tls/${nome}`, conteudo);
  gravarEm("compose.validadores.json", json(rede.compose));
  gravarEm("rede.json", json(rede.rede));
}

async function main() {
  const { values } = parseArgs({
    options: {
      validadores: { type: "string", default: "4" },
      periodo: { type: "string", default: "1" },
    },
  });
  const destino = path.join(INFRA, "generated");
  if (existsSync(path.join(destino, "genesis.json"))) {
    throw new Error("já existe uma rede em infra/generated; apague-a com: npm run rede:parar -- --limpar");
  }
  const rede = gerarRede({
    validadores: Number(values.validadores),
    periodo: Number(values.periodo),
  });
  gravar(rede, await gerarCertificados(), destino);
  // Faz "docker compose", dentro de infra/, carregar também o arquivo dos validadores.
  writeFileSync(
    path.join(INFRA, ".env"),
    [
      "COMPOSE_PATH_SEPARATOR=:",
      "COMPOSE_FILE=docker-compose.yml:generated/compose.validadores.json",
      `KEYCLOAK_ADMIN_PASSWORD=${novaSenha()}`,
      "",
    ].join("\n"),
  );
  console.log(`Rede gerada: ${values.validadores} validadores, um bloco a cada ${values.periodo} s.`);
}

module.exports = { gerarRede, gravar };

if (require.main === module) {
  main().catch((erro) => {
    console.error(`Erro: ${erro.message}`);
    process.exit(1);
  });
}
