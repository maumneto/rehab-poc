// Linha de base: mapeamentos diretos entre o hospital (A) e a clínica (B).
import { tabelaDireta, type Catalogos } from "../codigos.ts";
import type { Mapeamento, RegistrosA, RegistrosB } from "../mapeamento.ts";
import { codigo, converte, copia, lista, type Regra } from "../regras.ts";
import { deData, deDataHora, duasCasas, paraDataHora, type LinhaItemExame } from "../sistemas/a.ts";
import { deSegundos, paraSegundos, type Resultado, type Rotulo } from "../sistemas/b.ts";

const segundos = (dataHora?: string) => (dataHora === undefined ? undefined : paraSegundos(deDataHora(dataHora)));
const dataHora = (s?: number) => (s === undefined ? undefined : paraDataHora(deSegundos(s)));
const LOCAL: Record<number, string> = { 1: "office", 2: "er", 3: "inpatient", 4: "remote" };

type Colunas = Pick<RegistrosA["exame"], "VL_NUMERICO" | "DS_UNIDADE" | "CD_RESULTADO" | "DS_RESULTADO">;
type Parte = { what: Rotulo; result?: Resultado };

export function aParaB(catalogos: Catalogos): Mapeamento<RegistrosA> {
  const traduzir = tabelaDireta(catalogos, "A", "B");
  const resultado: Regra<Colunas>[] = [
    copia("result.number", (l) => l.VL_NUMERICO),
    copia("result.unit", (l) => l.DS_UNIDADE),
    codigo("result.choice.code", (l) => traduzir(l.CD_RESULTADO)),
    copia("result.choice.label", (l) => (l.CD_RESULTADO ? l.DS_RESULTADO : undefined)),
    copia("result.text", (l) => (l.CD_RESULTADO ? undefined : l.DS_RESULTADO)),
  ];
  return {
    paciente: [
      copia("uid", (l) => l.ID_PACIENTE),
      copia("fullName.given", (l) => l.NM_PACIENTE),
      copia("fullName.family", (l) => l.NM_SOBRENOME),
      converte("gender", (l) => (l.TP_SEXO === "M" ? "man" : l.TP_SEXO === "F" ? "woman" : undefined)),
      converte("born", (l) => l.DT_NASCIMENTO && deData(l.DT_NASCIMENTO).replaceAll("-", "")),
      copia("contact.phone", (l) => l.NR_TELEFONE),
      copia("address.street", (l) => l.DS_LOGRADOURO),
      copia("address.city", (l) => l.NM_CIDADE),
      copia("address.state", (l) => l.NM_ESTADO),
      copia("address.zip", (l) => l.CD_CEP),
    ],
    atendimento: [
      copia("uid", (l) => l.CD_ATENDIMENTO),
      copia("patient", (l) => l.ID_PACIENTE),
      converte("state", (l) => (l.TP_SITUACAO === "F" ? "closed" : undefined)),
      converte("setting", (l) => l.TP_CARATER && LOCAL[l.TP_CARATER]),
      codigo("type.code", (l) => traduzir(l.CD_PROCEDIMENTO)),
      copia("type.label", (l) => l.DS_PROCEDIMENTO),
      codigo("reason.code", (l) => traduzir(l.CD_MOTIVO)),
      copia("reason.label", (l) => l.DS_MOTIVO),
      converte("time.from", (l) => segundos(l.DT_INICIO)),
      converte("time.to", (l) => segundos(l.DT_FIM)),
      copia("clinician", (l) => l.NM_PROFISSIONAL),
      copia("site", (l) => l.NM_UNIDADE),
    ],
    exame: [
      copia("uid", (l) => l.CD_EXAME),
      copia("patient", (l) => l.ID_PACIENTE),
      copia("visit", (l) => l.CD_ATENDIMENTO),
      converte("state", (l) => (l.TP_SITUACAO === "L" ? "verified" : undefined)),
      codigo("what.code", (l) => traduzir(l.CD_ITEM)),
      copia("what.label", (l) => l.DS_ITEM),
      converte("at", (l) => segundos(l.DT_COLETA)),
      ...resultado,
      lista("parts", (l) => l.ITEM_EXAME, [
        codigo("what.code", (i: LinhaItemExame) => traduzir(i.CD_ITEM)),
        copia("what.label", (i: LinhaItemExame) => i.DS_ITEM),
        ...resultado,
      ]),
    ],
    diagnostico: [
      copia("uid", (l) => l.CD_DIAGNOSTICO),
      copia("patient", (l) => l.ID_PACIENTE),
      copia("visit", (l) => l.CD_ATENDIMENTO),
      converte("active", (l) => l.TP_SITUACAO && l.TP_SITUACAO === "A"),
      codigo("what.code", (l) => traduzir(l.CD_DOENCA)),
      copia("what.label", (l) => l.DS_DOENCA),
      converte("since", (l) => segundos(l.DT_INICIO)),
      converte("until", (l) => segundos(l.DT_FIM)),
    ],
  };
}

