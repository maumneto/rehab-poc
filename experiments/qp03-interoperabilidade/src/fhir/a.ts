// Adaptador do sistema A: linhas de tabelas <-> FHIR.
import type { Catalogo } from "../codigos.ts";
import type { Mapeamento, RegistrosA } from "../mapeamento.ts";
import { codigo, constante, constanteSe, converte, copia, lista, type Regra } from "../regras.ts";
import { deData, deDataHora, duasCasas, paraData, paraDataHora } from "../sistemas/a.ts";
import {
  CATEGORIA, CIVIL, CLASSE, CLINICO, UCUM, codificado, identificacao, milesimos, pacienteDe, vinculos,
  type Fhir, type RecursosFhir,
} from "./comum.ts";

const traduz = (tabela: Record<string, string | number>, valor?: string | number) =>
  valor === undefined ? undefined : tabela[valor];
const inverte = (tabela: Record<string, string | number>) =>
  Object.fromEntries(Object.entries(tabela).map(([k, v]) => [v, k]));

const SEXO = { M: "male", F: "female" };
const ESTADO_CIVIL = { 1: "S", 2: "M", 3: "D", 4: "W" };
const CARATER = { 1: "AMB", 2: "EMER", 3: "IMP", 4: "VR" };
const GRUPO = { SV: "vital-signs", LAB: "laboratory", QUE: "survey", SOC: "social-history", EXF: "exam", PRO: "procedure" };
const SITUACAO = { A: "active", R: "resolved" };

const instante = (dataHora?: string) => dataHora && deDataHora(dataHora);
const dataHora = (data?: string) => data && paraDataHora(data);

type Colunas = Pick<RegistrosA["exame"], "VL_NUMERICO" | "DS_UNIDADE" | "CD_RESULTADO" | "DS_RESULTADO">;

