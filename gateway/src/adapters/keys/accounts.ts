// Contas custodiadas, lidas dos arquivos criados por gerar-rede.js e por synthetic-data/src/contas.js.
import type { Account, Role } from "../../domain.ts";
import type { AccountPort } from "../../ports.ts";

export interface AccountsFile {
  [name: string]: {
    address: string;
    privateKey: string;
    sub?: string;
    papel?: string;
    referencia?: string;
    nome?: string;
  };
}

export class FileAccounts implements AccountPort {
  private readonly subjects = new Map<string, Account>();
  private readonly references = new Map<string, Account>();
  private readonly addresses = new Map<string, Account>();

  constructor(file: AccountsFile) {
    for (const { address, sub, papel, referencia, nome } of Object.values(file)) {
      if (!sub || !papel || !referencia) continue; // contas de serviço não fazem login
      const account = { address, subject: sub, role: papel as Role, reference: referencia, name: nome };
      this.subjects.set(sub, account);
      this.references.set(referencia, account);
      this.addresses.set(address, account);
    }
  }

  bySubject(subject: string) {
    return this.subjects.get(subject);
  }
  byReference(reference: string) {
    return this.references.get(reference);
  }
  byAddress(address: string) {
    return this.addresses.get(address);
  }
  byRole(role: Role) {
    return [...this.subjects.values()].filter((account) => account.role === role);
  }
}
