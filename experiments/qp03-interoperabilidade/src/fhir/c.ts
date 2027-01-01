// Adaptador do sistema C: eventos com campos curtos <-> FHIR.
import type { Catalogo } from "../codigos.ts";
import type { Mapeamento, RegistrosC } from "../mapeamento.ts";
import { codigo, constante, constanteSe, converte, copia, lista, type Regra } from "../regras.ts";
import { CATEGORIAS, type ValorC } from "../sistemas/c.ts";
import {
  CATEGORIA, CLASSE, CLINICO, UCUM, codificado, identificacao, milesimos, pacienteDe, vinculos,
  type Fhir, type RecursosFhir,
} from "./comum.ts";

const CLASSES: Record<string, string> = { a: "AMB", e: "EMER", i: "IMP", t: "VR" };
type ComCodigo = { k?: string; d?: string };

export function paraFhir(codigos: Catalogo): Mapeamento<RegistrosC> {
  const conceito = <O>(em: string, k: (o: O) => string | undefined, d: (o: O) => string | undefined): Regra<O>[] => [
    codigo(`${em}.coding[0].system`, (o) => codigos.padrao(k(o))?.terminologia),
    codigo(`${em}.coding[0].code`, (o) => codigos.padrao(k(o))?.codigo),
    copia(`${em}.coding[0].display`, d),
  ];
  const resultado = <O extends { val?: ValorC }>(): Regra<O>[] => [
    converte("valueQuantity.value", ({ val }) => (val?.t === "n" ? Number(val.v) : undefined)),
    copia("valueQuantity.unit", ({ val }) => val?.u),
    constanteSe("valueQuantity.system", UCUM, ({ val }) => val?.u),
    copia("valueQuantity.code", ({ val }) => val?.u),
    ...conceito<O>("valueCodeableConcept", ({ val }) => (val?.t === "k" ? val.v : undefined), ({ val }) => val?.d),
    copia("valueString", ({ val }) => (val?.t === "s" ? val.v : undefined)),
  ];
  return {
    paciente: [
      ...identificacao<RegistrosC["paciente"]>("Patient", (e) => e.id),
      copia("name[0].given[0]", (e) => e.pn),
      copia("name[0].family", (e) => e.sn),
      converte("gender", (e) => (e.sx === 1 ? "male" : e.sx === 2 ? "female" : undefined)),
      copia("birthDate", (e) => e.dn),
      converte("address[0].city", (e) => e.loc.split("/")[0]),
      converte("address[0].state", (e) => e.loc.split("/")[1]),
    ],
    atendimento: [
      ...identificacao<RegistrosC["atendimento"]>("Encounter", (e) => e.id),
      ...vinculos<RegistrosC["atendimento"]>((e) => e.pac),
      constante("status", "unknown"), // C não guarda a situação, mas o FHIR a exige
      constante("class.system", CLASSE),
      converte("class.code", (e) => e.cls && CLASSES[e.cls]),
      ...conceito<RegistrosC["atendimento"]>("type[0]", (e) => e.k, (e) => e.d),
      copia("period.start", (e) => e.ini),
      converte("participant[0].individual.display", (e) => e.prof?.split("#")[0]),
      converte("participant[0].individual.identifier.value", (e) => e.prof?.split("#")[1] || undefined),
    ],
    exame: [
      ...identificacao<RegistrosC["exame"]>("Observation", (e) => e.id),
      ...vinculos<RegistrosC["exame"]>((e) => e.pac, (e) => e.ate),
      converte("status", (e) => (e.ok === 1 ? "final" : "unknown")),
      constanteSe("category[0].coding[0].system", CATEGORIA, (e) => e.cat),
      converte("category[0].coding[0].code", (e) => (e.cat === undefined ? undefined : CATEGORIAS[e.cat])),
      ...conceito<RegistrosC["exame"]>("code", (e) => e.k, (e) => e.d),
      copia("effectiveDateTime", (e) => e.col),
      copia("issued", (e) => e.lib),
      ...resultado<RegistrosC["exame"]>(),
      lista("component", (e) => e.sub, [
        ...conceito<ComCodigo>("code", (s) => s.k, (s) => s.d),
        ...resultado<ComCodigo & { val?: ValorC }>(),
      ]),
    ],
    diagnostico: [
      ...identificacao<RegistrosC["diagnostico"]>("Condition", (e) => e.id),
      ...vinculos<RegistrosC["diagnostico"]>((e) => e.pac, (e) => e.ate),
      constanteSe("clinicalStatus.coding[0].system", CLINICO, (e) => e.at),
      converte("clinicalStatus.coding[0].code", (e) => (e.at === undefined ? undefined : e.at === 1 ? "active" : "resolved")),
      ...conceito<RegistrosC["diagnostico"]>("code", (e) => e.k, (e) => e.d),
      copia("onsetDateTime", (e) => e.dia),
    ],
  };
}

