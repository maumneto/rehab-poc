import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { OidcAuth } from "./adapters/auth/oidc.ts";
import { HapiValidator } from "./adapters/fhir/hapi.ts";
import { FileAccounts, type AccountsFile } from "./adapters/keys/accounts.ts";
import { OpenBaoKeys } from "./adapters/keys/openbao.ts";
import { BesuLedger } from "./adapters/ledger/besu.ts";
import { IpfsStorage } from "./adapters/storage/ipfs.ts";
import { buildApp } from "./http/app.ts";

const { env } = process;
const generated = env.REHAB_GENERATED_DIR ?? path.join(import.meta.dirname, "../../infra/generated");

function load<T>(name: string, hint: string): T {
  const file = path.join(generated, name);
  if (!existsSync(file)) {
    console.error(`Não encontrei ${file}. Rode antes: ${hint}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

const pacientes = path.join(generated, "pacientes.json");
const contas = {
  ...load<AccountsFile>("contas.json", "npm run rede:subir"),
  // Pacientes sintéticos, se já tiverem sido criados (npm run dados:contas).
  ...(existsSync(pacientes) ? (JSON.parse(readFileSync(pacientes, "utf8")) as AccountsFile) : {}),
};
const contratos = load<{
  chainId: number;
  ConsentContract: string;
  AuditContract: string;
  ResourceRegistry: string;
}>("contratos.json", "npm run contratos:implantar");

const cofre = load<{ token: string }>("cofre-gateway.json", "npm run rede:subir");
const pem = (name: string) => readFileSync(path.join(generated, "tls", name), "utf8");

// Só para a comparação da QP04 (ADR 023): a mesma aplicação, sem blockchain. O módulo do SQLite só é
// carregado nesse caso.
const semBlockchain = env.REHAB_SEM_BLOCKCHAIN;
const ledger = semBlockchain
  ? new (await import("./adapters/ledger/sqlite.ts")).SqliteLedger(semBlockchain)
  : new BesuLedger({
      url: env.BESU_RPC_URL ?? "http://127.0.0.1:8545",
      chainId: contratos.chainId,
      contracts: contratos,
      gatewayKey: contas.gateway!.privateKey,
      userKeys: new Map(Object.values(contas).map((conta) => [conta.address, conta.privateKey])),
    });

const issuer = env.OIDC_ISSUER ?? "https://127.0.0.1:8443/realms/rehab";

const app = buildApp(
  {
    ledger,
    storage: new IpfsStorage(env.IPFS_API_URL ?? "http://127.0.0.1:5001"),
    fhir: new HapiValidator(env.FHIR_VALIDATOR_URL ?? "https://127.0.0.1:8081/fhir"),
    auth: new OidcAuth(issuer, "rehab-gateway", env.OIDC_JWKS_URL),
    keys: new OpenBaoKeys(env.OPENBAO_URL ?? "https://127.0.0.1:18200", cofre.token),
    accounts: new FileAccounts(contas),
  },
  {
    logger: true,
    tls: { cert: pem("servidor.crt"), key: pem("servidor.key") },
    webIssuer: issuer,
  },
);
app.addHook("onClose", async () => ledger.close());

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void app.close());

await app.listen({ host: env.HOST ?? "127.0.0.1", port: Number(env.PORT ?? 3000) });
