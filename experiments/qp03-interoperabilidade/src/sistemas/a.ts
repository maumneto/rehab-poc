// Sistema A: hospital. Linhas de tabelas relacionais, datas em hora de Fortaleza.
import type { Catalogo } from "../codigos.ts";
import type { Fatos, Valor } from "../fatos.ts";
import type { Itens } from "../medida.ts";

export interface LinhaPaciente {
  ID_PACIENTE: string;
  NM_PACIENTE: string;
  NM_SOBRENOME: string;
  TP_SEXO?: string; // M ou F
  DT_NASCIMENTO?: string; // DD/MM/AAAA
  TP_ESTADO_CIVIL?: number; // 1 solteiro, 2 casado, 3 divorciado, 4 viúvo
  NR_TELEFONE?: string;
  DS_LOGRADOURO?: string;
  NM_CIDADE: string;
  NM_ESTADO: string;
  CD_CEP?: string;
}
export interface LinhaAtendimento {
  CD_ATENDIMENTO: string;
  ID_PACIENTE: string;
  TP_SITUACAO?: string; // F (finalizado)
  TP_CARATER?: number; // 1 ambulatorial, 2 emergência, 3 internação, 4 virtual
  CD_PROCEDIMENTO?: string;
  DS_PROCEDIMENTO?: string;
  CD_MOTIVO?: string;
  DS_MOTIVO?: string;
  DT_INICIO?: string; // DD/MM/AAAA HH:MM:SS
  DT_FIM?: string;
  NM_PROFISSIONAL?: string;
  NR_REGISTRO?: string;
  NM_UNIDADE?: string;
}
interface ColunasDeResultado {
  VL_NUMERICO?: number; // NUMERIC(12,2)
  DS_UNIDADE?: string;
  CD_RESULTADO?: string;
  DS_RESULTADO?: string;
}
export interface LinhaExame extends ColunasDeResultado {
  CD_EXAME: string;
  ID_PACIENTE: string;
  CD_ATENDIMENTO?: string;
  TP_SITUACAO?: string; // L (liberado)
  TP_GRUPO?: string; // SV, LAB, QUE, SOC, EXF ou PRO
  CD_ITEM?: string;
  DS_ITEM?: string;
  DT_COLETA?: string;
  DT_LIBERACAO?: string;
  /** Linhas filhas, da tabela ITEM_EXAME. */
  ITEM_EXAME?: LinhaItemExame[];
}
export interface LinhaItemExame extends ColunasDeResultado {
  CD_ITEM?: string;
  DS_ITEM?: string;
}
export interface LinhaDiagnostico {
  CD_DIAGNOSTICO: string;
  ID_PACIENTE: string;
  CD_ATENDIMENTO?: string;
  TP_SITUACAO?: string; // A (ativo) ou R (resolvido)
  CD_DOENCA?: string;
  DS_DOENCA?: string;
  DT_INICIO?: string;
  DT_FIM?: string;
  DT_REGISTRO?: string;
}
export interface RegistrosA {
  paciente: LinhaPaciente;
  atendimento: LinhaAtendimento;
  exame: LinhaExame;
  diagnostico: LinhaDiagnostico;
}

const FUSO = 3 * 3600_000; // UTC-3, sem horário de verão
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const isoDe = (br: string) => br.split("/").reverse().join("-");

/** Instante para data e hora locais, sem milésimos. Se só o dia é conhecido, a coluna fica sem a hora. */
export const paraDataHora = (instante: string) => {
  if (instante.length === 10) return dataBr(instante);
  const local = new Date(Date.parse(instante) - FUSO).toISOString();
  return `${dataBr(local)} ${local.slice(11, 19)}`;
};
export const deDataHora = (dataHora: string) => {
  const [data = "", hora] = dataHora.split(" ");
  if (!hora) return isoDe(data);
  return new Date(Date.parse(`${isoDe(data)}T${hora}Z`) + FUSO).toISOString();
};
export const paraData = dataBr;
export const deData = isoDe;
export const duasCasas = (n: number) => Number(n.toFixed(2));

