// Cria, para cada paciente sintético, uma conta na blockchain e um usuário no Keycloak. Pode ser
// repetido: quem já tem conta a mantém. O gateway lê as contas ao iniciar.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Wallet } from "ethers";
import { ARQUIVO_PACIENTES, KEYCLOAK, lerSelecoes, pedirToken } from "./ambiente.js";
import { GERADOS } from "./parametros.js";

function senhaDoAdministrador() {
  const env = readFileSync(path.join(GERADOS, "../.env"), "utf8");
  return process.env.KEYCLOAK_ADMIN_PASSWORD ?? /^KEYCLOAK_ADMIN_PASSWORD=(.*)$/m.exec(env)?.[1];
}

function nomeDe({ name }) {
  const oficial = name.find((n) => n.use === "official") ?? name[0];
  return { given: oficial.given.join(" "), family: oficial.family };
}

async function main() {
  const contas = existsSync(ARQUIVO_PACIENTES) ? JSON.parse(readFileSync(ARQUIVO_PACIENTES, "utf8")) : {};
  const usuarios = [];
  for (const { paciente } of lerSelecoes()) {
    const { given, family } = nomeDe(paciente);
    if (!contas[paciente.id]) {
      const { address, privateKey } = Wallet.createRandom();
      contas[paciente.id] = {
        address,
        privateKey,
        sub: randomUUID(),
        papel: "paciente",
        referencia: `Patient/${paciente.id}`,
        nome: `${given} ${family}`,
        senha: randomBytes(18).toString("base64url"),
      };
    }
    const { sub, senha } = contas[paciente.id];
    usuarios.push({
      id: sub,
      username: paciente.id,
      firstName: given,
      lastName: family,
      email: `${paciente.id}@example.org`,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: "password", value: senha, temporary: false }],
      realmRoles: ["paciente"],
    });
  }
  // Grava antes de importar: se a importação falhar, repetir o comando reaproveita as mesmas contas.
  writeFileSync(ARQUIVO_PACIENTES, `${JSON.stringify(contas, null, 2)}\n`);

  const { access_token } = await pedirToken("master", "admin-cli", "admin", senhaDoAdministrador());
  const resposta = await fetch(`${KEYCLOAK}/admin/realms/rehab/partialImport`, {
    method: "POST",
    headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ ifResourceExists: "SKIP", users: usuarios }),
  });
  if (!resposta.ok) throw new Error(`importação no Keycloak: HTTP ${resposta.status} ${await resposta.text()}`);
  const { added, skipped } = await resposta.json();
  console.log(`Contas de pacientes: ${added} criadas, ${skipped} já existiam.`);
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}${erro.cause ? ` (${erro.cause.message})` : ""}`);
  process.exit(1);
});
