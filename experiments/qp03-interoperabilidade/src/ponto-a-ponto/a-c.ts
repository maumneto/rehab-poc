// Linha de base: mapeamentos diretos entre o hospital (A) e o telemonitoramento (C).
import { tabelaDireta, type Catalogos } from "../codigos.ts";
import type { Mapeamento, RegistrosA, RegistrosC } from "../mapeamento.ts";
import { codigo, constante, converte, copia, lista, type Regra } from "../regras.ts";
import { deData, deDataHora, duasCasas, paraData, paraDataHora, type LinhaItemExame } from "../sistemas/a.ts";
import type { ValorC } from "../sistemas/c.ts";

const instante = (dataHora?: string) => dataHora && deDataHora(dataHora);
const dataHora = (iso?: string) => iso && paraDataHora(iso);
const CLASSES: Record<number, string> = { 1: "a", 2: "e", 3: "i", 4: "t" };
const GRUPOS = ["SV", "LAB", "QUE", "SOC", "EXF", "PRO"]; // na ordem das categorias de C

type Colunas = Pick<RegistrosA["exame"], "VL_NUMERICO" | "DS_UNIDADE" | "CD_RESULTADO" | "DS_RESULTADO">;
type Parte = { k?: string; d?: string; val?: ValorC };

export function aParaC(catalogos: Catalogos): Mapeamento<RegistrosA> {
  const traduzir = tabelaDireta(catalogos, "A", "C");
  const resultado: Regra<Colunas>[] = [
    converte("val.t", (l) =>
      l.VL_NUMERICO !== undefined ? "n" : l.CD_RESULTADO ? "k" : l.DS_RESULTADO === undefined ? undefined : "s",
    ),
    codigo("val.v", (l) =>
      l.VL_NUMERICO !== undefined ? String(l.VL_NUMERICO) : l.CD_RESULTADO ? traduzir(l.CD_RESULTADO) : l.DS_RESULTADO,
    ),
    copia("val.u", (l) => l.DS_UNIDADE),
    copia("val.d", (l) => (l.CD_RESULTADO ? l.DS_RESULTADO : undefined)),
  ];
  return {
    paciente: [
      constante("ev", "PAC"),
      copia("id", (l) => l.ID_PACIENTE),
      copia("pn", (l) => l.NM_PACIENTE),
      copia("sn", (l) => l.NM_SOBRENOME),
      converte("sx", (l) => (l.TP_SEXO === "M" ? 1 : l.TP_SEXO === "F" ? 2 : undefined)),
      converte("dn", (l) => l.DT_NASCIMENTO && deData(l.DT_NASCIMENTO)),
      converte("loc", (l) => `${l.NM_CIDADE}/${l.NM_ESTADO}`),
    ],
    atendimento: [
      constante("ev", "ATE"),
      copia("id", (l) => l.CD_ATENDIMENTO),
      copia("pac", (l) => l.ID_PACIENTE),
      converte("cls", (l) => l.TP_CARATER && CLASSES[l.TP_CARATER]),
      codigo("k", (l) => traduzir(l.CD_PROCEDIMENTO)),
      copia("d", (l) => l.DS_PROCEDIMENTO),
      converte("ini", (l) => instante(l.DT_INICIO)),
      converte("prof", (l) => l.NM_PROFISSIONAL && `${l.NM_PROFISSIONAL}#${l.NR_REGISTRO ?? ""}`),
    ],
    exame: [
      constante("ev", "EXA"),
      copia("id", (l) => l.CD_EXAME),
      copia("pac", (l) => l.ID_PACIENTE),
      copia("ate", (l) => l.CD_ATENDIMENTO),
      converte("ok", (l) => (l.TP_SITUACAO === "L" ? 1 : undefined)),
      converte("cat", (l) => (l.TP_GRUPO === undefined ? undefined : GRUPOS.indexOf(l.TP_GRUPO))),
      codigo("k", (l) => traduzir(l.CD_ITEM)),
      copia("d", (l) => l.DS_ITEM),
      converte("col", (l) => instante(l.DT_COLETA)),
      converte("lib", (l) => instante(l.DT_LIBERACAO)),
      ...resultado,
      lista("sub", (l) => l.ITEM_EXAME, [
        codigo("k", (i: LinhaItemExame) => traduzir(i.CD_ITEM)),
        copia("d", (i: LinhaItemExame) => i.DS_ITEM),
        ...resultado,
      ]),
    ],
    diagnostico: [
      constante("ev", "DIA"),
      copia("id", (l) => l.CD_DIAGNOSTICO),
      copia("pac", (l) => l.ID_PACIENTE),
      copia("ate", (l) => l.CD_ATENDIMENTO),
      converte("at", (l) => (l.TP_SITUACAO === "A" ? 1 : l.TP_SITUACAO === "R" ? 0 : undefined)),
      codigo("k", (l) => traduzir(l.CD_DOENCA)),
      copia("d", (l) => l.DS_DOENCA),
      converte("dia", (l) => instante(l.DT_INICIO)?.slice(0, 10)),
    ],
  };
}

