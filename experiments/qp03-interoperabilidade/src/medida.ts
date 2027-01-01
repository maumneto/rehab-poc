// Instrumento da métrica 1: compara, item a item, a origem com o que chegou ao destino.
// Não usa os mapeamentos: lê cada sistema pelos seus próprios leitores.
import { isDeepStrictEqual } from "node:util";
import type { Sistema } from "./codigos.ts";
import type { Tipo } from "./fatos.ts";
import { duasCasas } from "./sistemas/a.ts";

/** Itens de informação de um registro, em forma comum. Ausente = undefined. */
export type Itens = Record<string, unknown>;

export type Resultado = "preservado" | "sem campo no destino" | "precisão diferente" | "perdido no caminho";
export interface Comparacao {
  item: string;
  resultado: Resultado | "acrescentado";
}

const semMilesimos = (v: unknown) => `${String(v).slice(0, 19)}.000Z`;
const soODia = (v: unknown) => String(v).slice(0, 10);
const comDuasCasas = (v: any): unknown => {
  if (Array.isArray(v)) return v.map(comDuasCasas);
  return typeof v.numero === "number" ? { ...v, numero: duasCasas(v.numero) } : v;
};

/** B só guarda instantes: quando a origem conhece apenas o dia, registra 00:00 UTC. */
const comHora = (v: unknown) => (String(v).length === 10 ? `${v}T00:00:00.000Z` : v);

/** O que cada sistema guarda (PROTOCOLO.md). Uma função indica precisão diferente. */
type Capacidade = true | ((valor: unknown) => unknown);
const todos = (...itens: string[]): Record<string, Capacidade> =>
  Object.fromEntries(itens.map((item) => [item, true as const]));

const PACIENTE = todos("identificador", "nome", "sobrenome", "sexo", "nascimento", "cidade", "estado");
const CONTATO = todos("telefone", "logradouro", "CEP");
const ATENDIMENTO = todos("identificador", "paciente", "classe", "tipo", "descrição do tipo", "início", "profissional");
const ENCERRAMENTO = todos("situação", "fim", "motivo", "descrição do motivo", "instituição");
const EXAME = todos("identificador", "paciente", "atendimento", "situação", "código", "descrição", "data", "resultado", "componentes");
const DIAGNOSTICO = todos("identificador", "paciente", "atendimento", "situação", "código", "descrição", "início");

export const GUARDA: Record<Sistema, Record<Tipo, Record<string, Capacidade>>> = {
  A: {
    paciente: { ...PACIENTE, ...CONTATO, ...todos("estado civil") },
    atendimento: { ...ATENDIMENTO, ...ENCERRAMENTO, ...todos("registro do profissional") },
    exame: { ...EXAME, ...todos("categoria"), resultado: comDuasCasas, componentes: comDuasCasas, liberação: semMilesimos },
    diagnostico: { ...DIAGNOSTICO, ...todos("fim", "registro") },
  },
  B: {
    paciente: { ...PACIENTE, ...CONTATO, ...todos("idioma") },
    atendimento: { ...ATENDIMENTO, ...ENCERRAMENTO },
    exame: EXAME,
    diagnostico: { ...DIAGNOSTICO, ...todos("fim", "confirmação"), início: comHora },
  },
  C: {
    paciente: PACIENTE,
    atendimento: { ...ATENDIMENTO, ...todos("registro do profissional") },
    exame: { ...EXAME, ...todos("categoria", "liberação") },
    diagnostico: { ...DIAGNOSTICO, início: soODia },
  },
};

const definidos = (itens: Itens) => Object.keys(itens).filter((item) => itens[item] !== undefined);

/** `chegou` é null quando o registro inteiro não foi entregue. */
export function comparar(destino: Sistema, tipo: Tipo, origem: Itens, chegou: Itens | null): Comparacao[] {
  const guarda = GUARDA[destino][tipo];
  const resultados: Comparacao[] = definidos(origem).map((item) => {
    const capacidade = guarda[item];
    if (!capacidade) return { item, resultado: "sem campo no destino" };
    const obtido = chegou?.[item];
    if (isDeepStrictEqual(obtido, origem[item])) return { item, resultado: "preservado" };
    const possivel = capacidade === true ? origem[item] : capacidade(origem[item]);
    return { item, resultado: isDeepStrictEqual(obtido, possivel) ? "precisão diferente" : "perdido no caminho" };
  });
  const extras = chegou ? definidos(chegou).filter((item) => origem[item] === undefined) : [];
  return [...resultados, ...extras.map((item) => ({ item, resultado: "acrescentado" as const }))];
}
