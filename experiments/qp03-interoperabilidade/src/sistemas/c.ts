// Sistema C: telemonitoramento. Eventos com campos curtos, datas ISO em UTC e valores como texto.
import type { Catalogo } from "../codigos.ts";
import type { Fatos, Valor } from "../fatos.ts";
import type { Itens } from "../medida.ts";

/** Resultado: t diz o tipo de v (n número, k código próprio, s texto). */
export interface ValorC {
  t: "n" | "k" | "s";
  v?: string;
  u?: string; // unidade
  d?: string; // descrição do código
}
export interface EventoPaciente {
  ev: "PAC";
  id: string;
  pn: string;
  sn: string;
  sx?: number; // 1 masculino, 2 feminino
  dn?: string; // AAAA-MM-DD
  loc: string; // "cidade/estado"
}
export interface EventoAtendimento {
  ev: "ATE";
  id: string;
  pac: string;
  cls?: string; // a, e, i ou t
  k?: string;
  d?: string;
  ini?: string;
  prof?: string; // "nome#registro"
}
export interface EventoExame {
  ev: "EXA";
  id: string;
  pac: string;
  ate?: string;
  ok?: number; // 1 = resultado final
  cat?: number; // posição em CATEGORIAS
  k?: string;
  d?: string;
  col?: string;
  lib?: string;
  val?: ValorC;
  sub?: ({ k?: string; d?: string } & { val?: ValorC })[];
}
export interface EventoDiagnostico {
  ev: "DIA";
  id: string;
  pac: string;
  ate?: string;
  at?: number; // 1 ativo, 0 resolvido
  k?: string;
  d?: string;
  dia?: string; // AAAA-MM-DD
}
export interface RegistrosC {
  paciente: EventoPaciente;
  atendimento: EventoAtendimento;
  exame: EventoExame;
  diagnostico: EventoDiagnostico;
}

export const CATEGORIAS = ["vital-signs", "laboratory", "survey", "social-history", "exam", "procedure"];
const CLASSES: Record<string, string> = { AMB: "a", EMER: "e", IMP: "i", VR: "t" };

export function registrarEmC(codigos: Catalogo) {
  const resultado = (valor?: Valor): ValorC | undefined => {
    if (!valor) return undefined;
    if ("numero" in valor) return { t: "n", v: String(valor.numero), u: valor.unidade };
    if ("conceito" in valor) return { t: "k", v: codigos.local(valor.conceito), d: valor.conceito.texto };
    return { t: "s", v: valor.texto };
  };
  return {
    paciente: (f: Fatos["paciente"]): EventoPaciente => ({
      ev: "PAC",
      id: f.id,
      pn: f.nome,
      sn: f.sobrenome,
      sx: f.sexo === "male" ? 1 : 2,
      dn: f.nascimento,
      loc: `${f.cidade}/${f.estado}`,
    }),
    atendimento: (f: Fatos["atendimento"]): EventoAtendimento => ({
      ev: "ATE",
      id: f.id,
      pac: f.paciente,
      cls: CLASSES[f.classe],
      k: codigos.local(f.tipo),
      d: f.tipo.texto,
      ini: f.inicio,
      prof: `${f.profissional}#${f.registro}`,
    }),
    exame: (f: Fatos["exame"]): EventoExame => ({
      ev: "EXA",
      id: f.id,
      pac: f.paciente,
      ate: f.atendimento,
      ok: 1,
      cat: CATEGORIAS.indexOf(f.categoria),
      k: codigos.local(f.codigo),
      d: f.codigo.texto,
      col: f.data,
      lib: f.liberacao,
      val: resultado(f.valor),
      sub: f.componentes.map(({ codigo, valor }) => ({
        k: codigos.local(codigo),
        d: codigo.texto,
        val: resultado(valor),
      })),
    }),
    diagnostico: (f: Fatos["diagnostico"]): EventoDiagnostico => ({
      ev: "DIA",
      id: f.id,
      pac: f.paciente,
      ate: f.atendimento,
      at: f.ativo ? 1 : 0,
      k: codigos.local(f.codigo),
      d: f.codigo.texto,
      dia: f.inicio.slice(0, 10),
    }),
  };
}

export function lerDeC(codigos: Catalogo) {
  const codigo = (local?: string) => {
    const padrao = codigos.padrao(local);
    return padrao && `${padrao.terminologia}|${padrao.codigo}`;
  };
  const resultado = (r?: ValorC) => {
    if (!r) return undefined;
    if (r.t === "n") return { numero: Number(r.v), unidade: r.u };
    if (r.t === "k") return { codigo: codigo(r.v), descricao: r.d };
    return { texto: r.v };
  };
  return {
    paciente: (e: EventoPaciente): Itens => ({
      identificador: e.id,
      nome: e.pn,
      sobrenome: e.sn,
      sexo: e.sx === 1 ? "male" : e.sx === 2 ? "female" : undefined,
      nascimento: e.dn,
      cidade: e.loc.split("/")[0],
      estado: e.loc.split("/")[1],
    }),
    atendimento: (e: EventoAtendimento): Itens => ({
      identificador: e.id,
      paciente: e.pac,
      classe: Object.keys(CLASSES).find((classe) => CLASSES[classe] === e.cls),
      tipo: codigo(e.k),
      "descrição do tipo": e.d,
      início: e.ini,
      profissional: e.prof?.split("#")[0],
      "registro do profissional": e.prof?.split("#")[1] || undefined,
    }),
    exame: (e: EventoExame): Itens => ({
      identificador: e.id,
      paciente: e.pac,
      atendimento: e.ate,
      situação: e.ok === 1 ? "final" : e.ok === undefined ? undefined : "não final",
      categoria: e.cat === undefined ? undefined : CATEGORIAS[e.cat],
      código: codigo(e.k),
      descrição: e.d,
      data: e.col,
      liberação: e.lib,
      resultado: resultado(e.val),
      componentes: e.sub?.length
        ? e.sub.map((s) => ({ item: codigo(s.k), nome: s.d, ...resultado(s.val) }))
        : undefined,
    }),
    diagnostico: (e: EventoDiagnostico): Itens => ({
      identificador: e.id,
      paciente: e.pac,
      atendimento: e.ate,
      situação: e.at === 1 ? "ativo" : e.at === 0 ? "resolvido" : undefined,
      código: codigo(e.k),
      descrição: e.d,
      início: e.dia,
    }),
  };
}
