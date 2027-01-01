// Camada de controle SEM blockchain, só para a comparação da QP04 (ADR 023). Guarda políticas,
// registros e auditoria em um banco local. Quem decide o acesso é o próprio gateway, o que contraria
// a DA5: não usar fora do experimento.
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { AppError, type AuditEntry, type AuditRecord, type Policy, type ResourceRecord } from "../../domain.ts";
import type { LedgerPort } from "../../ports.ts";

const TABLES = `
  CREATE TABLE IF NOT EXISTS policies (
    id TEXT PRIMARY KEY, patient TEXT NOT NULL, grantee TEXT NOT NULL, types TEXT NOT NULL,
    valid_from INTEGER NOT NULL, valid_until INTEGER NOT NULL, status TEXT NOT NULL,
    created_at INTEGER NOT NULL, revoked_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS policies_pair ON policies (patient, grantee);
  CREATE TABLE IF NOT EXISTS resources (
    id TEXT PRIMARY KEY, patient TEXT NOT NULL, type TEXT NOT NULL, cid TEXT NOT NULL,
    commitment TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS resources_patient ON resources (patient);
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, requester TEXT NOT NULL, patient TEXT NOT NULL, target TEXT NOT NULL,
    action TEXT NOT NULL, decision TEXT NOT NULL, at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS events_patient ON events (patient);
`;

const now = () => Math.floor(Date.now() / 1000);

type Row = Record<string, string | number>;

export class SqliteLedger implements LedgerPort {
  private readonly db: DatabaseSync;
  private sequence = 0;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    // FULL: cada gravação só termina depois de chegar ao disco, como a auditoria exige.
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; ${TABLES}`);
  }

  private receipt() {
    return { txHash: `local-${++this.sequence}`, blockNumber: 0 };
  }

  async grantConsent(patient: string, policy: Parameters<LedgerPort["grantConsent"]>[1]) {
    const policyId = `0x${randomBytes(32).toString("hex")}`;
    this.db
      .prepare("INSERT INTO policies VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, 0)")
      .run(policyId, patient, policy.grantee, JSON.stringify(policy.resourceTypes), policy.validFrom, policy.validUntil, now());
    return { ...this.receipt(), policyId };
  }

  async revokeConsent(patient: string, policyId: string) {
    const row = this.db.prepare("SELECT patient, status FROM policies WHERE id = ?").get(policyId) as Row | undefined;
    if (!row) throw new AppError(404, "not-found", "política inexistente");
    if (row.patient !== patient) throw new AppError(403, "forbidden", "apenas o titular revoga a política");
    if (row.status === "REVOKED") throw new AppError(409, "conflict", "a política já foi revogada");
    this.db.prepare("UPDATE policies SET status = 'REVOKED', revoked_at = ? WHERE id = ?").run(now(), policyId);
    return this.receipt();
  }

  async checkAccess(patient: string, requester: string, resourceType: string) {
    if (patient === requester) return true;
    const at = now();
    const rows = this.db
      .prepare(
        `SELECT types FROM policies WHERE patient = ? AND grantee = ? AND status = 'ACTIVE'
         AND valid_from <= ? AND (valid_until = 0 OR valid_until >= ?)`,
      )
      .all(patient, requester, at, at) as Row[];
    return rows.some((row) => (JSON.parse(String(row.types)) as string[]).includes(resourceType));
  }

  async listPolicies(patient: string): Promise<Policy[]> {
    const rows = this.db.prepare("SELECT * FROM policies WHERE patient = ? ORDER BY rowid").all(patient) as Row[];
    return rows.map((row) => ({
      policyId: String(row.id),
      grantee: String(row.grantee),
      resourceTypes: JSON.parse(String(row.types)) as string[],
      validFrom: Number(row.valid_from),
      validUntil: Number(row.valid_until),
      status: row.status as Policy["status"],
      createdAt: Number(row.created_at),
      revokedAt: Number(row.revoked_at),
    }));
  }

  async registerResource(patient: string, record: Parameters<LedgerPort["registerResource"]>[1]) {
    const { changes } = this.db
      .prepare("INSERT OR IGNORE INTO resources VALUES (?, ?, ?, ?, ?, 1, 'ACTIVE')")
      .run(record.resource, patient, record.resourceType, record.cid, record.commitment);
    if (changes === 0) throw new AppError(409, "duplicate", "o recurso já existe");
    return this.receipt();
  }

  async updateResource(patient: string, record: Parameters<LedgerPort["updateResource"]>[1]) {
    this.owned(patient, record.resource);
    this.db
      .prepare("UPDATE resources SET cid = ?, commitment = ?, version = version + 1 WHERE id = ?")
      .run(record.cid, record.commitment, record.resource);
    return this.receipt();
  }

  async eraseResource(patient: string, resource: string) {
    this.owned(patient, resource);
    this.db.prepare("UPDATE resources SET status = 'ERASED' WHERE id = ?").run(resource);
    return this.receipt();
  }

  async getResource(resource: string) {
    const row = this.db.prepare("SELECT * FROM resources WHERE id = ?").get(resource) as Row | undefined;
    return row ? toRecord(row) : null;
  }

  async listResources(patient: string) {
    const rows = this.db.prepare("SELECT * FROM resources WHERE patient = ? ORDER BY rowid").all(patient) as Row[];
    return rows.map(toRecord);
  }

  async logAccess({ requester, patient, target, action, decision }: AuditEntry) {
    this.db
      .prepare("INSERT INTO events (requester, patient, target, action, decision, at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(requester, patient, JSON.stringify(target), action, decision, now());
    return this.receipt();
  }

  async listEvents(patient: string, offset: number, limit: number): Promise<AuditRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM events WHERE patient = ? ORDER BY id LIMIT ? OFFSET ?")
      .all(patient, limit, offset) as Row[];
    return rows.map((row) => ({
      requester: String(row.requester),
      patient: String(row.patient),
      targetHash: String(row.target),
      resourceType: null,
      action: row.action as AuditRecord["action"],
      decision: row.decision as AuditRecord["decision"],
      timestamp: Number(row.at),
    }));
  }

  async ping() {
    this.db.prepare("SELECT 1").get();
  }

  close() {
    this.db.close();
  }

  private owned(patient: string, resource: string) {
    const row = this.db.prepare("SELECT patient, status FROM resources WHERE id = ?").get(resource) as Row | undefined;
    if (!row) throw new AppError(404, "not-found", "o recurso não existe");
    if (row.patient !== patient) throw new AppError(403, "forbidden", "apenas o titular corrige ou elimina o recurso");
    if (row.status === "ERASED") throw new AppError(410, "deleted", "o recurso foi eliminado a pedido do titular");
  }
}

const toRecord = (row: Row): ResourceRecord => ({
  patient: String(row.patient),
  resourceType: String(row.type),
  cid: String(row.cid),
  commitment: String(row.commitment),
  version: Number(row.version),
  status: row.status as ResourceRecord["status"],
});
