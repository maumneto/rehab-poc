// Códigos próprios de cada sistema para os conceitos clínicos, e as tabelas que os traduzem.
import type { Conceito, Prontuario, Valor } from "./fatos.ts";

export type Sistema = "A" | "B" | "C";
export const SISTEMAS: Sistema[] = ["A", "B", "C"];

const chave = ({ terminologia, codigo }: { terminologia: string; codigo: string }) => `${terminologia}|${codigo}`;

export function conceitosUsados(prontuarios: Prontuario[]): Conceito[] {
  const todos = new Map<string, Conceito>();
  const incluir = (conceito?: Conceito) => conceito && todos.set(chave(conceito), conceito);
  const incluirValor = (valor?: Valor) => valor && "conceito" in valor && incluir(valor.conceito);
  for (const { atendimento, exame, diagnostico } of prontuarios) {
    for (const { tipo, motivo } of atendimento) [tipo, motivo].forEach(incluir);
    for (const { codigo, valor, componentes } of exame) {
      for (const parte of [{ codigo, valor }, ...componentes]) {
        incluir(parte.codigo);
        incluirValor(parte.valor);
      }
    }
    for (const { codigo } of diagnostico) incluir(codigo);
  }
  return [...todos].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, conceito]) => conceito);
}

function mnemonicos(conceitos: Conceito[]): string[] {
  const usados = new Map<string, number>();
  return conceitos.map(({ texto }) => {
    const base = texto.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24);
    const vezes = (usados.get(base) ?? 0) + 1;
    usados.set(base, vezes);
    return vezes === 1 ? base : `${base}~${vezes}`;
  });
}

/** Catálogo de um sistema: código próprio de cada conceito, nos dois sentidos. */
export class Catalogo {
  private readonly locais = new Map<string, string>();
  private readonly padroes = new Map<string, Conceito>();

  constructor(pares: [Conceito, string][]) {
    for (const [conceito, local] of pares) {
      this.locais.set(chave(conceito), local);
      this.padroes.set(local, conceito);
    }
  }
  get tamanho() {
    return this.padroes.size;
  }
  /** Código padrão para código próprio. */
  local(conceito?: { terminologia: string; codigo: string }) {
    return conceito && this.locais.get(chave(conceito));
  }
  /** Código próprio para código padrão. */
  padrao(local?: string) {
    return local === undefined ? undefined : this.padroes.get(local);
  }
}

export type Catalogos = Record<Sistema, Catalogo>;

export function criarCatalogos(conceitos: Conceito[]): Catalogos {
  const nomes = mnemonicos(conceitos);
  const total = conceitos.length;
  return {
    A: new Catalogo(conceitos.map((c, i) => [c, String(100001 + i)])),
    B: new Catalogo(conceitos.map((c, i) => [c, nomes[i]!])),
    C: new Catalogo(conceitos.map((c, i) => [c, `k${total - i}`])),
  };
}

/** Tabela ponto a ponto entre os códigos próprios de dois sistemas. */
export function tabelaDireta(catalogos: Catalogos, de: Sistema, para: Sistema) {
  return (codigo?: string) => catalogos[para].local(catalogos[de].padrao(codigo));
}
