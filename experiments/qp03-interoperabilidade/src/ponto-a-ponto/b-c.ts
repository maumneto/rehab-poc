// Linha de base: mapeamentos diretos entre a clínica (B) e o telemonitoramento (C).
import { tabelaDireta, type Catalogos } from "../codigos.ts";
import type { Mapeamento, RegistrosB, RegistrosC } from "../mapeamento.ts";
import { codigo, constante, converte, copia, lista, type Regra } from "../regras.ts";
import { deSegundos, paraSegundos, type Resultado, type Rotulo } from "../sistemas/b.ts";
import type { ValorC } from "../sistemas/c.ts";

const instante = (s?: number) => (s === undefined ? undefined : deSegundos(s));
const segundos = (iso?: string) => (iso === undefined ? undefined : paraSegundos(iso));
const CLASSES: Record<string, string> = { office: "a", er: "e", inpatient: "i", remote: "t" };
type ParteB = { what: Rotulo; result?: Resultado };
type ParteC = { k?: string; d?: string; val?: ValorC };

export function bParaC(catalogos: Catalogos): Mapeamento<RegistrosB> {
  const traduzir = tabelaDireta(catalogos, "B", "C");
  const resultado: Regra<{ result?: Resultado }>[] = [
    converte("val.t", ({ result: r }) => r && ("number" in r ? "n" : "choice" in r ? "k" : "s")),
    codigo("val.v", ({ result: r }) =>
      r && ("number" in r ? String(r.number) : "choice" in r ? traduzir(r.choice.code) : r.text),
    ),
    copia("val.u", ({ result: r }) => (r && "number" in r ? r.unit : undefined)),
    copia("val.d", ({ result: r }) => (r && "choice" in r ? r.choice.label : undefined)),
  ];
  return {
    paciente: [
      constante("ev", "PAC"),
      copia("id", (d) => d.uid),
      copia("pn", (d) => d.fullName.given),
      copia("sn", (d) => d.fullName.family),
      converte("sx", (d) => (d.gender === "man" ? 1 : d.gender === "woman" ? 2 : undefined)),
      converte("dn", (d) => d.born?.replace(/^(....)(..)(..)$/, "$1-$2-$3")),
      converte("loc", (d) => `${d.address.city}/${d.address.state}`),
    ],
    atendimento: [
      constante("ev", "ATE"),
      copia("id", (d) => d.uid),
      copia("pac", (d) => d.patient),
      converte("cls", (d) => d.setting && CLASSES[d.setting]),
      codigo("k", (d) => traduzir(d.type?.code)),
      copia("d", (d) => d.type?.label),
      converte("ini", (d) => instante(d.time?.from)),
      converte("prof", (d) => d.clinician && `${d.clinician}#`), // B não guarda o registro
    ],
    exame: [
      constante("ev", "EXA"),
      copia("id", (d) => d.uid),
      copia("pac", (d) => d.patient),
      copia("ate", (d) => d.visit),
      converte("ok", (d) => (d.state === "verified" ? 1 : undefined)),
      codigo("k", (d) => traduzir(d.what?.code)),
      copia("d", (d) => d.what?.label),
      converte("col", (d) => instante(d.at)),
      ...resultado,
      lista("sub", (d) => d.parts, [
        codigo("k", (p: ParteB) => traduzir(p.what.code)),
        copia("d", (p: ParteB) => p.what.label),
        ...resultado,
      ]),
    ],
    diagnostico: [
      constante("ev", "DIA"),
      copia("id", (d) => d.uid),
      copia("pac", (d) => d.patient),
      copia("ate", (d) => d.visit),
      converte("at", (d) => (d.active === undefined ? undefined : d.active ? 1 : 0)),
      codigo("k", (d) => traduzir(d.what?.code)),
      copia("d", (d) => d.what?.label),
      converte("dia", (d) => instante(d.since)?.slice(0, 10)),
    ],
  };
}

export function cParaB(catalogos: Catalogos): Mapeamento<RegistrosC> {
  const traduzir = tabelaDireta(catalogos, "C", "B");
  const resultado: Regra<{ val?: ValorC }>[] = [
    converte("result.number", ({ val }) => (val?.t === "n" ? Number(val.v) : undefined)),
    copia("result.unit", ({ val }) => val?.u),
    codigo("result.choice.code", ({ val }) => (val?.t === "k" ? traduzir(val.v) : undefined)),
    copia("result.choice.label", ({ val }) => val?.d),
    copia("result.text", ({ val }) => (val?.t === "s" ? val.v : undefined)),
  ];
  return {
    paciente: [
      copia("uid", (e) => e.id),
      copia("fullName.given", (e) => e.pn),
      copia("fullName.family", (e) => e.sn),
      converte("gender", (e) => (e.sx === 1 ? "man" : e.sx === 2 ? "woman" : undefined)),
      converte("born", (e) => e.dn?.replaceAll("-", "")),
      converte("address.city", (e) => e.loc.split("/")[0]),
      converte("address.state", (e) => e.loc.split("/")[1]),
    ],
    atendimento: [
      copia("uid", (e) => e.id),
      copia("patient", (e) => e.pac),
      converte("setting", (e) => Object.keys(CLASSES).find((local) => CLASSES[local] === e.cls)),
      codigo("type.code", (e) => traduzir(e.k)),
      copia("type.label", (e) => e.d),
      converte("time.from", (e) => segundos(e.ini)),
      converte("clinician", (e) => e.prof?.split("#")[0]),
    ],
    exame: [
      copia("uid", (e) => e.id),
      copia("patient", (e) => e.pac),
      copia("visit", (e) => e.ate),
      converte("state", (e) => (e.ok === 1 ? "verified" : undefined)),
      codigo("what.code", (e) => traduzir(e.k)),
      copia("what.label", (e) => e.d),
      converte("at", (e) => segundos(e.col)),
      ...resultado,
      lista("parts", (e) => e.sub, [
        codigo("what.code", (s: ParteC) => traduzir(s.k)),
        copia("what.label", (s: ParteC) => s.d),
        ...resultado,
      ]),
    ],
    diagnostico: [
      copia("uid", (e) => e.id),
      copia("patient", (e) => e.pac),
      copia("visit", (e) => e.ate),
      converte("active", (e) => (e.at === undefined ? undefined : e.at === 1)),
      codigo("what.code", (e) => traduzir(e.k)),
      copia("what.label", (e) => e.d),
      converte("since", (e) => segundos(e.dia)),
    ],
  };
}