export function paraFhir(codigos: Catalogo): Mapeamento<RegistrosA> {
  const conceito = <O>(em: string, cod: (o: O) => string | undefined, texto: (o: O) => string | undefined): Regra<O>[] => [
    codigo(`${em}.coding[0].system`, (o) => codigos.padrao(cod(o))?.terminologia),
    codigo(`${em}.coding[0].code`, (o) => codigos.padrao(cod(o))?.codigo),
    copia(`${em}.coding[0].display`, texto),
  ];
  const resultado = <O extends Colunas>(): Regra<O>[] => [
    copia("valueQuantity.value", (l) => l.VL_NUMERICO),
    copia("valueQuantity.unit", (l) => l.DS_UNIDADE),
    constanteSe("valueQuantity.system", UCUM, (l) => l.DS_UNIDADE),
    copia("valueQuantity.code", (l) => l.DS_UNIDADE),
    ...conceito<O>("valueCodeableConcept", (l) => l.CD_RESULTADO, (l) => (l.CD_RESULTADO ? l.DS_RESULTADO : undefined)),
    copia("valueString", (l) => (l.CD_RESULTADO ? undefined : l.DS_RESULTADO)),
  ];
  return {
    paciente: [
      ...identificacao<RegistrosA["paciente"]>("Patient", (l) => l.ID_PACIENTE),
      copia("name[0].given[0]", (l) => l.NM_PACIENTE),
      copia("name[0].family", (l) => l.NM_SOBRENOME),
      converte("gender", (l) => traduz(SEXO, l.TP_SEXO)),
      converte("birthDate", (l) => l.DT_NASCIMENTO && deData(l.DT_NASCIMENTO)),
      constanteSe("maritalStatus.coding[0].system", CIVIL, (l) => l.TP_ESTADO_CIVIL),
      converte("maritalStatus.coding[0].code", (l) => traduz(ESTADO_CIVIL, l.TP_ESTADO_CIVIL)),
      constanteSe("telecom[0].system", "phone", (l) => l.NR_TELEFONE),
      copia("telecom[0].value", (l) => l.NR_TELEFONE),
      copia("address[0].line[0]", (l) => l.DS_LOGRADOURO),
      copia("address[0].city", (l) => l.NM_CIDADE),
      copia("address[0].state", (l) => l.NM_ESTADO),
      copia("address[0].postalCode", (l) => l.CD_CEP),
    ],
    atendimento: [
      ...identificacao<RegistrosA["atendimento"]>("Encounter", (l) => l.CD_ATENDIMENTO),
      ...vinculos<RegistrosA["atendimento"]>((l) => l.ID_PACIENTE),
      converte("status", (l) => (l.TP_SITUACAO === "F" ? "finished" : "unknown")),
      constante("class.system", CLASSE),
      converte("class.code", (l) => traduz(CARATER, l.TP_CARATER)),
      ...conceito<RegistrosA["atendimento"]>("type[0]", (l) => l.CD_PROCEDIMENTO, (l) => l.DS_PROCEDIMENTO),
      ...conceito<RegistrosA["atendimento"]>("reasonCode[0]", (l) => l.CD_MOTIVO, (l) => l.DS_MOTIVO),
      converte("period.start", (l) => instante(l.DT_INICIO)),
      converte("period.end", (l) => instante(l.DT_FIM)),
      copia("participant[0].individual.display", (l) => l.NM_PROFISSIONAL),
      copia("participant[0].individual.identifier.value", (l) => l.NR_REGISTRO),
      copia("serviceProvider.display", (l) => l.NM_UNIDADE),
    ],
    exame: [
      ...identificacao<RegistrosA["exame"]>("Observation", (l) => l.CD_EXAME),
      ...vinculos<RegistrosA["exame"]>((l) => l.ID_PACIENTE, (l) => l.CD_ATENDIMENTO),
      converte("status", (l) => (l.TP_SITUACAO === "L" ? "final" : "unknown")),
      constanteSe("category[0].coding[0].system", CATEGORIA, (l) => l.TP_GRUPO),
      converte("category[0].coding[0].code", (l) => traduz(GRUPO, l.TP_GRUPO)),
      ...conceito<RegistrosA["exame"]>("code", (l) => l.CD_ITEM, (l) => l.DS_ITEM),
      converte("effectiveDateTime", (l) => instante(l.DT_COLETA)),
      converte("issued", (l) => instante(l.DT_LIBERACAO)),
      ...resultado<RegistrosA["exame"]>(),
      lista("component", (l) => l.ITEM_EXAME, [
        ...conceito<Colunas & { CD_ITEM?: string; DS_ITEM?: string }>("code", (i) => i.CD_ITEM, (i) => i.DS_ITEM),
        ...resultado<Colunas>(),
      ]),
    ],
    diagnostico: [
      ...identificacao<RegistrosA["diagnostico"]>("Condition", (l) => l.CD_DIAGNOSTICO),
      ...vinculos<RegistrosA["diagnostico"]>((l) => l.ID_PACIENTE, (l) => l.CD_ATENDIMENTO),
      constanteSe("clinicalStatus.coding[0].system", CLINICO, (l) => l.TP_SITUACAO),
      converte("clinicalStatus.coding[0].code", (l) => traduz(SITUACAO, l.TP_SITUACAO)),
      ...conceito<RegistrosA["diagnostico"]>("code", (l) => l.CD_DOENCA, (l) => l.DS_DOENCA),
      converte("onsetDateTime", (l) => instante(l.DT_INICIO)),
      converte("abatementDateTime", (l) => instante(l.DT_FIM)),
      converte("recordedDate", (l) => instante(l.DT_REGISTRO)),
    ],
  };
}

