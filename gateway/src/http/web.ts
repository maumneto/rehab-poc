// Página web do paciente e do médico: arquivos estáticos em gateway/web, sem etapa de compilação.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";

const DIRECTORY = path.join(import.meta.dirname, "../../web");
const FILES = {
  "/app/": ["index.html", "text/html; charset=utf-8"],
  "/app/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/app/estilo.css": ["estilo.css", "text/css; charset=utf-8"],
} as const;

export function registerWeb(app: FastifyInstance, issuer: string) {
  const headers = {
    "content-security-policy": [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      `connect-src 'self' ${new URL(issuer).origin}`,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-cache",
  };
  const config = { public: true };

  for (const [url, [file, type]] of Object.entries(FILES)) {
    const content = readFileSync(path.join(DIRECTORY, file));
    app.get(url, { config }, async (_request, reply) => reply.headers(headers).type(type).send(content));
  }
  app.get("/app/config.json", { config }, async () => ({ issuer, clientId: "rehab-web" }));
  for (const url of ["/", "/app"]) {
    app.get(url, { config }, async (_request, reply) => reply.redirect("/app/"));
  }
}
