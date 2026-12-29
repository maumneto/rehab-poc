import type { Catalogos, Sistema } from "./codigos.ts";
import type { Fatos, Tipo } from "./fatos.ts";
import * as fhirA from "./fhir/a.ts";
import * as fhirB from "./fhir/b.ts";
import * as fhirC from "./fhir/c.ts";
import type { Itens } from "./medida.ts";
import { aParaB, bParaA } from "./ponto-a-ponto/a-b.ts";
import { aParaC, cParaA } from "./ponto-a-ponto/a-c.ts";
import { bParaC, cParaB } from "./ponto-a-ponto/b-c.ts";
import type { Regra } from "./regras.ts";
import { lerDeA, registrarEmA, type RegistrosA } from "./sistemas/a.ts";
import { lerDeB, registrarEmB, type RegistrosB } from "./sistemas/b.ts";
import { lerDeC, registrarEmC, type RegistrosC } from "./sistemas/c.ts";

export type { RegistrosA, RegistrosB, RegistrosC };

/** Regras de um formato para outro, por tipo de registro. */
export type Mapeamento<De extends { [T in Tipo]: unknown }> = { [T in Tipo]: Regra<De[T]>[] };

// Daqui em diante os registros são tratados sem o tipo exato: cada mapeamento já foi conferido onde
// foi escrito, e o experimento os percorre todos do mesmo modo.
export type Regras = Record<Tipo, Regra<any>[]>;

export interface Ambiente {
  registrar: Record<Sistema, { [T in Tipo]: (fatos: Fatos[T]) => unknown }>;
  ler: Record<Sistema, Record<Tipo, (registro: any) => Itens>>;
  paraFhir: Record<Sistema, Regras>;
  deFhir: Record<Sistema, Regras>;
  /** Linha de base, por par "origem-destino". */
  direto: Record<string, Regras>;
}

export function criarAmbiente(catalogos: Catalogos): Ambiente {
  const { A, B, C } = catalogos;
  return {
    registrar: { A: registrarEmA(A), B: registrarEmB(B), C: registrarEmC(C) },
    ler: { A: lerDeA(A), B: lerDeB(B), C: lerDeC(C) },
    paraFhir: { A: fhirA.paraFhir(A), B: fhirB.paraFhir(B), C: fhirC.paraFhir(C) },
    deFhir: { A: fhirA.deFhir(A), B: fhirB.deFhir(B), C: fhirC.deFhir(C) },
    direto: {
      "A-B": aParaB(catalogos),
      "B-A": bParaA(catalogos),
      "A-C": aParaC(catalogos),
      "C-A": cParaA(catalogos),
      "B-C": bParaC(catalogos),
      "C-B": cParaB(catalogos),
    },
  };
}
