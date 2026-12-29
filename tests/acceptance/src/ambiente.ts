// Acesso ao ambiente em execução: tokens reais do Keycloak, API do gateway e contratos na rede Besu.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Contract, JsonRpcProvider, Wallet, id as keccakId } from "ethers";

const { env } = process;
export const RAIZ = path.join(import.meta.dirname, "../../..");
const GATEWAY = env.GATEWAY_URL ?? "https://127.0.0.1:3000";
const EMISSOR = env.OIDC_ISSUER ?? "https://127.0.0.1:8443/realms/rehab";
const COFRE = env.OPENBAO_URL ?? "https://127.0.0.1:18200";
// Os dois nós IPFS: um conteúdo eliminado não pode sobrar em nenhum.
const NOS_IPFS = (env.IPFS_API_URLS ?? "http://127.0.0.1:5001,http://127.0.0.1:5002").split(",");
const VALIDADOR = env.FHIR_VALIDATOR_URL ?? "https://127.0.0.1:8081/fhir";

export type Usuario = "paciente" | "medicoA" | "medicoB" | "cuidador" | "sistemaExterno";
type Conta = { address: string; privateKey: string; senha: string; referencia: string };

export function lerGerado<T>(nome: string): T {
  const arquivo = path.join(env.REHAB_GENERATED_DIR ?? path.join(RAIZ, "infra/generated"), nome);
  if (!existsSync(arquivo)) {
    throw new Error(`não encontrei ${arquivo}; rode antes rede:subir e contratos:implantar`);
  }
  return JSON.parse(readFileSync(arquivo, "utf8")) as T;
}

export const contas = lerGerado<Record<Usuario | "gateway", Conta>>("contas.json");
const cofre = lerGerado<{ token: string }>("cofre-gateway.json");
const contratos = lerGerado<Record<string, string>>("contratos.json");

export const provedor = new JsonRpcProvider(env.BESU_RPC_URL ?? "http://127.0.0.1:8545", undefined, {
  cacheTimeout: -1,
  pollingInterval: 100,
});

const tokens = new Map<Usuario, { valor: string; renovarEm: number }>();

