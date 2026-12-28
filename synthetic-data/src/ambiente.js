import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { GERADOS, PASTA } from "./parametros.js";

export const KEYCLOAK = process.env.KEYCLOAK_URL ?? "https://127.0.0.1:8443";
export const GATEWAY = process.env.GATEWAY_URL ?? "https://127.0.0.1:3000";
export const ARQUIVO_PACIENTES = path.join(GERADOS, "pacientes.json");

export function lerSelecoes() {
  const arquivo = path.join(PASTA, "pacientes.ndjson");
  if (!existsSync(arquivo)) throw new Error("não há dados sintéticos; rode antes: npm run dados:gerar");
  return readFileSync(arquivo, "utf8").trimEnd().split("\n").map((linha) => JSON.parse(linha));
}

export async function pedirToken(realm, clientId, usuario, senha) {
  const resposta = await fetch(`${KEYCLOAK}/realms/${realm}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "password", client_id: clientId, username: usuario, password: senha }),
  });
  const corpo = await resposta.json();
  if (!resposta.ok) throw new Error(`login de ${usuario}: ${corpo.error_description ?? resposta.status}`);
  return corpo;
}

/** Executa `tarefa` sobre os itens com no máximo `simultaneas` ao mesmo tempo. */
export async function emParalelo(itens, simultaneas, tarefa) {
  const fila = [...itens];
  const trabalhar = async () => {
    for (let item = fila.shift(); item !== undefined; item = fila.shift()) await tarefa(item);
  };
  await Promise.all(Array.from({ length: Math.min(simultaneas, fila.length) }, trabalhar));
}
