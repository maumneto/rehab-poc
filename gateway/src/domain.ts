/** Recursos FHIR R4 tratados pela PoC (requisitos, seção 6.1). */
export const RESOURCE_TYPES = ["Patient", "Observation", "Condition", "Encounter"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export type Role = "paciente" | "medico" | "cuidador" | "sistema";
export type Action = "READ" | "GRANT" | "REVOKE" | "WRITE" | "ERASE";
export type Decision = "PERMIT" | "DENY";

/** Usuário e sua conta na blockchain, custodiada pelo gateway (ADR 003). */
export interface Account {
  subject: string; // "sub" do provedor OIDC
  reference: string; // referência FHIR, ex.: "Practitioner/medico-a"
  address: string;
  role: Role;
  name?: string;
}

export interface FhirResource {
  resourceType: string;
  id?: string;
  meta?: Record<string, unknown>;
  subject?: { reference?: string };
  [key: string]: unknown;
}

export interface OperationOutcome {
  resourceType: "OperationOutcome";
  issue: { severity: string; code: string; diagnostics?: string; [key: string]: unknown }[];
}

export interface Receipt {
  txHash: string;
  blockNumber: number;
}

export interface Policy {
  policyId: string;
  grantee: string; // endereço
  resourceTypes: string[];
  validFrom: number;
  validUntil: number; // 0 = sem expiração
  status: "ACTIVE" | "REVOKED";
  createdAt: number;
  revokedAt: number;
}

export interface ResourceRecord {
  patient: string; // endereço
  resourceType: string;
  cid: string;
  commitment: string;
  version: number;
  status: "ACTIVE" | "ERASED";
}

/** Objeto de um evento: um recurso ("Observation/<id>"), uma política ou nenhum (busca negada). */
export type AuditTarget = { resource: string } | { policyId: string } | null;

export interface AuditEntry {
  requester: string;
  patient: string;
  target: AuditTarget;
  action: Action;
  decision: Decision;
}

export interface AuditRecord extends Omit<AuditEntry, "target"> {
  targetHash: string;
  /** Tipo do recurso acessado; null para políticas e buscas negadas. */
  resourceType: string | null;
  timestamp: number;
}

/** Erro com significado para o cliente da API. Qualquer outro erro vira 500. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly outcome?: OperationOutcome,
  ) {
    super(message);
  }
}

export const unavailable = (what: string, cause?: unknown) =>
  Object.assign(new AppError(503, "transient", `${what} indisponível`), { cause });
