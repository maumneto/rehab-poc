import { AppError, type Account, type FhirResource, type Role } from "../domain.ts";
import type { AccountPort } from "../ports.ts";

export const DIRECTORY_TYPES = ["Practitioner", "RelatedPerson"] as const;
export type DirectoryType = (typeof DIRECTORY_TYPES)[number];

const ROLES: Record<DirectoryType, Role> = { Practitioner: "medico", RelatedPerson: "cuidador" };

/** Quem pode receber acesso. Só leitura e sem dado clínico, por isso não depende de consentimento. */
export class DirectoryService {
  constructor(private readonly accounts: AccountPort) {}

  list(type: DirectoryType): FhirResource[] {
    return this.accounts.byRole(ROLES[type]).map((account) => this.resource(type, account));
  }

  get(type: DirectoryType, id: string): FhirResource {
    const account = this.accounts.byReference(`${type}/${id}`);
    if (!account) throw new AppError(404, "not-found", `${type}/${id} não existe`);
    return this.resource(type, account);
  }

  private resource(type: DirectoryType, account: Account): FhirResource {
    return {
      resourceType: type,
      id: account.reference.split("/")[1],
      active: true,
      name: [{ text: account.name ?? account.reference }],
      // Obrigatório no FHIR, mas dizer de quem a pessoa cuida exporia um dado do paciente.
      ...(type === "RelatedPerson" ? { patient: { display: "Não informado neste diretório" } } : {}),
    };
  }
}
