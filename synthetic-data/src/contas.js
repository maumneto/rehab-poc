// Cria uma conta na blockchain e um usuário no Keycloak para cada paciente sintético e para os três
// sistemas do experimento de interoperabilidade (QP03). Pode ser repetido: quem já tem conta a
// mantém. O gateway lê as contas ao iniciar.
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
  const usuarios = [
    ...lerSelecoes().map(({ paciente }) => ({
      usuario: paciente.id,
      papel: "paciente",
      referencia: `Patient/${paciente.id}`,
      ...nomeDe(paciente),
    })),
    ...["a", "b", "c"].map((letra) => ({
      usuario: `qp03-sistema-${letra}`,
      papel: "sistema",
      referencia: `Device/qp03-sistema-${letra}`,
      given: "Sistema",
      family: letra.toUpperCase(),
    })),
  ].map(({ usuario, papel, referencia, given, family }) => {
    if (!contas[usuario]) {
      const { address, privateKey } = Wallet.createRandom();
      contas[usuario] = {
        address,
        privateKey,
        sub: randomUUID(),
        papel,
        referencia,
        nome: `${given} ${family}`,
        senha: randomBytes(18).toString("base64url"),
      };
    }
    const { sub, senha } = contas[usuario];
    return {
      id: sub,
      username: usuario,
      firstName: given,
      lastName: family,
      email: `${usuario}@example.org`,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: "password", value: senha, temporary: false }],
      realmRoles: [papel],
    };
  });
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
  console.log(`Contas de pacientes e sistemas: ${added} criadas, ${skipped} já existiam.`);
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}${erro.cause ? ` (${erro.cause.message})` : ""}`);
  process.exit(1);
});
