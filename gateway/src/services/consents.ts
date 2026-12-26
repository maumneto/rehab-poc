import { AppError, type Account } from "../domain.ts";
import type { AccountPort, LedgerPort } from "../ports.ts";
import type { AuditService } from "./audit.ts";

export interface ConsentRequest {
  grantee: string;
  resourceTypes: string[];
  validFrom?: string;
  validUntil?: string;
}

const toSeconds = (iso?: string) => (iso ? Math.floor(Date.parse(iso) / 1000) : 0);
const toIso = (seconds: number) => (seconds === 0 ? null : new Date(seconds * 1000).toISOString());

/** Traduz as decisões do paciente em transações. As regras são do contrato (RF1, RF2, RF5). */
export class ConsentService {
  constructor(
    private readonly ledger: LedgerPort,
    private readonly accounts: AccountPort,
    private readonly audit: AuditService,
  ) {}

  async grant(patient: Account, request: ConsentRequest) {
    if (patient.role !== "paciente") {
      throw new AppError(403, "forbidden", "apenas pacientes concedem acesso");
    }
    const grantee = this.accounts.byReference(request.grantee);
    if (!grantee) {
      throw new AppError(422, "not-found", `destinatário desconhecido: ${request.grantee}`);
    }
    const receipt = await this.ledger.grantConsent(patient.address, {
      grantee: grantee.address,
      resourceTypes: request.resourceTypes,
      validFrom: toSeconds(request.validFrom),
      validUntil: toSeconds(request.validUntil),
    });
    await this.audit.completed({
      requester: patient.address,
      patient: patient.address,
      target: { policyId: receipt.policyId },
      action: "GRANT",
      decision: "PERMIT",
    });
    return {
      ...receipt,
      // ADR 005: permitida, mas o paciente precisa ser avisado.
      ...(request.validUntil
        ? {}
        : { warning: "política sem data de expiração: vale até ser revogada" }),
    };
  }

  /** Quem pode revogar é decidido pelo contrato, que reverte se o solicitante não for o titular. */
  async revoke(requester: Account, policyId: string) {
    const receipt = await this.ledger.revokeConsent(requester.address, policyId);
    await this.audit.completed({
      requester: requester.address,
      patient: requester.address,
      target: { policyId },
      action: "REVOKE",
      decision: "PERMIT",
    });
    return { policyId, ...receipt };
  }

  async list(patient: Account) {
    const policies = await this.ledger.listPolicies(patient.address);
    return policies.map((policy) => ({
      policyId: policy.policyId,
      grantee: this.accounts.byAddress(policy.grantee)?.reference ?? policy.grantee,
      resourceTypes: policy.resourceTypes,
      validFrom: toIso(policy.validFrom),
      validUntil: toIso(policy.validUntil),
      status: policy.status,
      createdAt: toIso(policy.createdAt),
      revokedAt: toIso(policy.revokedAt),
    }));
  }
}