export function deFhir(codigos: Catalogo): Mapeamento<RecursosFhir> {
  const local = (codeable: Fhir) => codigos.local(codificado(codeable));
  const rotulo = (codeable: Fhir) => codeable?.coding?.[0]?.display;
  const resultado: Regra<Fhir>[] = [
    converte("VL_NUMERICO", (r) => r.valueQuantity && duasCasas(r.valueQuantity.value)),
    copia("DS_UNIDADE", (r) => r.valueQuantity?.unit),
    codigo("CD_RESULTADO", (r) => local(r.valueCodeableConcept)),
    copia("DS_RESULTADO", (r) => rotulo(r.valueCodeableConcept) ?? r.valueString),
  ];
  return {
    paciente: [
      copia("ID_PACIENTE", (r) => r.identifier[0].value),
      copia("NM_PACIENTE", (r) => r.name[0].given[0]),
      copia("NM_SOBRENOME", (r) => r.name[0].family),
      converte("TP_SEXO", (r) => traduz(inverte(SEXO), r.gender)),
      converte("DT_NASCIMENTO", (r) => r.birthDate && paraData(r.birthDate)),
      converte("TP_ESTADO_CIVIL", (r) => {
        const valor = traduz(inverte(ESTADO_CIVIL), r.maritalStatus?.coding[0].code);
        return valor && Number(valor);
      }),
      copia("NR_TELEFONE", (r) => r.telecom?.[0].value),
      copia("DS_LOGRADOURO", (r) => r.address[0].line?.[0]),
      copia("NM_CIDADE", (r) => r.address[0].city),
      copia("NM_ESTADO", (r) => r.address[0].state),
      copia("CD_CEP", (r) => r.address[0].postalCode),
    ],
    atendimento: [
      copia("CD_ATENDIMENTO", (r) => r.identifier[0].value),
      converte("ID_PACIENTE", pacienteDe),
      converte("TP_SITUACAO", (r) => (r.status === "finished" ? "F" : undefined)),
      converte("TP_CARATER", (r) => {
        const valor = traduz(inverte(CARATER), r.class.code);
        return valor && Number(valor);
      }),
      codigo("CD_PROCEDIMENTO", (r) => local(r.type?.[0])),
      copia("DS_PROCEDIMENTO", (r) => rotulo(r.type?.[0])),
      codigo("CD_MOTIVO", (r) => local(r.reasonCode?.[0])),
      copia("DS_MOTIVO", (r) => rotulo(r.reasonCode?.[0])),
      converte("DT_INICIO", (r) => dataHora(r.period?.start)),
      converte("DT_FIM", (r) => dataHora(r.period?.end)),
      copia("NM_PROFISSIONAL", (r) => r.participant?.[0].individual.display),
      copia("NR_REGISTRO", (r) => r.participant?.[0].individual.identifier?.value),
      copia("NM_UNIDADE", (r) => r.serviceProvider?.display),
    ],
    exame: [
      copia("CD_EXAME", (r) => r.identifier[0].value),
      converte("ID_PACIENTE", pacienteDe),
      copia("CD_ATENDIMENTO", (r) => r.encounter?.identifier.value),
      converte("TP_SITUACAO", (r) => (r.status === "final" ? "L" : undefined)),
      converte("TP_GRUPO", (r) => traduz(inverte(GRUPO), r.category?.[0].coding[0].code)),
      codigo("CD_ITEM", (r) => local(r.code)),
      copia("DS_ITEM", (r) => rotulo(r.code)),
      converte("DT_COLETA", (r) => dataHora(r.effectiveDateTime)),
      converte("DT_LIBERACAO", (r) => dataHora(milesimos(r.issued))),
      ...resultado,
      lista("ITEM_EXAME", (r) => r.component, [
        codigo("CD_ITEM", (c: Fhir) => local(c.code)),
        copia("DS_ITEM", (c: Fhir) => rotulo(c.code)),
        ...resultado,
      ]),
    ],
    diagnostico: [
      copia("CD_DIAGNOSTICO", (r) => r.identifier[0].value),
      converte("ID_PACIENTE", pacienteDe),
      copia("CD_ATENDIMENTO", (r) => r.encounter?.identifier.value),
      converte("TP_SITUACAO", (r) => traduz(inverte(SITUACAO), r.clinicalStatus?.coding[0].code)),
      codigo("CD_DOENCA", (r) => local(r.code)),
      copia("DS_DOENCA", (r) => rotulo(r.code)),
      converte("DT_INICIO", (r) => dataHora(r.onsetDateTime)),
      converte("DT_FIM", (r) => dataHora(r.abatementDateTime)),
      converte("DT_REGISTRO", (r) => dataHora(r.recordedDate)),
    ],
  };
}