// --- Dados iniciais -------------------------------------------------------------------------

const CIVIL: Record<string, number> = { S: 1, M: 2, D: 3, W: 4 };
const CARATER: Record<string, number> = { AMB: 1, EMER: 2, IMP: 3, VR: 4 };
const GRUPO: Record<string, string> = {
  "vital-signs": "SV",
  laboratory: "LAB",
  survey: "QUE",
  "social-history": "SOC",
  exam: "EXF",
  procedure: "PRO",
};

export function registrarEmA(codigos: Catalogo) {
  const resultado = (valor?: Valor): ColunasDeResultado => {
    if (!valor) return {};
    if ("numero" in valor) return { VL_NUMERICO: duasCasas(valor.numero), DS_UNIDADE: valor.unidade };
    if ("conceito" in valor) return { CD_RESULTADO: codigos.local(valor.conceito), DS_RESULTADO: valor.conceito.texto };
    return { DS_RESULTADO: valor.texto };
  };
  return {
    paciente: (f: Fatos["paciente"]): LinhaPaciente => ({
      ID_PACIENTE: f.id,
      NM_PACIENTE: f.nome,
      NM_SOBRENOME: f.sobrenome,
      TP_SEXO: f.sexo === "male" ? "M" : "F",
      DT_NASCIMENTO: paraData(f.nascimento),
      TP_ESTADO_CIVIL: CIVIL[f.estadoCivil],
      NR_TELEFONE: f.telefone,
      DS_LOGRADOURO: f.logradouro,
      NM_CIDADE: f.cidade,
      NM_ESTADO: f.estado,
      CD_CEP: f.cep,
    }),
    atendimento: (f: Fatos["atendimento"]): LinhaAtendimento => ({
      CD_ATENDIMENTO: f.id,
      ID_PACIENTE: f.paciente,
      TP_SITUACAO: "F",
      TP_CARATER: CARATER[f.classe],
      CD_PROCEDIMENTO: codigos.local(f.tipo),
      DS_PROCEDIMENTO: f.tipo.texto,
      CD_MOTIVO: codigos.local(f.motivo),
      DS_MOTIVO: f.motivo?.texto,
      DT_INICIO: paraDataHora(f.inicio),
      DT_FIM: paraDataHora(f.fim),
      NM_PROFISSIONAL: f.profissional,
      NR_REGISTRO: f.registro,
      NM_UNIDADE: f.instituicao,
    }),
    exame: (f: Fatos["exame"]): LinhaExame => ({
      CD_EXAME: f.id,
      ID_PACIENTE: f.paciente,
      CD_ATENDIMENTO: f.atendimento,
      TP_SITUACAO: "L",
      TP_GRUPO: GRUPO[f.categoria],
      CD_ITEM: codigos.local(f.codigo),
      DS_ITEM: f.codigo.texto,
      DT_COLETA: paraDataHora(f.data),
      DT_LIBERACAO: paraDataHora(f.liberacao),
      ...resultado(f.valor),
      ITEM_EXAME: f.componentes.map(({ codigo, valor }) => ({
        CD_ITEM: codigos.local(codigo),
        DS_ITEM: codigo.texto,
        ...resultado(valor),
      })),
    }),
    diagnostico: (f: Fatos["diagnostico"]): LinhaDiagnostico => ({
      CD_DIAGNOSTICO: f.id,
      ID_PACIENTE: f.paciente,
      CD_ATENDIMENTO: f.atendimento,
      TP_SITUACAO: f.ativo ? "A" : "R",
      CD_DOENCA: codigos.local(f.codigo),
      DS_DOENCA: f.codigo.texto,
      DT_INICIO: paraDataHora(f.inicio),
      DT_FIM: f.fim && paraDataHora(f.fim),
      DT_REGISTRO: paraDataHora(f.registro),
    }),
  };
}

