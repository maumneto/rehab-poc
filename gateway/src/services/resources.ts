import { randomUUID } from "node:crypto";
import { AppError, type Account, type FhirResource, type ResourceRecord, type ResourceType } from "../domain.ts";
import { open, seal, tampered } from "../envelope.ts";
import type { AccountPort, FhirPort, KeyPort, LedgerPort, StoragePort } from "../ports.ts";
import type { AuditService } from "./audit.ts";

const erased = (resource: string) =>
  new AppError(410, "deleted", `${resource} foi eliminado a pedido do titular`);

const versioned = (body: FhirResource, id: string, version: number): FhirResource => ({
  ...body,
  id,
  meta: { ...body.meta, versionId: String(version), lastUpdated: new Date().toISOString() },
});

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
    this.checkType(type, body);
    await this.validate(body);

    const patient = this.ownerOf(sender, type, body);
    const id = type === "Patient" ? patient.reference.split("/")[1]! : randomUUID();
    const resource = versioned(body, id, 1);
    await this.store(resource, (stored) =>
      this.ledger.registerResource(patient.address, {
        resource: `${type}/${id}`,
        resourceType: type,
        ...stored,
      }),
    );
    await this.audit.completed({
      requester: sender.address,
      patient: patient.address,
      target: { resource: `${type}/${id}` },
      action: "WRITE",
      decision: "PERMIT",
    });
    return resource;
  }

  /** Correção a pedido do titular (RF6): a nova versão substitui a anterior, que é eliminada. */
  async update(requester: Account, type: ResourceType, id: string, body: FhirResource) {
    this.checkType(type, body);
    if (body.id !== id) throw new AppError(400, "invalid", "o id do corpo deve ser igual ao da URL");
    const resource = `${type}/${id}`;
    const { record, entry } = await this.ownRecord(requester, resource, "WRITE");
    if (record.status === "ERASED") throw erased(resource);
    await this.validate(body);
    this.ownerOf(requester, type, body); // o recurso corrigido continua sendo do mesmo paciente

    const corrected = versioned(body, id, record.version + 1);
    await this.store(corrected, (stored) =>
      this.ledger.updateResource(requester.address, { resource, ...stored }),
    );
    await this.audit.completed(entry);
    await this.destroy(record);
    return corrected;
  }

  /**
   * Eliminação a pedido do titular (RF6). O contrato autoriza primeiro; só depois a chave é
   * destruída e o conteúdo, removido (ADR 016). Repetir o pedido refaz a limpeza.
   */
  async erase(requester: Account, type: ResourceType, id: string): Promise<void> {
    const resource = `${type}/${id}`;
    const { record, entry } = await this.ownRecord(requester, resource, "ERASE");
    if (record.status === "ACTIVE") {
      await this.ledger.eraseResource(requester.address, resource);
      await this.audit.completed(entry);
    }
    await this.destroy(record);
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
      throw erased(resource);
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
    const keys = await this.keys.get(record.commitment);
    if (!keys) throw tampered();
    const plaintext = open(await this.storage.get(record.cid), record.commitment, keys);
    return JSON.parse(plaintext.toString("utf8")) as FhirResource;
  }

  /** Cifra, guarda as chaves no cofre, grava o conteúdo no IPFS e registra a versão na cadeia. */
  private async store(
    resource: FhirResource,
    register: (stored: { cid: string; commitment: string }) => Promise<unknown>,
  ) {
    const { content, commitment, keys } = seal(Buffer.from(JSON.stringify(resource)));
    await this.keys.save(commitment, keys);
    const stored = { cid: await this.storage.put(content), commitment };
    try {
      await register(stored);
    } catch (error) {
      // Recusada pelo contrato, a cópia não pode sobrar. Se a rede falhou (503), ela fica: a
      // transação ainda pode ser confirmada.
      if (error instanceof AppError && error.status < 500) await this.destroy(stored);
      throw error;
    }
  }

  /** Torna uma versão irrecuperável. A chave vai primeiro: sem ela, o conteúdo já não serve. */
  private async destroy({ cid, commitment }: { cid: string; commitment: string }) {
    try {
      await this.keys.destroy(commitment);
      await this.storage.remove(cid);
    } catch (error) {
      // Vai para o log do gateway: permite concluir a remoção à mão.
      const cause = new Error(`remoção pendente: cid=${cid} chave=${commitment}`, { cause: error });
      throw Object.assign(
        new AppError(
          503,
          "incomplete",
          "a operação foi confirmada na blockchain, mas a remoção do conteúdo antigo não terminou",
        ),
        { cause },
      );
    }
  }

  /**
   * Registro de um recurso que o solicitante quer alterar. A recusa antecipada evita cifrar e
   * armazenar à toa; quem garante a regra é o contrato, que também recusa quem não é o titular.
   */
  private async ownRecord(requester: Account, resource: string, action: "WRITE" | "ERASE") {
    const record = await this.ledger.getResource(resource);
    if (!record) throw new AppError(404, "not-found", `${resource} não existe`);
    const base = { requester: requester.address, patient: record.patient, target: { resource }, action };
    if (record.patient !== requester.address) {
      await this.audit.access({ ...base, decision: "DENY" });
      throw new AppError(403, "forbidden", "apenas o titular corrige ou elimina o recurso");
    }
    return { record, entry: { ...base, decision: "PERMIT" as const } };
  }

  private checkType(type: ResourceType, body: FhirResource) {
    if (body.resourceType !== type) {
      throw new AppError(400, "invalid", `esperado um recurso ${type}, recebido ${String(body.resourceType)}`);
    }
  }

  private async validate(body: FhirResource) {
    const { valid, outcome } = await this.fhir.validate(body);
    if (!valid) throw new AppError(422, "invalid", "recurso FHIR inválido", outcome);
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
