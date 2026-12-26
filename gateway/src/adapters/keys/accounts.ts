// Contas custodiadas, lidas do arquivo criado por infra/scripts/gerar-rede.js.
import type { Account, Role } from "../../domain.ts";
import type { AccountPort } from "../../ports.ts";

export interface AccountsFile {
  [name: string]: {
    address: string;
    privateKey: string;
    sub?: string;
    papel?: string;
    referencia?: string;
  };
}

export class FileAccounts implements AccountPort {
  private readonly accounts: Account[];

  constructor(file: AccountsFile) {
    this.accounts = Object.values(file).flatMap(({ address, sub, papel, referencia }) =>
      sub && papel && referencia
        ? [{ address, subject: sub, role: papel as Role, reference: referencia }]
        : [],
    );
  }

  bySubject(subject: string) {
    return this.accounts.find((account) => account.subject === subject);
  }
  byReference(reference: string) {
    return this.accounts.find((account) => account.reference === reference);
  }
  byAddress(address: string) {
    return this.accounts.find((account) => account.address === address);
  }
}
