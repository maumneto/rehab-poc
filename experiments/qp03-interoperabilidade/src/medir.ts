// O experimento: troca os registros nas seis direções e nas duas configurações e reúne as medidas.
import { SISTEMAS, conceitosUsados, criarCatalogos, type Sistema } from "./codigos.ts";
import { TIPOS, type Prontuario, type Tipo } from "./fatos.ts";
import type { Fhir } from "./fhir/comum.ts";
import { criarAmbiente, type Ambiente, type Regras } from "./mapeamento.ts";
import { comparar, type Comparacao } from "./medida.ts";
import { aplicar, contar, type Natureza } from "./regras.ts";
import type { Transporte } from "./rehab.ts";

export type Configuracao = "FHIR" | "ponto a ponto";

export interface Troca {
  configuracao: Configuracao;
  origem: Sistema;
  destino: Sistema;
  tipo: Tipo;
  registro: string;
  comparacoes: Comparacao[];
}
export interface Conformidade {
  origem: Sistema;
  tipo: Tipo;
  registro: string;
  /** Motivo da recusa no envio. */
  recusa?: string;
  /** Erros do recurso recebido; ausente se não houve entrega. */
  erros?: string[];
}
export interface Etapa {
  configuracao: Configuracao;
  etapa: "ligar A e B" | "acrescentar C";
  mapeamentos: number;
  regras: Record<Natureza, number>;
  tabelas: number;
  entradas: number;
}

/** Ambiente com os catálogos de códigos dos conceitos que aparecem nos dados. */
export function preparar(prontuarios: Prontuario[]) {
  const conceitos = conceitosUsados(prontuarios);
  return { ambiente: criarAmbiente(criarCatalogos(conceitos)), conceitos: conceitos.length };
}

const registrosDe = (p: Prontuario) =>
  TIPOS.flatMap((tipo) => (tipo === "paciente" ? [p.paciente] : p[tipo]).map((fatos) => ({ tipo, fatos })));

export async function trocarProntuario(ambiente: Ambiente, transporte: Transporte, prontuario: Prontuario) {
  const trocas: Troca[] = [];
  const conformidade: Conformidade[] = [];
  const fatos = registrosDe(prontuario);

  for (const origem of SISTEMAS) {
    const destinos = SISTEMAS.filter((s) => s !== origem);
    const nativos = fatos.map(({ tipo, fatos: f }) => {
      const registrar = ambiente.registrar[origem][tipo] as (f: unknown) => unknown;
      return { tipo, id: f.id, registro: registrar(f) };
    });
    const itensDe = (sistema: Sistema, tipo: Tipo, registro: unknown) => ambiente.ler[sistema][tipo](registro);
    const anotar = (configuracao: Configuracao, destino: Sistema, i: number, chegou: unknown) => {
      const { tipo, id, registro } = nativos[i]!;
      const comparacoes = comparar(
        destino,
        tipo,
        itensDe(origem, tipo, registro),
        chegou === null ? null : itensDe(destino, tipo, chegou),
      );
      trocas.push({ configuracao, origem, destino, tipo, registro: id, comparacoes });
    };

    // Linha de base: o JSON da origem vai direto ao destino.
    for (const destino of destinos) {
      const regras = ambiente.direto[`${origem}-${destino}`]!;
      nativos.forEach(({ tipo, registro }, i) => {
        const recebido = JSON.parse(JSON.stringify(registro));
        anotar("ponto a ponto", destino, i, aplicar(regras[tipo], recebido));
      });
    }

    // Com FHIR: adaptador da origem, REHAB e adaptador do destino.
    const recursos = nativos.map(({ tipo, registro }) => aplicar<unknown, Fhir>(ambiente.paraFhir[origem][tipo], registro));
    const entregas = await transporte.trocar(prontuario.paciente.id, recursos, destinos);
    for (const [i, { recusa, recebido }] of entregas.entries()) {
      const { tipo, id } = nativos[i]!;
      for (const destino of destinos) {
        const recurso = recebido[destino];
        anotar("FHIR", destino, i, recurso ? aplicar(ambiente.deFhir[destino][tipo], recurso) : null);
      }
      const entregue = recebido[destinos[0]!];
      conformidade.push({
        origem,
        tipo,
        registro: id,
        recusa,
        erros: entregue && (await transporte.errosDeConformidade(entregue)),
      });
    }
  }
  return { trocas, conformidade };
}

/** Esforço para ligar A e B e, depois, acrescentar C. */
export function medirEsforco(ambiente: Ambiente, conceitos: number): Etapa[] {
  const somar = (mapeamentos: Regras[]) => {
    const total: Record<Natureza, number> = { cópia: 0, conversão: 0, código: 0, constante: 0 };
    for (const mapeamento of mapeamentos) {
      for (const tipo of TIPOS) {
        for (const [natureza, n] of Object.entries(contar(mapeamento[tipo]))) total[natureza as Natureza] += n;
      }
    }
    return total;
  };
  const etapa = (configuracao: Configuracao, nome: Etapa["etapa"], mapeamentos: Regras[], tabelas: number): Etapa => ({
    configuracao,
    etapa: nome,
    mapeamentos: mapeamentos.length,
    regras: somar(mapeamentos),
    tabelas,
    entradas: tabelas * conceitos,
  });
  const { paraFhir, deFhir, direto } = ambiente;
  const adaptadores = (s: Sistema) => [paraFhir[s], deFhir[s]];
  const pares = (...nomes: string[]) => nomes.map((nome) => direto[nome]!);
  return [
    etapa("FHIR", "ligar A e B", [...adaptadores("A"), ...adaptadores("B")], 2),
    etapa("FHIR", "acrescentar C", adaptadores("C"), 1),
    etapa("ponto a ponto", "ligar A e B", pares("A-B", "B-A"), 1),
    etapa("ponto a ponto", "acrescentar C", pares("A-C", "C-A", "B-C", "C-B"), 2),
  ];
}
