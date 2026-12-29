import { AppError, type Account, type FhirResource, type Policy } from "../domain.ts";
import type { AccountPort, LedgerPort } from "../ports.ts";

const TERMINOLOGY = "http://terminology.hl7.org/CodeSystem";
const instant = (seconds: number) => new Date(seconds * 1000).toISOString();

/**
 * Políticas do paciente como recursos FHIR `Consent`, só para leitura (ADR 004). São montadas a
 * partir do contrato a cada consulta. Só o próprio paciente as vê, como em GET /consents.
 */
export class ConsentMirror {
  constructor(
    private readonly ledger: LedgerPort,
    private readonly accounts: AccountPort,
  ) {}

  async list(patient: Account): Promise<FhirResource[]> {
    const policies = await this.ledger.listPolicies(patient.address);
    return policies.map((policy) => this.resource(patient, policy));
  }

  async get(patient: Account, id: string): Promise<FhirResource> {
    const consent = (await this.list(patient)).find((resource) => resource.id === id);
    if (!consent) throw new AppError(404, "not-found", `Consent/${id} não existe`);
    return consent;
  }

  private resource(patient: Account, policy: Policy): FhirResource {
    const grantee = this.accounts.byAddress(policy.grantee)?.reference;
    const start = policy.validFrom || policy.createdAt;
    return {
      resourceType: "Consent",
      id: policy.policyId.slice(2), // sem o "0x", cabe nos 64 caracteres do id FHIR
      // Vencida ou não, a política concedida continua "active": o prazo está em provision.period.
      status: policy.status === "ACTIVE" ? "active" : "inactive",
      scope: { coding: [{ system: `${TERMINOLOGY}/consentscope`, code: "patient-privacy" }] },
      category: [{ coding: [{ system: "http://loinc.org", code: "59284-0" }] }],
      patient: { reference: patient.reference },
      dateTime: instant(policy.createdAt),
      policyRule: { coding: [{ system: `${TERMINOLOGY}/v3-ActCode`, code: "OPTIN" }] },
      provision: {
        type: "permit",
        period: {
          start: instant(start),
          ...(policy.validUntil ? { end: instant(policy.validUntil) } : {}),
        },
        actor: [
          {
            role: { coding: [{ system: `${TERMINOLOGY}/v3-ParticipationType`, code: "IRCP" }] },
            reference: grantee ? { reference: grantee } : { display: policy.grantee },
          },
        ],
        action: [{ coding: [{ system: `${TERMINOLOGY}/consentaction`, code: "access" }] }],
        class: policy.resourceTypes.map((code) => ({ system: "http://hl7.org/fhir/resource-types", code })),
      },
    };
  }
}
