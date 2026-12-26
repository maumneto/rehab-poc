// Acesso ao ambiente em execução: tokens reais do Keycloak, API do gateway e contratos na rede Besu.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Contract, JsonRpcProvider, Wallet } from "ethers";

const { env } = process;
export const RAIZ = path.join(import.meta.dirname, "../../..");
const GATEWAY = env.GATEWAY_URL ?? "http://127.0.0.1:3000";
const EMISSOR = env.OIDC_ISSUER ?? "http://127.0.0.1:8080/realms/rehab";
const VALIDADOR = env.FHIR_VALIDATOR_URL ?? "http://127.0.0.1:8081/fhir";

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
const contratos = lerGerado<Record<string, string>>("contratos.json");

export const provedor = new JsonRpcProvider(env.BESU_RPC_URL ?? "http://127.0.0.1:8545", undefined, {
  cacheTimeout: -1,
  pollingInterval: 100,
});

const tokens = new Map<Usuario, Promise<string>>();

async function pedirToken(usuario: Usuario): Promise<string> {
  const resposta = await fetch(`${EMISSOR}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "rehab-cli",
      username: usuario,
      password: contas[usuario].senha,
    }),
  });
  const corpo = (await resposta.json()) as { access_token?: string };
  assert.ok(corpo.access_token, `login de ${usuario} falhou: ${JSON.stringify(corpo)}`);
  return corpo.access_token;
}

export interface Resposta {
  status: number;
  // Corpos de formatos variados; cada caso confere o que precisa.
  corpo: any;
}

export async function api(
  usuario: Usuario | null,
  metodo: "GET" | "POST" | "DELETE",
  rota: string,
  corpo?: unknown,
): Promise<Resposta> {
  const cabecalhos: Record<string, string> = {};
  if (usuario) {
    if (!tokens.has(usuario)) tokens.set(usuario, pedirToken(usuario));
    cabecalhos.authorization = `Bearer ${await tokens.get(usuario)}`;
  }
  if (corpo) cabecalhos["content-type"] = "application/json";
  const resposta = await fetch(`${GATEWAY}${rota}`, {
    method: metodo,
    headers: cabecalhos,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: resposta.status, corpo: await resposta.json() };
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
