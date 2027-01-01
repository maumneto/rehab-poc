// Sistema B: clínica. Documentos JSON aninhados, datas em segundos desde 1970.
import type { Catalogo } from "../codigos.ts";
import type { Fatos, Valor } from "../fatos.ts";
import type { Itens } from "../medida.ts";

export interface Rotulo {
  code?: string;
  label?: string;
}
export type Resultado = { number: number; unit?: string } | { choice: Rotulo } | { text: string };

export interface PacienteB {
  uid: string;
  fullName: { given: string; family: string };
  gender?: string; // man ou woman
  born?: string; // AAAAMMDD
  lang?: string;
  contact?: { phone?: string };
  address: { street?: string; city: string; state: string; zip?: string };
}
export interface VisitaB {
  uid: string;
  patient: string;
  state?: string; // closed
  setting?: string; // office, er, inpatient ou remote
  type?: Rotulo;
  reason?: Rotulo;
  time?: { from?: number; to?: number };
  clinician?: string;
  site?: string;
}
export interface MedidaB {
  uid: string;
  patient: string;
  visit?: string;
  state?: string; // verified
  what?: Rotulo;
  at?: number;
  result?: Resultado;
  parts?: { what: Rotulo; result?: Resultado }[];
}
export interface ProblemaB {
  uid: string;
  patient: string;
  visit?: string;
  active?: boolean;
  confirmed?: boolean;
  what?: Rotulo;
  since?: number;
  until?: number;
}
export interface RegistrosB {
  paciente: PacienteB;
  atendimento: VisitaB;
  exame: MedidaB;
  diagnostico: ProblemaB;
}

export const paraSegundos = (instante: string) => Math.floor(Date.parse(instante) / 1000);
export const deSegundos = (segundos: number) => new Date(segundos * 1000).toISOString();

const LOCAL: Record<string, string> = { AMB: "office", EMER: "er", IMP: "inpatient", VR: "remote" };

export function registrarEmB(codigos: Catalogo) {
  const rotulo = (c: { terminologia: string; codigo: string; texto: string }): Rotulo => ({
    code: codigos.local(c),
    label: c.texto,
  });
  const resultado = (valor?: Valor): Resultado | undefined => {
    if (!valor) return undefined;
    if ("numero" in valor) return { number: valor.numero, unit: valor.unidade };
    if ("conceito" in valor) return { choice: rotulo(valor.conceito) };
    return { text: valor.texto };
  };
  return {
    paciente: (f: Fatos["paciente"]): PacienteB => ({
      uid: f.id,
      fullName: { given: f.nome, family: f.sobrenome },
      gender: f.sexo === "male" ? "man" : "woman",
      born: f.nascimento.replaceAll("-", ""),
      lang: f.idioma,
      contact: { phone: f.telefone },
      address: { street: f.logradouro, city: f.cidade, state: f.estado, zip: f.cep },
    }),
    atendimento: (f: Fatos["atendimento"]): VisitaB => ({
      uid: f.id,
      patient: f.paciente,
      state: "closed",
      setting: LOCAL[f.classe],
      type: rotulo(f.tipo),
      reason: f.motivo && rotulo(f.motivo),
      time: { from: paraSegundos(f.inicio), to: paraSegundos(f.fim) },
      clinician: f.profissional,
      site: f.instituicao,
    }),
    exame: (f: Fatos["exame"]): MedidaB => ({
      uid: f.id,
      patient: f.paciente,
      visit: f.atendimento,
      state: "verified",
      what: rotulo(f.codigo),
      at: paraSegundos(f.data),
      result: resultado(f.valor),
      parts: f.componentes.map(({ codigo, valor }) => ({ what: rotulo(codigo), result: resultado(valor) })),
    }),
    diagnostico: (f: Fatos["diagnostico"]): ProblemaB => ({
      uid: f.id,
      patient: f.paciente,
      visit: f.atendimento,
      active: f.ativo,
      confirmed: true,
      what: rotulo(f.codigo),
      since: paraSegundos(f.inicio),
      until: f.fim === undefined ? undefined : paraSegundos(f.fim),
    }),
  };
}

export function lerDeB(codigos: Catalogo) {
  const codigo = (rotulo?: Rotulo) => {
    const padrao = codigos.padrao(rotulo?.code);
    return padrao && `${padrao.terminologia}|${padrao.codigo}`;
  };
  const instante = (segundos?: number) => (segundos === undefined ? undefined : deSegundos(segundos));
  const resultado = (r?: Resultado) => {
    if (!r) return undefined;
    if ("number" in r) return { numero: r.number, unidade: r.unit };
    if ("choice" in r) return { codigo: codigo(r.choice), descricao: r.choice.label };
    return { texto: r.text };
  };
  return {
    paciente: (d: PacienteB): Itens => ({
      identificador: d.uid,
      nome: d.fullName.given,
      sobrenome: d.fullName.family,
      sexo: d.gender === "man" ? "male" : d.gender === "woman" ? "female" : d.gender,
      nascimento: d.born?.replace(/^(....)(..)(..)$/, "$1-$2-$3"),
      idioma: d.lang,
      telefone: d.contact?.phone,
      logradouro: d.address.street,
      cidade: d.address.city,
      estado: d.address.state,
      CEP: d.address.zip,
    }),
    atendimento: (d: VisitaB): Itens => ({
      identificador: d.uid,
      paciente: d.patient,
      situação: d.state === "closed" ? "encerrado" : d.state,
      classe: Object.keys(LOCAL).find((classe) => LOCAL[classe] === d.setting),
      tipo: codigo(d.type),
      "descrição do tipo": d.type?.label,
      motivo: codigo(d.reason),
      "descrição do motivo": d.reason?.label,
      início: instante(d.time?.from),
      fim: instante(d.time?.to),
      profissional: d.clinician,
      instituição: d.site,
    }),
    exame: (d: MedidaB): Itens => ({
      identificador: d.uid,
      paciente: d.patient,
      atendimento: d.visit,
      situação: d.state === "verified" ? "final" : d.state,
      código: codigo(d.what),
      descrição: d.what?.label,
      data: instante(d.at),
      resultado: resultado(d.result),
      componentes: d.parts?.length
        ? d.parts.map((p) => ({ item: codigo(p.what), nome: p.what.label, ...resultado(p.result) }))
        : undefined,
    }),
    diagnostico: (d: ProblemaB): Itens => ({
      identificador: d.uid,
      paciente: d.patient,
      atendimento: d.visit,
      situação: d.active === undefined ? undefined : d.active ? "ativo" : "resolvido",
      confirmação: d.confirmed === undefined ? undefined : d.confirmed ? "confirmado" : "não confirmado",
      código: codigo(d.what),
      descrição: d.what?.label,
      início: instante(d.since),
      fim: instante(d.until),
    }),
  };
}
