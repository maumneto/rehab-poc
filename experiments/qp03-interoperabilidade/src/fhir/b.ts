// Adaptador do sistema B: documentos JSON <-> FHIR.
import type { Catalogo } from "../codigos.ts";
import type { Mapeamento, RegistrosB } from "../mapeamento.ts";
import { codigo, constante, constanteSe, converte, copia, lista, type Regra } from "../regras.ts";
import { deSegundos, paraSegundos, type Resultado, type Rotulo } from "../sistemas/b.ts";
import {
  BCP47, CLASSE, CLINICO, CONFIRMACAO, UCUM, codificado, identificacao, pacienteDe, vinculos,
  type Fhir, type RecursosFhir,
} from "./comum.ts";

const LOCAL: Record<string, string> = { office: "AMB", er: "EMER", inpatient: "IMP", remote: "VR" };
const instante = (s?: number) => (s === undefined ? undefined : deSegundos(s));
const segundos = (data?: string) => (data === undefined ? undefined : paraSegundos(data));

const quantidade = (r?: Resultado) => (r && "number" in r ? r : undefined);
const escolha = (r?: Resultado) => (r && "choice" in r ? r.choice : undefined);
const texto = (r?: Resultado) => (r && "text" in r ? r.text : undefined);

export function paraFhir(codigos: Catalogo): Mapeamento<RegistrosB> {
  const conceito = <O>(em: string, rotulo: (o: O) => Rotulo | undefined): Regra<O>[] => [
    codigo(`${em}.coding[0].system`, (o) => codigos.padrao(rotulo(o)?.code)?.terminologia),
    codigo(`${em}.coding[0].code`, (o) => codigos.padrao(rotulo(o)?.code)?.codigo),
    copia(`${em}.coding[0].display`, (o) => rotulo(o)?.label),
  ];
  const resultado = <O extends { result?: Resultado }>(): Regra<O>[] => [
    copia("valueQuantity.value", (d) => quantidade(d.result)?.number),
    copia("valueQuantity.unit", (d) => quantidade(d.result)?.unit),
    constanteSe("valueQuantity.system", UCUM, (d) => quantidade(d.result)?.unit),
    copia("valueQuantity.code", (d) => quantidade(d.result)?.unit),
    ...conceito<O>("valueCodeableConcept", (d) => escolha(d.result)),
    copia("valueString", (d) => texto(d.result)),
  ];
  return {
    paciente: [
      ...identificacao<RegistrosB["paciente"]>("Patient", (d) => d.uid),
      copia("name[0].given[0]", (d) => d.fullName.given),
      copia("name[0].family", (d) => d.fullName.family),
      converte("gender", (d) => (d.gender === "man" ? "male" : d.gender === "woman" ? "female" : undefined)),
      converte("birthDate", (d) => d.born?.replace(/^(....)(..)(..)$/, "$1-$2-$3")),
      constanteSe("communication[0].language.coding[0].system", BCP47, (d) => d.lang),
      copia("communication[0].language.coding[0].code", (d) => d.lang),
      constanteSe("telecom[0].system", "phone", (d) => d.contact?.phone),
      copia("telecom[0].value", (d) => d.contact?.phone),
      copia("address[0].line[0]", (d) => d.address.street),
      copia("address[0].city", (d) => d.address.city),
      copia("address[0].state", (d) => d.address.state),
      copia("address[0].postalCode", (d) => d.address.zip),
    ],
    atendimento: [
      ...identificacao<RegistrosB["atendimento"]>("Encounter", (d) => d.uid),
      ...vinculos<RegistrosB["atendimento"]>((d) => d.patient),
      converte("status", (d) => (d.state === "closed" ? "finished" : "unknown")),
      constante("class.system", CLASSE),
      converte("class.code", (d) => d.setting && LOCAL[d.setting]),
      ...conceito<RegistrosB["atendimento"]>("type[0]", (d) => d.type),
      ...conceito<RegistrosB["atendimento"]>("reasonCode[0]", (d) => d.reason),
      converte("period.start", (d) => instante(d.time?.from)),
      converte("period.end", (d) => instante(d.time?.to)),
      copia("participant[0].individual.display", (d) => d.clinician),
      copia("serviceProvider.display", (d) => d.site),
    ],
    exame: [
      ...identificacao<RegistrosB["exame"]>("Observation", (d) => d.uid),
      ...vinculos<RegistrosB["exame"]>((d) => d.patient, (d) => d.visit),
      converte("status", (d) => (d.state === "verified" ? "final" : "unknown")),
      ...conceito<RegistrosB["exame"]>("code", (d) => d.what),
      converte("effectiveDateTime", (d) => instante(d.at)),
      ...resultado<RegistrosB["exame"]>(),
      lista("component", (d) => d.parts, [
        ...conceito<{ what: Rotulo; result?: Resultado }>("code", (p) => p.what),
        ...resultado<{ what: Rotulo; result?: Resultado }>(),
      ]),
    ],
    diagnostico: [
      ...identificacao<RegistrosB["diagnostico"]>("Condition", (d) => d.uid),
      ...vinculos<RegistrosB["diagnostico"]>((d) => d.patient, (d) => d.visit),
      constanteSe("clinicalStatus.coding[0].system", CLINICO, (d) => d.active),
      converte("clinicalStatus.coding[0].code", (d) => (d.active === undefined ? undefined : d.active ? "active" : "resolved")),
      constanteSe("verificationStatus.coding[0].system", CONFIRMACAO, (d) => d.confirmed),
      converte("verificationStatus.coding[0].code", (d) => (d.confirmed === undefined ? undefined : d.confirmed ? "confirmed" : "unconfirmed")),
      ...conceito<RegistrosB["diagnostico"]>("code", (d) => d.what),
      converte("onsetDateTime", (d) => instante(d.since)),
      converte("abatementDateTime", (d) => instante(d.until)),
    ],
  };
}

