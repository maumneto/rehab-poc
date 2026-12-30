import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { SISTEMAS } from "../src/codigos.ts";
import type { Conceito, Prontuario } from "../src/fatos.ts";
import { medirEsforco, preparar, trocarProntuario, type Troca } from "../src/medir.ts";
import { abrirParcial } from "../src/parcial.ts";
import type { Regra } from "../src/regras.ts";
import { semRede, type Transporte } from "../src/rehab.ts";
import { deDataHora, paraDataHora } from "../src/sistemas/a.ts";

const loinc = (codigo: string, texto: string): Conceito => ({ terminologia: "http://loinc.org", codigo, texto });
const snomed = (codigo: string, texto: string): Conceito => ({ terminologia: "http://snomed.info/sct", codigo, texto });

const exame = {
  id: "e1", paciente: "p1", atendimento: "a1", categoria: "laboratory", codigo: loinc("1", "Glicose"),
  data: "2026-03-01T01:30:00.000Z", liberacao: "2026-03-01T01:30:00.391Z", componentes: [],
};
// Um registro de cada tipo e um exame de cada forma de resultado. 01:30 UTC ainda é o dia anterior
// em Fortaleza, o que exercita a mudança de data.
const prontuario: Prontuario = {
  paciente: {
    id: "p1", nome: "Ana", sobrenome: "Souza", sexo: "female", nascimento: "1980-02-01", estadoCivil: "M",
    telefone: "555", logradouro: "Rua A, 1", cidade: "Fortaleza", estado: "Ceará", cep: "60000", idioma: "pt",
  },
  atendimento: [{
    id: "a1", paciente: "p1", classe: "EMER", tipo: snomed("10", "Consulta"), inicio: "2026-03-01T01:00:00.000Z",
    fim: "2026-03-01T02:00:00.000Z", motivo: snomed("11", "Dor"), profissional: "Dr. X", registro: "123", instituicao: "Hospital Y",
  }],
  exame: [
    { ...exame, valor: { numero: 98.456, unidade: "mg/dL" } },
    { ...exame, id: "e2", valor: { conceito: snomed("12", "Positivo") } },
    { ...exame, id: "e3", valor: { texto: "livre" } },
    { ...exame, id: "e4", componentes: [
      { codigo: loinc("2", "Sistólica"), valor: { numero: 120, unidade: "mm[Hg]" } },
      { codigo: loinc("3", "Situação"), valor: { conceito: snomed("12", "Positivo") } },
      { codigo: loinc("4", "Endereço"), valor: { texto: "Rua B" } },
    ] },
  ],
  diagnostico: [
    { id: "d1", paciente: "p1", atendimento: "a1", ativo: true, codigo: snomed("11", "Dor"), inicio: "2026-03-01T01:00:00.000Z", registro: "2026-03-01T01:00:00.000Z" },
    { id: "d2", paciente: "p1", atendimento: "a1", ativo: false, codigo: snomed("11", "Dor"), inicio: "2026-03-01T01:00:00.000Z", fim: "2026-03-02T01:00:00.000Z", registro: "2026-03-01T01:00:00.000Z" },
  ],
};

const chaves = (trocas: Troca[], resultado: string) =>
  trocas.flatMap((t) =>
    t.comparacoes.filter((c) => c.resultado === resultado).map((c) => `${t.configuracao} ${t.origem}-${t.destino} ${t.tipo}.${c.item}`),
  );

describe("mapeamentos", () => {
  it("não perdem no caminho nem inventam informação, nas duas configurações", async () => {
    const { ambiente } = preparar([prontuario]);
    const { trocas } = await trocarProntuario(ambiente, semRede, prontuario);
    assert.equal(trocas.length, 8 * 6 * 2); // registros, direções e configurações
    assert.deepEqual(chaves(trocas, "perdido no caminho"), []);
    assert.deepEqual(chaves(trocas, "acrescentado"), []);
    assert.ok(chaves(trocas, "sem campo no destino").includes("FHIR A-C paciente.telefone"));
    assert.ok(chaves(trocas, "precisão diferente").includes("ponto a ponto B-A exame.resultado"));
  });

  it("o hospital registra data e hora de Fortaleza", () => {
    assert.equal(paraDataHora("2026-03-01T01:30:00.000Z"), "28/02/2026 22:30:00");
    assert.equal(deDataHora("28/02/2026 22:30:00"), "2026-03-01T01:30:00.000Z");
    assert.equal(paraDataHora("2026-03-01"), "01/03/2026");
  });
});