export function bParaA(catalogos: Catalogos): Mapeamento<RegistrosB> {
  const traduzir = tabelaDireta(catalogos, "B", "A");
  const escolha = (r?: Resultado) => (r && "choice" in r ? r.choice : undefined);
  const resultado: Regra<{ result?: Resultado }>[] = [
    converte("VL_NUMERICO", ({ result: r }) => (r && "number" in r ? duasCasas(r.number) : undefined)),
    copia("DS_UNIDADE", ({ result: r }) => (r && "number" in r ? r.unit : undefined)),
    codigo("CD_RESULTADO", ({ result: r }) => traduzir(escolha(r)?.code)),
    copia("DS_RESULTADO", ({ result: r }) => (r && "text" in r ? r.text : escolha(r)?.label)),
  ];
  return {
    paciente: [
      copia("ID_PACIENTE", (d) => d.uid),
      copia("NM_PACIENTE", (d) => d.fullName.given),
      copia("NM_SOBRENOME", (d) => d.fullName.family),
      converte("TP_SEXO", (d) => (d.gender === "man" ? "M" : d.gender === "woman" ? "F" : undefined)),
      converte("DT_NASCIMENTO", (d) => d.born?.replace(/^(....)(..)(..)$/, "$3/$2/$1")),
      copia("NR_TELEFONE", (d) => d.contact?.phone),
      copia("DS_LOGRADOURO", (d) => d.address.street),
      copia("NM_CIDADE", (d) => d.address.city),
      copia("NM_ESTADO", (d) => d.address.state),
      copia("CD_CEP", (d) => d.address.zip),
    ],
    atendimento: [
      copia("CD_ATENDIMENTO", (d) => d.uid),
      copia("ID_PACIENTE", (d) => d.patient),
      converte("TP_SITUACAO", (d) => (d.state === "closed" ? "F" : undefined)),
      converte("TP_CARATER", (d) => Number(Object.keys(LOCAL).find((c) => LOCAL[Number(c)] === d.setting)) || undefined),
      codigo("CD_PROCEDIMENTO", (d) => traduzir(d.type?.code)),
      copia("DS_PROCEDIMENTO", (d) => d.type?.label),
      codigo("CD_MOTIVO", (d) => traduzir(d.reason?.code)),
      copia("DS_MOTIVO", (d) => d.reason?.label),
      converte("DT_INICIO", (d) => dataHora(d.time?.from)),
      converte("DT_FIM", (d) => dataHora(d.time?.to)),
      copia("NM_PROFISSIONAL", (d) => d.clinician),
      copia("NM_UNIDADE", (d) => d.site),
    ],
    exame: [
      copia("CD_EXAME", (d) => d.uid),
      copia("ID_PACIENTE", (d) => d.patient),
      copia("CD_ATENDIMENTO", (d) => d.visit),
      converte("TP_SITUACAO", (d) => (d.state === "verified" ? "L" : undefined)),
      codigo("CD_ITEM", (d) => traduzir(d.what?.code)),
      copia("DS_ITEM", (d) => d.what?.label),
      converte("DT_COLETA", (d) => dataHora(d.at)),
      ...resultado,
      lista("ITEM_EXAME", (d) => d.parts, [
        codigo("CD_ITEM", (p: Parte) => traduzir(p.what.code)),
        copia("DS_ITEM", (p: Parte) => p.what.label),
        ...resultado,
      ]),
    ],
    diagnostico: [
      copia("CD_DIAGNOSTICO", (d) => d.uid),
      copia("ID_PACIENTE", (d) => d.patient),
      copia("CD_ATENDIMENTO", (d) => d.visit),
      converte("TP_SITUACAO", (d) => (d.active === undefined ? undefined : d.active ? "A" : "R")),
      codigo("CD_DOENCA", (d) => traduzir(d.what?.code)),
      copia("DS_DOENCA", (d) => d.what?.label),
      converte("DT_INICIO", (d) => dataHora(d.since)),
      converte("DT_FIM", (d) => dataHora(d.until)),
    ],
  };
}