export function deFhir(codigos: Catalogo): Mapeamento<RecursosFhir> {
  const conceito = (em: string, codeable: (r: Fhir) => Fhir): Regra<Fhir>[] => [
    codigo(`${em}.code`, (r) => codigos.local(codificado(codeable(r)))),
    copia(`${em}.label`, (r) => codeable(r)?.coding[0].display),
  ];
  const resultado: Regra<Fhir>[] = [
    copia("result.number", (r) => r.valueQuantity?.value),
    copia("result.unit", (r) => r.valueQuantity?.unit),
    ...conceito("result.choice", (r) => r.valueCodeableConcept),
    copia("result.text", (r) => r.valueString),
  ];
  return {
    paciente: [
      copia("uid", (r) => r.identifier[0].value),
      copia("fullName.given", (r) => r.name[0].given[0]),
      copia("fullName.family", (r) => r.name[0].family),
      converte("gender", (r) => (r.gender === "male" ? "man" : r.gender === "female" ? "woman" : undefined)),
      converte("born", (r) => r.birthDate?.replaceAll("-", "")),
      copia("lang", (r) => r.communication?.[0].language.coding[0].code),
      copia("contact.phone", (r) => r.telecom?.[0].value),
      copia("address.street", (r) => r.address[0].line?.[0]),
      copia("address.city", (r) => r.address[0].city),
      copia("address.state", (r) => r.address[0].state),
      copia("address.zip", (r) => r.address[0].postalCode),
    ],
    atendimento: [
      copia("uid", (r) => r.identifier[0].value),
      converte("patient", pacienteDe),
      converte("state", (r) => (r.status === "finished" ? "closed" : undefined)),
      converte("setting", (r) => Object.keys(LOCAL).find((local) => LOCAL[local] === r.class.code)),
      ...conceito("type", (r) => r.type?.[0]),
      ...conceito("reason", (r) => r.reasonCode?.[0]),
      converte("time.from", (r) => segundos(r.period?.start)),
      converte("time.to", (r) => segundos(r.period?.end)),
      copia("clinician", (r) => r.participant?.[0].individual.display),
      copia("site", (r) => r.serviceProvider?.display),
    ],
    exame: [
      copia("uid", (r) => r.identifier[0].value),
      converte("patient", pacienteDe),
      copia("visit", (r) => r.encounter?.identifier.value),
      converte("state", (r) => (r.status === "final" ? "verified" : undefined)),
      ...conceito("what", (r) => r.code),
      converte("at", (r) => segundos(r.effectiveDateTime)),
      ...resultado,
      lista("parts", (r) => r.component, [...conceito("what", (c) => c.code), ...resultado]),
    ],
    diagnostico: [
      copia("uid", (r) => r.identifier[0].value),
      converte("patient", pacienteDe),
      copia("visit", (r) => r.encounter?.identifier.value),
      converte("active", (r) => r.clinicalStatus && r.clinicalStatus.coding[0].code === "active"),
      converte("confirmed", (r) => r.verificationStatus && r.verificationStatus.coding[0].code === "confirmed"),
      ...conceito("what", (r) => r.code),
      converte("since", (r) => segundos(r.onsetDateTime)),
      converte("until", (r) => segundos(r.abatementDateTime)),
    ],
  };
}
