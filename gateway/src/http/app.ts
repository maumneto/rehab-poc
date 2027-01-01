import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { Histogram, Registry, collectDefaultMetrics } from "prom-client";
import {
  AppError,
  RESOURCE_TYPES,
  type Account,
  type FhirResource,
  type OperationOutcome,
  type ResourceType,
} from "../domain.ts";
import type { AccountPort, AuthPort, FhirPort, KeyPort, LedgerPort, StoragePort } from "../ports.ts";
import { AuditService } from "../services/audit.ts";
import { DIRECTORY_TYPES, DirectoryService } from "../services/directory.ts";
import { ConsentMirror } from "../services/consent-mirror.ts";
import { ConsentService, type ConsentRequest } from "../services/consents.ts";
import { ResourceService } from "../services/resources.ts";
import { registerWeb } from "./web.ts";

declare module "fastify" {
  interface FastifyRequest {
    account: Account;
  }
  interface FastifyContextConfig {
    public?: boolean;
  }
}

export interface Ports {
  ledger: LedgerPort;
  storage: StoragePort;
  fhir: FhirPort;
  auth: AuthPort;
  keys: KeyPort;
  accounts: AccountPort;
}

const FHIR_JSON = "application/fhir+json; charset=utf-8";
const HASH = { type: "string", pattern: "^0x[0-9a-f]{64}$" };

const consentBody = {
  type: "object",
  additionalProperties: false,
  required: ["grantee", "resourceTypes"],
  properties: {
    grantee: { type: "string" },
    resourceTypes: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      items: { type: "string", enum: RESOURCE_TYPES },
    },
    validFrom: { type: "string", format: "date-time" },
    validUntil: { type: "string", format: "date-time" },
  },
};

const outcomeOf = (error: AppError): OperationOutcome =>
  error.outcome ?? {
    resourceType: "OperationOutcome",
    issue: [{ severity: "error", code: error.code, diagnostics: error.message }],
  };

export interface AppOptions {
  logger?: boolean;
  /** Certificado e chave em PEM. Sem eles, a API sobe em HTTP (só nos testes). */
  tls?: { cert: string; key: string };
  /** Provedor de identidade da página web. Sem ele, a página não é servida. */
  webIssuer?: string;
}

