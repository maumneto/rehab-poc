// Combinações, repetições e tamanho das execuções, como definidos em PROTOCOLO.md.

export const CLIENTES = [10, 50, 100, 200, 500];
export const VALIDADORES = [4, 7, 10];
export const ATRASOS = [0, 20, 50, 100];
export const REPETICOES = 5;
const SEMENTE = 2027;

export type Operacao =
  | "concessao"
  | "revogacao"
  | "auditoria"
  | "verificacao"
  | "leitura"
  | "leitura-sem-blockchain"
  | "efeito-da-revogacao";

export interface Combinacao {
  clientes: number;
  atraso: number;
}
export interface Passo extends Combinacao {
  repeticao: number; // 0 = aquecimento, descartado
  operacao: Operacao;
}

/** Transações por cliente. */
export const transacoesPorCliente = (clientes: number) => (clientes <= 100 ? 30 : 15);
export const SEGUNDOS_VERIFICACAO = 20;
export const SEGUNDOS_LEITURA = 40;
export const AMOSTRAS_EFEITO = 10;

/** Gerador com semente (mulberry32), para o sorteio da ordem ser reproduzível. */
function aleatorio(semente: number) {
  let estado = semente;
  return () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function embaralhar<T>(itens: T[], semente: number): T[] {
  const sortear = aleatorio(semente);
  const lista = [...itens];
  for (let i = lista.length - 1; i > 0; i--) {
    const j = Math.floor(sortear() * (i + 1));
    [lista[i], lista[j]] = [lista[j]!, lista[i]!];
  }
  return lista;
}

/** B1 (clientes, sem atraso) e B2 (atrasos, 100 clientes). O ponto em comum aparece uma vez. */
export const COMBINACOES: Combinacao[] = [
  ...CLIENTES.map((clientes) => ({ clientes, atraso: 0 })),
  ...ATRASOS.filter((atraso) => atraso > 0).map((atraso) => ({ clientes: 100, atraso })),
];

const passosDe = ({ clientes, atraso }: Combinacao, validadores: number): Operacao[] => [
  // A revogação usa as políticas que a concessão acabou de criar.
  "concessao",
  "revogacao",
  "auditoria",
  "verificacao",
  "leitura",
  ...(validadores === VALIDADORES[0] && atraso === 0 ? (["leitura-sem-blockchain"] as const) : []),
  ...(clientes === 100 ? (["efeito-da-revogacao"] as const) : []),
];

export function planejar(
  validadores: number,
  { combinacoes = COMBINACOES, repeticoes = REPETICOES } = {},
): Passo[] {
  const passos: Passo[] = [];
  const incluir = (repeticao: number, combinacao: Combinacao) => {
    for (const operacao of passosDe(combinacao, validadores)) passos.push({ repeticao, ...combinacao, operacao });
  };
  incluir(0, { clientes: 10, atraso: 0 });
  for (let r = 1; r <= repeticoes; r++) {
    for (const c of embaralhar(combinacoes, SEMENTE * 100 + validadores * 10 + r)) incluir(r, c);
  }
  return passos;
}

export const chaveDe = (p: Passo) => [p.repeticao, p.clientes, p.atraso, p.operacao].join("/");
