// Prepara o OpenBao: inicializa na primeira vez, cria a área de chaves e emite a credencial do
// gateway. Pode ser repetido sem efeito colateral.
"use strict";

const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const URL_COFRE = process.env.OPENBAO_URL ?? "https://127.0.0.1:18200";
const GERADOS = process.env.REHAB_GENERATED_DIR ?? path.join(__dirname, "../generated");
const ARQUIVO_ADMIN = path.join(GERADOS, "cofre-admin.json");
const ARQUIVO_GATEWAY = path.join(GERADOS, "cofre-gateway.json");

// Sem "update": uma chave gravada não pode ser trocada, só lida ou destruída.
const POLITICA = 'path "rehab/*" { capabilities = ["create", "read", "delete"] }';

async function chamar(metodo, rota, { token, corpo, aceitar = [] } = {}) {
  const resposta = await fetch(`${URL_COFRE}/v1/${rota}`, {
    method: metodo,
    headers: token ? { "x-vault-token": token } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const texto = await resposta.text();
  if (!resposta.ok && !aceitar.includes(resposta.status)) {
    throw new Error(`${metodo} ${rota}: HTTP ${resposta.status} ${texto}`);
  }
  return { status: resposta.status, dados: texto ? JSON.parse(texto) : null };
}

const ler = (arquivo) => (existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : null);
const gravar = (arquivo, dados) =>
  writeFileSync(arquivo, `${JSON.stringify(dados, null, 2)}\n`, { mode: 0o600 });

async function esperarAtivo() {
  for (let tentativa = 0; tentativa < 30; tentativa++) {
    const { status } = await chamar("GET", "sys/health", { aceitar: [429, 501, 503] });
    if (status === 200) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("o cofre não ficou ativo");
}

async function main() {
  const { dados: estado } = await chamar("GET", "sys/init");
  if (!estado.initialized) {
    const { dados } = await chamar("PUT", "sys/init", {
      corpo: { recovery_shares: 1, recovery_threshold: 1 },
    });
    gravar(ARQUIVO_ADMIN, { token: dados.root_token, chaveDeRecuperacao: dados.recovery_keys[0] });
  }
  await esperarAtivo();

  const admin = ler(ARQUIVO_ADMIN);
  if (!admin) {
    throw new Error("o cofre já existe, mas falta cofre-admin.json; recrie com npm run rede:parar -- --limpar");
  }
  const { token } = admin;

  const { dados: areas } = await chamar("GET", "sys/mounts", { token });
  if (!areas.data["rehab/"]) {
    // KV versão 1: sem histórico, para que destruir uma chave não deixe versões antigas (RF6).
    await chamar("POST", "sys/mounts/rehab", { token, corpo: { type: "kv", options: { version: "1" } } });
  }
  await chamar("PUT", "sys/policies/acl/rehab-gateway", { token, corpo: { policy: POLITICA } });

  const atual = ler(ARQUIVO_GATEWAY);
  if (atual) {
    const { status } = await chamar("POST", "auth/token/renew-self", { token: atual.token, aceitar: [403] });
    if (status === 200) return;
  }
  const { dados: novo } = await chamar("POST", "auth/token/create", {
    token,
    corpo: { policies: ["rehab-gateway"], no_parent: true, period: "768h" },
  });
  gravar(ARQUIVO_GATEWAY, { token: novo.auth.client_token });
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}${erro.cause ? ` (${erro.cause.message})` : ""}`);
  process.exit(1);
});
