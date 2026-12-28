// Interfaces entre o núcleo do gateway e as tecnologias da instanciação (RNF5). Trocar Besu, IPFS,
// HAPI, Keycloak ou o cofre de chaves exige apenas outro adaptador.
import type {
  Account,
  AuditEntry,
  AuditRecord,
  FhirResource,
  OperationOutcome,
  Policy,
  Receipt,
  ResourceRecord,
  Role,
} from "./domain.ts";

/** Camada de confiança. As operações de escrita só terminam depois da finalidade do bloco. */
export interface LedgerPort {
  grantConsent(
    patient: string,
    policy: { grantee: string; resourceTypes: string[]; validFrom: number; validUntil: number },
  ): Promise<Receipt & { policyId: string }>;
  revokeConsent(patient: string, policyId: string): Promise<Receipt>;
  /** Decisão de acesso. Nunca deve ser respondida a partir de cache (DA5). */
  checkAccess(patient: string, requester: string, resourceType: string): Promise<boolean>;
  listPolicies(patient: string): Promise<Policy[]>;

  registerResource(
    patient: string,
    record: { resource: string; resourceType: string; cid: string; commitment: string },
  ): Promise<Receipt>;
  /** Correção: aponta para a nova versão. O contrato recusa quem não é o titular. */
  updateResource(
    patient: string,
    record: { resource: string; cid: string; commitment: string },
  ): Promise<Receipt>;
  /** Eliminação: marca o recurso como ERASED, sem volta. O contrato recusa quem não é o titular. */
  eraseResource(patient: string, resource: string): Promise<Receipt>;
  getResource(resource: string): Promise<ResourceRecord | null>;
  listResources(patient: string): Promise<ResourceRecord[]>;

  logAccess(entry: AuditEntry): Promise<Receipt>;
  listEvents(patient: string, offset: number, limit: number): Promise<AuditRecord[]>;

  ping(): Promise<void>;
}

/** Armazenamento fora da cadeia. Só recebe conteúdo já cifrado (DA4). */
export interface StoragePort {
  put(content: Uint8Array): Promise<string>;
  get(cid: string): Promise<Uint8Array>;
  /** Remove o conteúdo de vez. Remover o que já não existe não é erro. */
  remove(cid: string): Promise<void>;
  ping(): Promise<void>;
}

/** Validação de conformidade FHIR (ADR 002). */
export interface FhirPort {
  validate(resource: FhirResource): Promise<{ valid: boolean; outcome: OperationOutcome }>;
  ping(): Promise<void>;
}

/** Autenticação: devolve o identificador do usuário ou falha com 401 (DA6). */
export interface AuthPort {
  authenticate(token: string): Promise<string>;
}

/** Par de chaves de um conteúdo: uma cifra, a outra gera o compromisso. */
export interface ContentKeys {
  encryption: Uint8Array;
  mac: Uint8Array;
}

/** Guarda das chaves de conteúdo. */
export interface KeyPort {
  save(keyId: string, keys: ContentKeys): Promise<void>;
  get(keyId: string): Promise<ContentKeys | null>;
  /** Destrói as chaves, o que torna o conteúdo irrecuperável (RF6). Pode ser repetido. */
  destroy(keyId: string): Promise<void>;
  ping(): Promise<void>;
}

/** Diretório que liga usuários a contas da blockchain (ADR 003). */
export interface AccountPort {
  bySubject(subject: string): Account | undefined;
  byReference(reference: string): Account | undefined;
  byAddress(address: string): Account | undefined;
  byRole(role: Role): Account[];
}