describe("instrumento de medida", () => {
  /** Todas as regras de campo de um mapeamento, inclusive as de listas. */
  const campos = (regras: Regra<any>[]): Extract<Regra<any>, { natureza: string }>[] =>
    regras.flatMap((r) => ("regras" in r ? campos(r.regras) : [r]));

  it("acusa toda regra da linha de base que deixe de funcionar", async () => {
    const base = preparar([prontuario]).ambiente;
    for (const [par, mapeamento] of Object.entries(base.direto)) {
      for (const [tipo, regras] of Object.entries(mapeamento)) {
        for (const regra of campos(regras)) {
          if (regra.natureza === "constante") continue; // tipo do evento, sem informação do registro
          const original = regra.valor;
          regra.valor = () => undefined;
          // Sem um campo obrigatório, o leitor do destino pode falhar: também é uma acusação.
          const acusou = await trocarProntuario(base, semRede, prontuario).then(
            ({ trocas }) => chaves(trocas, "perdido no caminho").some((c) => c.startsWith(`ponto a ponto ${par} ${tipo}.`)),
            () => true,
          );
          regra.valor = original;
          assert.ok(acusou, `${par} ${tipo} ${regra.destino}`);
        }
      }
    }
  });

  it("acusa toda regra de saída do FHIR que deixe de funcionar, menos as que nenhuma troca usa", async () => {
    const base = preparar([prontuario]).ambiente;
    const semUso: string[] = [];
    for (const sistema of SISTEMAS) {
      for (const [tipo, regras] of Object.entries(base.deFhir[sistema])) {
        for (const regra of campos(regras)) {
          if (regra.natureza === "constante") continue;
          const original = regra.valor;
          regra.valor = () => undefined;
          const acusou = await trocarProntuario(base, semRede, prontuario).then(
            ({ trocas }) => chaves(trocas, "perdido no caminho").some((c) => c.includes(`-${sistema} ${tipo}.`)),
            () => true,
          );
          regra.valor = original;
          if (!acusou) semUso.push(`${sistema} ${tipo} ${regra.destino}`);
        }
      }
    }
    // Campos que só um sistema guarda: ninguém os envia a ele (PROTOCOLO.md, regra 1).
    assert.deepEqual(semUso, [
      "A paciente TP_ESTADO_CIVIL",
      "A diagnostico DT_REGISTRO",
      "B paciente lang",
      "B diagnostico confirmed",
    ]);
  });

  it("acusa um valor trocado e um registro recusado", async () => {
    const { ambiente } = preparar([prontuario]);
    const defeituoso: Transporte = {
      ...semRede,
      trocar: async (paciente, recursos, destinos) =>
        (await semRede.trocar(paciente, recursos, destinos)).map((entrega, i) => {
          if (i === 1) return { recusa: "teste", recebido: {} };
          for (const recurso of Object.values(entrega.recebido)) {
            if (recurso.valueQuantity) recurso.valueQuantity.value += 1;
          }
          return entrega;
        }),
    };
    const { trocas, conformidade } = await trocarProntuario(ambiente, defeituoso, prontuario);
    const perdidos = chaves(trocas, "perdido no caminho");
    assert.ok(perdidos.includes("FHIR A-B exame.resultado"));
    assert.ok(perdidos.includes("FHIR A-B atendimento.identificador"));
    assert.ok(perdidos.every((c) => c.startsWith("FHIR")));
    assert.equal(conformidade.filter((c) => c.recusa).length, 3);
  });
});

describe("medição interrompida", () => {
  it("continua de onde parou, mas não mistura condições diferentes", () => {
    const arquivo = path.join(mkdtempSync(path.join(os.tmpdir(), "qp03-")), "parcial.ndjson");
    abrirParcial<number>(arquivo, "x").anotar("p1", 1);
    appendFileSync(arquivo, '["p2",'); // interrompida no meio da gravação
    const retomada = abrirParcial<number>(arquivo, "x");
    assert.deepEqual([...retomada.prontos], [["p1", 1]]);
    retomada.anotar("p2", 2);
    assert.equal(abrirParcial<number>(arquivo, "x").prontos.size, 2);
    assert.equal(abrirParcial<number>(arquivo, "outro código").prontos.size, 0);
  });
});

describe("esforço", () => {
  it("segue 2N com FHIR e N(N-1) ponto a ponto", () => {
    const { ambiente, conceitos } = preparar([prontuario]);
    const mapeamentos = medirEsforco(ambiente, conceitos).map((e) => e.mapeamentos);
    assert.deepEqual(mapeamentos, [4, 2, 2, 4]);
  });
});
