import { AppError, type Account, type AuditEntry } from "../domain.ts";
import type { AccountPort, LedgerPort } from "../ports.ts";

export class AuditService {
  constructor(
    private readonly ledger: LedgerPort,
    private readonly accounts: AccountPort,
  ) {}

  /** Registra uma leitura. Se falhar, o erro se propaga e nada é entregue (ADR 009). */
  async access(entry: AuditEntry): Promise<void> {
    await this.ledger.logAccess(entry);
  }

  /** Registra uma escrita já confirmada na cadeia. A falha precisa dizer que a operação valeu. */
  async completed(entry: AuditEntry): Promise<void> {
    try {
      await this.ledger.logAccess(entry);
    } catch (cause) {
      throw Object.assign(
        new AppError(
          503,
          "incomplete",
          "a operação foi confirmada na blockchain, mas o evento de auditoria não foi registrado",
        ),
        { cause },
      );
    }
  }

  /** Eventos do próprio paciente (RF3). */
  async list(patient: Account, offset: number, limit: number) {
    const events = await this.ledger.listEvents(patient.address, offset, limit);
    return events.map(({ requester, targetHash, resourceType, action, decision, timestamp }) => ({
      requester: this.accounts.byAddress(requester)?.reference ?? requester,
      target: targetHash,
      resourceType,
      action,
      decision,
      timestamp: new Date(timestamp * 1000).toISOString(),
    }));
  }
}
