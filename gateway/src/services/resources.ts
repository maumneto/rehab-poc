import { randomUUID } from "node:crypto";
import { AppError, type Account, type FhirResource, type ResourceRecord, type ResourceType } from "../domain.ts";
import { open, seal } from "../envelope.ts";
import type { AccountPort, FhirPort, KeyPort, LedgerPort, StoragePort } from "../ports.ts";
import type { AuditService } from "./audit.ts";

export class ResourceService {
  constructor(
    private readonly ledger: LedgerPort,
    private readonly storage: StoragePort,
    private readonly fhir: FhirPort,
    private readonly keys: KeyPort,
    private readonly accounts: AccountPort,
    private readonly audit: AuditService,
  ) {}

  /** Envio de dado clínico (requisitos, seção 9.0). */
  async create(sender: Account, type: ResourceType, body: FhirResource): Promise<FhirResource> {
    if (sender.role !== "paciente" && sender.role !== "sistema") {
      throw new AppError(403, "forbidden", "apenas o paciente ou um sistema externo envia dados clínicos");
    }
    if (body.resourceType !== type) {
      throw new AppError(400, "invalid", `esperado um recurso ${type}, recebido ${String(body.resourceType)}`);
    }
    const { valid, outcome } = await this.fhir.validate(body);
    if (!valid) throw new AppError(422, "invalid", "recurso FHIR inválido", outcome);

    const patient = this.ownerOf(sender, type, body);
    const id = type === "Patient" ? patient.reference.split("/")[1]! : randomUUID();
    const resource: FhirResource = {
      ...body,
      id,
      meta: { ...body.meta, versionId: "1", lastUpdated: new Date().toISOString() },
    };

    const { content, commitment } = await seal(Buffer.from(JSON.stringify(resource)), this.keys);
    const cid = await this.storage.put(content);
    await this.ledger.registerResource(patient.address, {
      resource: `${type}/${id}`,
      resourceType: type,
      cid,
      commitment,
    });
    await this.audit.completed({
      requester: sender.address,
      patient: patient.address,
      target: { resource: `${type}/${id}` },
      action: "WRITE",
      decision: "PERMIT",
    });
    return resource;
  }

  /** Acesso a um recurso: passos 3 a 10 do mecanismo de compartilhamento. */
  async read(requester: Account, type: ResourceType, id: string): Promise<FhirResource> {
    const resource = `${type}/${id}`;
    const record = await this.ledger.getResource(resource);
    if (!record) throw new AppError(404, "not-found", `${resource} não existe`);

    const entry = {
      requester: requester.address,
      patient: record.patient,
      target: { resource },
      action: "READ",
    } as const;
    // Passos 4 e 5: quem decide é o contrato.
    if (!(await this.ledger.checkAccess(record.patient, requester.address, type))) {
      await this.audit.access({ ...entry, decision: "DENY" });
      throw new AppError(403, "forbidden", "acesso negado pela política de consentimento do paciente");
    }
    if (record.status === "ERASED") {
      throw new AppError(410, "deleted", `${resource} foi eliminado a pedido do titular`);
    }

    const content = await this.fetch(record); // passos 6 a 8
    await this.audit.access({ ...entry, decision: "PERMIT" }); // passo 9
    return content; // passo 10
  }

  /** Busca pelos recursos de um tipo de um paciente. Cada recurso entregue gera um evento. */
  async search(requester: Account, type: ResourceType, patientId: string, offset: number, count: number) {
    const reference = patientId.startsWith("Patient/") ? patientId : `Patient/${patientId}`;
    const patient = this.accounts.byReference(reference);
    if (!patient) throw new AppError(404, "not-found", `${reference} não existe`);

    const base = { requester: requester.address, patient: patient.address, action: "READ" } as const;
    if (!(await this.ledger.checkAccess(patient.address, requester.address, type))) {
      await this.audit.access({ ...base, target: null, decision: "DENY" });
      throw new AppError(403, "forbidden", "acesso negado pela política de consentimento do paciente");
    }

    const records = (await this.ledger.listResources(patient.address)).filter(
      (record) => record.resourceType === type && record.status === "ACTIVE",
    );
    const page = await Promise.all(
      records.slice(offset, offset + count).map((record) => this.fetch(record)),
    );
    await Promise.all(
      page.map((resource) =>
        this.audit.access({ ...base, target: { resource: `${type}/${resource.id}` }, decision: "PERMIT" }),
      ),
    );
    return { total: records.length, page };
  }

  private async fetch(record: ResourceRecord): Promise<FhirResource> {
    const content = await this.storage.get(record.cid);
    const plaintext = await open(content, record.commitment, this.keys);
    return JSON.parse(plaintext.toString("utf8")) as FhirResource;
  }

  private ownerOf(sender: Account, type: ResourceType, body: FhirResource): Account {
    if (type === "Patient") {
      if (sender.role === "paciente") return sender;
      throw new AppError(403, "forbidden", "apenas o próprio paciente envia o recurso Patient");
    }
    const reference = body.subject?.reference;
    const patient = reference ? this.accounts.byReference(reference) : undefined;
    if (patient?.role !== "paciente") {
      throw new AppError(422, "invalid", "subject.reference deve apontar para um paciente conhecido");
    }
    if (sender.role === "paciente" && patient.address !== sender.address) {
      throw new AppError(403, "forbidden", "o paciente só envia os próprios dados");
    }
    return patient;
  }
}