/** Token do usuário, renovado antes de vencer: a execução pode durar mais que a validade dele. */
async function token(usuario: Usuario): Promise<string> {
  const atual = tokens.get(usuario);
  if (atual && Date.now() < atual.renovarEm) return atual.valor;
  const resposta = await fetch(`${EMISSOR}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "rehab-cli",
      username: usuario,
      password: contas[usuario].senha,
    }),
  });
  const corpo = (await resposta.json()) as { access_token?: string; expires_in: number };
  assert.ok(corpo.access_token, `login de ${usuario} falhou: ${JSON.stringify(corpo)}`);
  // Renova na metade da validade.
  tokens.set(usuario, { valor: corpo.access_token, renovarEm: Date.now() + corpo.expires_in * 500 });
  return corpo.access_token;
}

export interface Resposta {
  status: number;
  // Corpos de formatos variados; cada caso confere o que precisa.
  corpo: any;
}

export async function api(
  usuario: Usuario | null,
  metodo: "GET" | "POST" | "PUT" | "DELETE",
  rota: string,
  corpo?: unknown,
): Promise<Resposta> {
  const cabecalhos: Record<string, string> = {};
  if (usuario) {
    cabecalhos.authorization = `Bearer ${await token(usuario)}`;
  }
  if (corpo) cabecalhos["content-type"] = "application/json";
  const resposta = await fetch(`${GATEWAY}${rota}`, {
    method: metodo,
    headers: cabecalhos,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
}

export function esperarStatus(resposta: Resposta, status: number, contexto: string) {
  assert.equal(
    resposta.status,
    status,
    `${contexto}: esperado ${status}, obtido ${resposta.status} ${JSON.stringify(resposta.corpo).slice(0, 400)}`,
  );
}

/** Valida diretamente no HAPI, sem passar pelo gateway. */
export async function errosDeConformidade(recurso: { resourceType: string }): Promise<string[]> {
  const resposta = await fetch(`${VALIDADOR}/${recurso.resourceType}/$validate`, {
    method: "POST",
    headers: { "content-type": "application/fhir+json", accept: "application/fhir+json" },
    body: JSON.stringify(recurso),
    signal: AbortSignal.timeout(60_000),
  });
  const resultado = (await resposta.json()) as {
    resourceType: string;
    issue: { severity: string; diagnostics?: string }[];
  };
  assert.equal(resultado.resourceType, "OperationOutcome");
  return resultado.issue
    .filter((i) => i.severity === "error" || i.severity === "fatal")
    .map((i) => i.diagnostics ?? "erro sem descrição");
}

const abi = {
  ConsentContract: ["function revokeConsent(bytes32 policyId)"],
  ResourceRegistry: [
    "function getResource(bytes32 resourceId) view returns (tuple(bytes32 resourceId, address patient, bytes32 resourceType, string cid, bytes32 commitment, uint32 version, uint8 status))",
  ],
  AuditContract: [
    "function logAccess(address requester, address patient, bytes32 resourceId, uint8 action, uint8 decision)",
  ],
};

/** Envia uma transação direto ao contrato, sem o gateway, e devolve se ela foi aceita ou revertida. */
export async function transacaoDireta(
  usuario: Usuario,
  contrato: keyof typeof abi,
  metodo: string,
  argumentos: unknown[],
): Promise<"aceita" | "revertida"> {
  const conta = new Wallet(contas[usuario].privateKey, provedor);
  const instancia = new Contract(contratos[contrato]!, abi[contrato], conta);
  // Com o gás informado, a transação entra em um bloco mesmo que vá reverter.
  const transacao = await instancia.getFunction(metodo).send(...argumentos, {
    gasLimit: 500_000,
    gasPrice: 0,
    type: 0,
  });
  await provedor.waitForTransaction(transacao.hash, 1, 30_000);
  const recibo = await provedor.getTransactionReceipt(transacao.hash);
  return recibo!.status === 1 ? "aceita" : "revertida";
}

/** Registro do recurso, lido direto do contrato. */
export async function registroNaCadeia(recurso: string) {
  const contrato = new Contract(contratos.ResourceRegistry!, abi.ResourceRegistry, provedor);
  const registro = await contrato.getFunction("getResource").staticCall(keccakId(recurso));
  return {
    cid: registro.cid as string,
    compromisso: registro.commitment as string,
    versao: Number(registro.version),
    eliminado: registro.status === 1n,
  };
}

/** Lê o conteúdo direto do IPFS, sem o gateway. */
export async function conteudoNoIpfs(cid: string): Promise<string> {
  const resposta = await fetch(`${NOS_IPFS[0]}/api/v0/cat?arg=${cid}`, { method: "POST" });
  assert.ok(resposta.ok, `IPFS respondeu ${resposta.status}`);
  return resposta.text();
}

/** Procura o bloco em cada nó, sem consultar a rede. Devolve quantos nós ainda o têm. */
export async function nosComConteudo(cid: string): Promise<number> {
  let total = 0;
  for (const url of NOS_IPFS) {
    const resposta = await fetch(`${url}/api/v0/block/stat?offline=true&arg=${cid}`, { method: "POST" });
    const texto = await resposta.text();
    if (resposta.ok) total++;
    else assert.match(texto, /not found/, `resposta inesperada do IPFS: ${texto}`);
  }
  return total;
}

export async function chaveExiste(compromisso: string): Promise<boolean> {
  const resposta = await fetch(`${COFRE}/v1/rehab/conteudo/${compromisso}`, {
    headers: { "x-vault-token": cofre.token },
  });
  assert.ok([200, 404].includes(resposta.status), `o cofre respondeu ${resposta.status}`);
  return resposta.status === 200;
}

/**
 * Age sobre um contêiner: "stop", "start" ou "sh" (executa um script dentro dele).
 * REHAB_COMANDO_SERVICO permite usar outro programa quando os serviços não rodam em Docker.
 */
export function servico(acao: "stop" | "start" | "sh", nome: string, script = "") {
  const externo = env.REHAB_COMANDO_SERVICO;
  const [programa, ...argumentos] = externo
    ? [externo, acao, nome, script]
    : acao === "sh"
      ? ["docker", "compose", "exec", "-T", nome, "sh", "-c", script]
      : ["docker", "compose", acao, nome];
  execFileSync(programa!, argumentos, { cwd: path.join(RAIZ, "infra"), stdio: ["ignore", "ignore", "pipe"] });
}

/** Número de pares que o validador 1 enxerga. */
export const pares = async () => Number(await provedor.send("net_peerCount", []));

export async function esperarPares(quantidade: number, segundos: number) {
  const limite = Date.now() + segundos * 1000;
  while ((await pares()) !== quantidade) {
    assert.ok(Date.now() < limite, `o validador 1 não chegou a ${quantidade} pares em ${segundos} s`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export async function conferirGateway() {
  let resposta: Resposta;
  try {
    resposta = await api(null, "GET", "/health");
  } catch {
    throw new Error(`o gateway não responde em ${GATEWAY}; rode npm run gateway em outro terminal`);
  }
  if (resposta.status !== 200) {
    throw new Error(`o gateway está degradado: ${JSON.stringify(resposta.corpo)}`);
  }
}

/** Sem o validador, todos os casos falhariam pelo mesmo motivo: melhor parar antes, com a causa. */
export async function conferirValidador() {
  try {
    // Uma Observation com códigos exige as terminologias; um recurso simples não provaria nada.
    const exemplo = path.join(RAIZ, "infra/hapi/aquecimento.json");
    await errosDeConformidade(JSON.parse(readFileSync(exemplo, "utf8")));
  } catch (erro) {
    const causa = erro instanceof Error ? (erro.cause ?? erro) : erro;
    throw new Error(`o validador HAPI não consegue validar (${String(causa)}); rode npm run rede:subir para aquecê-lo ou npm run diagnostico`);
  }
}