export function deFhir(codigos: Catalogo): Mapeamento<RecursosFhir> {
  const conceito = (codeable: (r: Fhir) => Fhir): Regra<Fhir>[] => [
    codigo("k", (r) => codigos.local(codificado(codeable(r)))),
    copia("d", (r) => codeable(r)?.coding[0].display),
  ];
  const resultado: Regra<Fhir>[] = [
    converte("val.t", (r) =>
      r.valueQuantity ? "n" : r.valueCodeableConcept ? "k" : r.valueString === undefined ? undefined : "s",
    ),
    codigo("val.v", (r) =>
      r.valueQuantity
        ? String(r.valueQuantity.value)
        : r.valueCodeableConcept
          ? codigos.local(codificado(r.valueCodeableConcept))
          : r.valueString,
    ),
    copia("val.u", (r) => r.valueQuantity?.unit),
    copia("val.d", (r) => r.valueCodeableConcept?.coding[0].display),
  ];
  return {
    paciente: [
      constante("ev", "PAC"),
      copia("id", (r) => r.identifier[0].value),
      copia("pn", (r) => r.name[0].given[0]),
      copia("sn", (r) => r.name[0].family),
      converte("sx", (r) => (r.gender === "male" ? 1 : r.gender === "female" ? 2 : undefined)),
      copia("dn", (r) => r.birthDate),
      converte("loc", (r) => `${r.address[0].city}/${r.address[0].state}`),
    ],
    atendimento: [
      constante("ev", "ATE"),
      copia("id", (r) => r.identifier[0].value),
      converte("pac", pacienteDe),
      converte("cls", (r) => Object.keys(CLASSES).find((classe) => CLASSES[classe] === r.class.code)),
      ...conceito((r) => r.type?.[0]),
      converte("ini", (r) => milesimos(r.period?.start)),
      converte("prof", (r) => {
        const { display, identifier } = r.participant?.[0].individual ?? {};
        return display && `${display}#${identifier?.value ?? ""}`;
      }),
    ],
    exame: [
      constante("ev", "EXA"),
      copia("id", (r) => r.identifier[0].value),
      converte("pac", pacienteDe),
      copia("ate", (r) => r.encounter?.identifier.value),
      converte("ok", (r) => (r.status === "final" ? 1 : undefined)),
      converte("cat", (r) => {
        const categoria = r.category?.[0].coding[0].code;
        return categoria && CATEGORIAS.indexOf(categoria);
      }),
      ...conceito((r) => r.code),
      converte("col", (r) => milesimos(r.effectiveDateTime)),
      converte("lib", (r) => milesimos(r.issued)),
      ...resultado,
      lista("sub", (r) => r.component, [...conceito((c) => c.code), ...resultado]),
    ],
    diagnostico: [
      constante("ev", "DIA"),
      copia("id", (r) => r.identifier[0].value),
      converte("pac", pacienteDe),
      copia("ate", (r) => r.encounter?.identifier.value),
      converte("at", (r) => r.clinicalStatus && (r.clinicalStatus.coding[0].code === "active" ? 1 : 0)),
      ...conceito((r) => r.code),
      converte("dia", (r) => r.onsetDateTime?.slice(0, 10)),
    ],
  };
}
