// Implementações em memória das portas. Mostram também que o núcleo não depende da plataforma (RNF5).
import { randomBytes } from "node:crypto";
import {
  AppError,
  unavailable,
  type Account,
  type AuditEntry,
  type FhirResource,
  type OperationOutcome,
  type Policy,
  type ResourceRecord,
  type Role,
} from "../src/domain.ts";
import { buildApp } from "../src/http/app.ts";
import type { ContentKeys } from "../src/ports.ts";

const account = (name: string, role: Role, reference: string): Account => ({
  subject: `sub-${name}`,
  address: `0x${name}`,
  role,
  reference,
});

export const users = {
  paciente: account("paciente", "paciente", "Patient/paciente"),
  outroPaciente: account("outroPaciente", "paciente", "Patient/outro"),
  medicoA: account("medicoA", "medico", "Practitioner/medico-a"),
  medicoB: account("medicoB", "medico", "Practitioner/medico-b"),
  sistema: account("sistema", "sistema", "Device/sistema"),
};
export type UserName = keyof typeof users;

export const observation = (): FhirResource => ({
  resourceType: "Observation",
  status: "final",
  code: { text: "Frequência cardíaca" },
  subject: { reference: "Patient/paciente" },
});

export function setup() {
  const state = {
    policies: new Map<string, Policy & { patient: string }>(),
    resources: new Map<string, ResourceRecord>(),
    events: [] as AuditEntry[],
    contents: new Map<string, Uint8Array>(),
    keys: new Map<string, ContentKeys>(),
    /** Ordem das chamadas às portas. */
    calls: [] as string[],
    auditDown: false,
    storageDown: false,
  };
  const receipt = { txHash: "0xtx", blockNumber: 1 };
  const accounts = Object.values(users);
  const outcome = (severity: string): OperationOutcome => ({
    resourceType: "OperationOutcome",
    issue: [{ severity, code: "processing", diagnostics: "teste" }],
  });

  /** Como no contrato: só o titular altera. */
  const owned = (patient: string, resource: string) => {
    const record = state.resources.get(resource)!;
    if (record.patient !== patient) throw new AppError(403, "forbidden", "não é o titular");
    return record;
  };

  const app = buildApp({
    accounts: {
      bySubject: (subject) => accounts.find((a) => a.subject === subject),
      byReference: (reference) => accounts.find((a) => a.reference === reference),
      byAddress: (address) => accounts.find((a) => a.address === address),
      byRole: (role) => accounts.filter((a) => a.role === role),
    },
    auth: {
      async authenticate(token) {
        if (token === "invalido") throw new AppError(401, "login", "token inválido");
        return token;
      },
    },
    fhir: {
      async validate(resource) {
        state.calls.push("validate");
        const valid = resource.status !== undefined;
        return { valid, outcome: outcome(valid ? "information" : "error") };
      },
      async ping() {},
    },
    storage: {
      async put(content) {
        const cid = `cid-${state.contents.size + 1}`;
        state.contents.set(cid, content);
        return cid;
      },
      async get(cid) {
        state.calls.push("storage.get");
        return state.contents.get(cid)!;
      },
      async remove(cid) {
        state.calls.push("storage.remove");
        if (state.storageDown) throw unavailable("IPFS");
        state.contents.delete(cid);
      },
      async ping() {},
    },
    keys: {
      async save(keyId, keys) {
        state.keys.set(keyId, keys);
      },
      get: async (keyId) => state.keys.get(keyId) ?? null,
      async destroy(keyId) {
        state.calls.push("keys.destroy");
        state.keys.delete(keyId);
      },
      async ping() {},
    },
    ledger: {
      async grantConsent(patient, policy) {
        const policyId = `0x${randomBytes(32).toString("hex")}`;
        state.policies.set(policyId, {
          ...policy,
          policyId,
          patient,
          status: "ACTIVE",
          createdAt: 1,
          revokedAt: 0,
        });
        return { ...receipt, policyId };
      },
      async revokeConsent(patient, policyId) {
        const policy = state.policies.get(policyId);
        if (!policy) throw new AppError(404, "not-found", "política inexistente");
        if (policy.patient !== patient) throw new AppError(403, "forbidden", "não é o titular");
        policy.status = "REVOKED";
        return receipt;
      },
      async checkAccess(patient, requester, type) {
        state.calls.push("checkAccess");
        return (
          patient === requester ||
          [...state.policies.values()].some(
            (p) =>
              p.patient === patient &&
              p.grantee === requester &&
              p.status === "ACTIVE" &&
              p.resourceTypes.includes(type),
          )
        );
      },
      listPolicies: async (patient) => [...state.policies.values()].filter((p) => p.patient === patient),
      async registerResource(patient, { resource, ...record }) {
        if (state.resources.has(resource)) throw new AppError(409, "duplicate", "já existe");
        state.resources.set(resource, { ...record, patient, version: 1, status: "ACTIVE" });
        return receipt;
      },
      async updateResource(patient, { resource, cid, commitment }) {
        state.calls.push("ledger.update");
        const record = owned(patient, resource);
        state.resources.set(resource, { ...record, cid, commitment, version: record.version + 1 });
        return receipt;
      },
      async eraseResource(patient, resource) {
        state.calls.push("ledger.erase");
        state.resources.set(resource, { ...owned(patient, resource), status: "ERASED" });
        return receipt;
      },
      getResource: async (resource) => state.resources.get(resource) ?? null,
      listResources: async (patient) => [...state.resources.values()].filter((r) => r.patient === patient),
      async logAccess(entry) {
        state.calls.push(`log ${entry.action} ${entry.decision}`);
        if (state.auditDown) throw unavailable("rede Besu");
        state.events.push(entry);
        return receipt;
      },
      listEvents: async (patient, offset, limit) =>
        state.events
          .filter((e) => e.patient === patient)
          .slice(offset, offset + limit)
          .map(({ target, ...e }) => ({ ...e, targetHash: JSON.stringify(target), resourceType: null, timestamp: 1 })),
      async ping() {},
    },
  }, { webIssuer: "https://idp.example/realms/rehab" });

  async function call(user: UserName | null, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) {
    const response = await app.inject({
      method,
      url,
      headers: {
        ...(user ? { authorization: `Bearer ${users[user].subject}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      payload: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.statusCode, headers: response.headers, body: response.body ? response.json() : null };
  }

  /** Envia uma Observation do paciente e devolve seu caminho. */
  async function sendObservation() {
    const { body } = await call("paciente", "POST", "/fhir/Observation", observation());
    state.calls.length = 0;
    return `/fhir/Observation/${body.id}`;
  }
  const grant = (grantee: UserName, resourceTypes = ["Observation"], extra = {}) =>
    call("paciente", "POST", "/consents", {
      grantee: users[grantee].reference,
      resourceTypes,
      ...extra,
    });

  return { app, state, call, sendObservation, grant };
}