// --- Instrumento de medida ------------------------------------------------------------------

const inverso = (tabela: Record<string, string | number>, valor?: string | number) =>
  Object.keys(tabela).find((chave) => tabela[chave] === valor);

export function lerDeA(codigos: Catalogo) {
  const codigo = (local?: string) => {
    const padrao = codigos.padrao(local);
    return padrao && `${padrao.terminologia}|${padrao.codigo}`;
  };
  const instante = (dataHora?: string) => dataHora && deDataHora(dataHora);
  const resultado = (l: ColunasDeResultado) =>
    l.VL_NUMERICO !== undefined
      ? { numero: l.VL_NUMERICO, unidade: l.DS_UNIDADE }
      : l.CD_RESULTADO !== undefined
        ? { codigo: codigo(l.CD_RESULTADO), descricao: l.DS_RESULTADO }
        : l.DS_RESULTADO !== undefined
          ? { texto: l.DS_RESULTADO }
          : undefined;
  return {
    paciente: (l: LinhaPaciente): Itens => ({
      identificador: l.ID_PACIENTE,
      nome: l.NM_PACIENTE,
      sobrenome: l.NM_SOBRENOME,
      sexo: inverso({ male: "M", female: "F" }, l.TP_SEXO),
      nascimento: l.DT_NASCIMENTO && deData(l.DT_NASCIMENTO),
      "estado civil": inverso(CIVIL, l.TP_ESTADO_CIVIL),
      telefone: l.NR_TELEFONE,
      logradouro: l.DS_LOGRADOURO,
      cidade: l.NM_CIDADE,
      estado: l.NM_ESTADO,
      CEP: l.CD_CEP,
    }),
    atendimento: (l: LinhaAtendimento): Itens => ({
      identificador: l.CD_ATENDIMENTO,
      paciente: l.ID_PACIENTE,
      situação: l.TP_SITUACAO === "F" ? "encerrado" : l.TP_SITUACAO,
      classe: inverso(CARATER, l.TP_CARATER),
      tipo: codigo(l.CD_PROCEDIMENTO),
      "descrição do tipo": l.DS_PROCEDIMENTO,
      motivo: codigo(l.CD_MOTIVO),
      "descrição do motivo": l.DS_MOTIVO,
      início: instante(l.DT_INICIO),
      fim: instante(l.DT_FIM),
      profissional: l.NM_PROFISSIONAL,
      "registro do profissional": l.NR_REGISTRO,
      instituição: l.NM_UNIDADE,
    }),
    exame: (l: LinhaExame): Itens => ({
      identificador: l.CD_EXAME,
      paciente: l.ID_PACIENTE,
      atendimento: l.CD_ATENDIMENTO,
      situação: l.TP_SITUACAO === "L" ? "final" : l.TP_SITUACAO,
      categoria: inverso(GRUPO, l.TP_GRUPO),
      código: codigo(l.CD_ITEM),
      descrição: l.DS_ITEM,
      data: instante(l.DT_COLETA),
      liberação: instante(l.DT_LIBERACAO),
      resultado: resultado(l),
      componentes: l.ITEM_EXAME?.length
        ? l.ITEM_EXAME.map((i) => ({ item: codigo(i.CD_ITEM), nome: i.DS_ITEM, ...resultado(i) }))
        : undefined,
    }),
    diagnostico: (l: LinhaDiagnostico): Itens => ({
      identificador: l.CD_DIAGNOSTICO,
      paciente: l.ID_PACIENTE,
      atendimento: l.CD_ATENDIMENTO,
      situação: inverso({ ativo: "A", resolvido: "R" }, l.TP_SITUACAO),
      código: codigo(l.CD_DOENCA),
      descrição: l.DS_DOENCA,
      início: instante(l.DT_INICIO),
      fim: instante(l.DT_FIM),
      registro: instante(l.DT_REGISTRO),
    }),
  };
}