export function cParaA(catalogos: Catalogos): Mapeamento<RegistrosC> {
  const traduzir = tabelaDireta(catalogos, "C", "A");
  const resultado: Regra<{ val?: ValorC }>[] = [
    converte("VL_NUMERICO", ({ val }) => (val?.t === "n" ? duasCasas(Number(val.v)) : undefined)),
    copia("DS_UNIDADE", ({ val }) => val?.u),
    codigo("CD_RESULTADO", ({ val }) => (val?.t === "k" ? traduzir(val.v) : undefined)),
    copia("DS_RESULTADO", ({ val }) => (val?.t === "s" ? val.v : val?.d)),
  ];
  return {
    paciente: [
      copia("ID_PACIENTE", (e) => e.id),
      copia("NM_PACIENTE", (e) => e.pn),
      copia("NM_SOBRENOME", (e) => e.sn),
      converte("TP_SEXO", (e) => (e.sx === 1 ? "M" : e.sx === 2 ? "F" : undefined)),
      converte("DT_NASCIMENTO", (e) => e.dn && paraData(e.dn)),
      converte("NM_CIDADE", (e) => e.loc.split("/")[0]),
      converte("NM_ESTADO", (e) => e.loc.split("/")[1]),
    ],
    atendimento: [
      copia("CD_ATENDIMENTO", (e) => e.id),
      copia("ID_PACIENTE", (e) => e.pac),
      converte("TP_CARATER", (e) => Number(Object.keys(CLASSES).find((c) => CLASSES[Number(c)] === e.cls)) || undefined),
      codigo("CD_PROCEDIMENTO", (e) => traduzir(e.k)),
      copia("DS_PROCEDIMENTO", (e) => e.d),
      converte("DT_INICIO", (e) => dataHora(e.ini)),
      converte("NM_PROFISSIONAL", (e) => e.prof?.split("#")[0]),
      converte("NR_REGISTRO", (e) => e.prof?.split("#")[1] || undefined),
    ],
    exame: [
      copia("CD_EXAME", (e) => e.id),
      copia("ID_PACIENTE", (e) => e.pac),
      copia("CD_ATENDIMENTO", (e) => e.ate),
      converte("TP_SITUACAO", (e) => (e.ok === 1 ? "L" : undefined)),
      converte("TP_GRUPO", (e) => (e.cat === undefined ? undefined : GRUPOS[e.cat])),
      codigo("CD_ITEM", (e) => traduzir(e.k)),
      copia("DS_ITEM", (e) => e.d),
      converte("DT_COLETA", (e) => dataHora(e.col)),
      converte("DT_LIBERACAO", (e) => dataHora(e.lib)),
      ...resultado,
      lista("ITEM_EXAME", (e) => e.sub, [
        codigo("CD_ITEM", (s: Parte) => traduzir(s.k)),
        copia("DS_ITEM", (s: Parte) => s.d),
        ...resultado,
      ]),
    ],
    diagnostico: [
      copia("CD_DIAGNOSTICO", (e) => e.id),
      copia("ID_PACIENTE", (e) => e.pac),
      copia("CD_ATENDIMENTO", (e) => e.ate),
      converte("TP_SITUACAO", (e) => (e.at === 1 ? "A" : e.at === 0 ? "R" : undefined)),
      codigo("CD_DOENCA", (e) => traduzir(e.k)),
      copia("DS_DOENCA", (e) => e.d),
      converte("DT_INICIO", (e) => dataHora(e.dia)),
    ],
  };
}