export function buildApp(ports: Ports, options: AppOptions = {}) {
  const audit = new AuditService(ports.ledger, ports.accounts);
  const consents = new ConsentService(ports.ledger, ports.accounts, audit);
  const { ledger, storage, fhir, keys, accounts } = ports;
  const resources = new ResourceService(ledger, storage, fhir, keys, accounts, audit);

  const app = Fastify({
    logger: options.logger ?? false,
    https: options.tls ? { ...options.tls, minVersion: "TLSv1.3" } : null,
    // Um campo com nome errado (ex.: "validuntil") deve ser recusado, e não ignorado.
    ajv: { customOptions: { removeAdditional: false } },
  });

  const metrics = new Registry();
  collectDefaultMetrics({ register: metrics });
  const duration = new Histogram({
    name: "rehab_http_request_duration_seconds",
    help: "Duração das requisições ao gateway",
    labelNames: ["method", "route", "status"],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 3, 5, 10],
    registers: [metrics],
  });
  app.addHook("onResponse", async (request, reply) => {
    duration.observe(
      {
        method: request.method,
        route: request.routeOptions.url ?? "desconhecida",
        status: reply.statusCode,
      },
      reply.elapsedTime / 1000,
    );
  });

  app.addContentTypeParser("application/fhir+json", { parseAs: "string" }, app.getDefaultJsonParser("error", "error"));

  // Toda rota exige identidade verificável, salvo as marcadas como públicas (DA6).
  app.addHook("onRequest", async (request, reply) => {
    if (request.is404 || request.routeOptions.config.public) return;
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!token) {
      reply.header("www-authenticate", "Bearer");
      throw new AppError(401, "login", "autenticação obrigatória");
    }
    const account = ports.accounts.bySubject(await ports.auth.authenticate(token));
    if (!account) throw new AppError(403, "forbidden", "usuário sem conta na rede");
    request.account = account;
  });

  const isFhir = (request: FastifyRequest) => request.url.startsWith("/fhir/");

  function sendError(request: FastifyRequest, reply: FastifyReply, error: AppError) {
    reply.status(error.status);
    if (isFhir(request)) return reply.type(FHIR_JSON).send(outcomeOf(error));
    return reply.send({ error: error.code, message: error.message });
  }

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof AppError) {
      if (error.status >= 500) request.log.error({ err: error, cause: error.cause }, error.message);
      return sendError(request, reply, error);
    }
    if (error.statusCode && error.statusCode < 500) {
      return sendError(request, reply, new AppError(error.statusCode, "invalid", error.message));
    }
    request.log.error(error);
    return sendError(request, reply, new AppError(500, "exception", "erro interno"));
  });
  app.setNotFoundHandler((request, reply) =>
    sendError(request, reply, new AppError(404, "not-found", "rota inexistente")),
  );

  app.get("/health", { config: { public: true } }, async (_request, reply) => {
    const checks = { ledger, storage, fhir, keys };
    const status: Record<string, string> = {};
    await Promise.all(
      Object.entries(checks).map(async ([name, port]) => {
        status[name] = await port.ping().then(
          () => "ok",
          (error: Error) => error.message,
        );
      }),
    );
    const healthy = Object.values(status).every((value) => value === "ok");
    return reply.status(healthy ? 200 : 503).send({ status: healthy ? "ok" : "degradado", ...status });
  });

  app.get("/metrics", { config: { public: true } }, async (_request, reply) =>
    reply.type(metrics.contentType).send(await metrics.metrics()),
  );

  app.post<{ Body: ConsentRequest }>(
    "/consents",
    { schema: { body: consentBody } },
    async (request, reply) =>
      reply.status(201).send(await consents.grant(request.account, request.body)),
  );

  app.get("/consents", async (request) => consents.list(request.account));

  app.delete<{ Params: { policyId: string } }>(
    "/consents/:policyId",
    { schema: { params: { type: "object", properties: { policyId: HASH } } } },
    async (request) => consents.revoke(request.account, request.params.policyId),
  );

  app.get<{ Querystring: { offset: number; limit: number } }>(
    "/audit",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            offset: { type: "integer", minimum: 0, default: 0 },
            limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
          },
        },
      },
    },
    async (request) => audit.list(request.account, request.query.offset, request.query.limit),
  );

  // Quem está conectado, para a página web.
  app.get("/me", async ({ account }) => ({
    reference: account.reference,
    role: account.role,
    name: account.name ?? account.reference,
  }));

  const directory = new DirectoryService(accounts);
  for (const type of DIRECTORY_TYPES) {
    app.get(`/fhir/${type}`, async (_request, reply) => {
      const entry = directory.list(type).map((resource) => ({ resource, search: { mode: "match" } }));
      return reply
        .type(FHIR_JSON)
        .send({ resourceType: "Bundle", type: "searchset", total: entry.length, entry });
    });
    app.get<{ Params: { id: string } }>(`/fhir/${type}/:id`, async (request, reply) =>
      reply.type(FHIR_JSON).send(directory.get(type, request.params.id)),
    );
  }

  // Espelho das políticas em FHIR. Criar e revogar, só por /consents (ADR 004).
  const mirror = new ConsentMirror(ledger, accounts);
  app.get<{ Querystring: { patient?: string } }>("/fhir/Consent", async (request, reply) => {
    const { patient } = request.query;
    const own = request.account.reference;
    if (patient && patient !== own && `Patient/${patient}` !== own) {
      throw new AppError(403, "forbidden", "só o próprio paciente consulta as suas políticas");
    }
    const entry = (await mirror.list(request.account)).map((resource) => ({ resource, search: { mode: "match" } }));
    return reply
      .type(FHIR_JSON)
      .send({ resourceType: "Bundle", type: "searchset", total: entry.length, entry });
  });
  app.get<{ Params: { id: string } }>("/fhir/Consent/:id", async (request, reply) =>
    reply.type(FHIR_JSON).send(await mirror.get(request.account, request.params.id)),
  );

  if (options.webIssuer) registerWeb(app, options.webIssuer);

  const supported = (type: string): ResourceType => {
    if (!(RESOURCE_TYPES as readonly string[]).includes(type)) {
      throw new AppError(404, "not-supported", `tipo de recurso não suportado: ${type}`);
    }
    return type as ResourceType;
  };

  app.post<{ Params: { type: string }; Body: FhirResource }>(
    "/fhir/:type",
    { schema: { body: { type: "object" } } },
    async (request, reply) => {
      const type = supported(request.params.type);
      const resource = await resources.create(request.account, type, request.body);
      return reply
        .status(201)
        .type(FHIR_JSON)
        .header("location", `/fhir/${type}/${resource.id}/_history/1`)
        .send(resource);
    },
  );

  app.put<{ Params: { type: string; id: string }; Body: FhirResource }>(
    "/fhir/:type/:id",
    { schema: { body: { type: "object" } } },
    async (request, reply) => {
      const { type, id } = request.params;
      const resource = await resources.update(request.account, supported(type), id, request.body);
      return reply.type(FHIR_JSON).send(resource);
    },
  );

  app.delete<{ Params: { type: string; id: string } }>("/fhir/:type/:id", async (request, reply) => {
    const { type, id } = request.params;
    await resources.erase(request.account, supported(type), id);
    return reply.status(204).send();
  });

  app.get<{ Params: { type: string; id: string } }>("/fhir/:type/:id", async (request, reply) => {
    const { type, id } = request.params;
    return reply.type(FHIR_JSON).send(await resources.read(request.account, supported(type), id));
  });

  app.get<{ Params: { type: string }; Querystring: { patient: string; _count: number; _offset: number } }>(
    "/fhir/:type",
    {
      schema: {
        querystring: {
          type: "object",
          required: ["patient"],
          properties: {
            patient: { type: "string", minLength: 1 },
            _count: { type: "integer", minimum: 1, maximum: 100, default: 20 },
            _offset: { type: "integer", minimum: 0, default: 0 },
          },
        },
      },
    },
    async (request, reply) => {
      const type = supported(request.params.type);
      const { patient, _count, _offset } = request.query;
      const { total, page } = await resources.search(request.account, type, patient, _offset, _count);
      const link = (offset: number) =>
        `/fhir/${type}?${new URLSearchParams({ patient, _count: String(_count), _offset: String(offset) })}`;
      return reply.type(FHIR_JSON).send({
        resourceType: "Bundle",
        type: "searchset",
        total,
        link: [
          { relation: "self", url: link(_offset) },
          ...(_offset + _count < total ? [{ relation: "next", url: link(_offset + _count) }] : []),
        ],
        entry: page.map((resource) => ({ resource, search: { mode: "match" } })),
      });
    },
  );

  return app;
}
