import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionar } from "../src/selecao.js";

const entrada = (resource) => ({ fullUrl: `urn:uuid:${resource.id}`, resource });
const encontro = (id, ano, extra = {}) =>
  entrada({ resourceType: "Encounter", id, subject: { reference: "urn:uuid:p" }, period: { start: `${ano}-01-01` }, ...extra });
const exame = (id, ano, enc) =>
  entrada({
    resourceType: "Observation",
    id,
    subject: { reference: "urn:uuid:p" },
    encounter: { reference: `urn:uuid:${enc}` },
    effectiveDateTime: `${ano}-01-01`,
  });

const bundle = {
  entry: [
    entrada({ resourceType: "Patient", id: "p" }),
    encontro("antigo", 2020),
    exame("exame-antigo", 2020, "antigo"),
    encontro("novo", 2025, {
      participant: [
        { individual: { reference: "Practitioner?identifier=http://npi|999", display: "Dra. X" } },
        { individual: { reference: "urn:uuid:nao-carregado" } },
      ],
      serviceProvider: { reference: "urn:uuid:org", display: "Hospital" },
    }),
    exame("b", 2025, "novo"),
    exame("a", 2025, "novo"),
    entrada({ resourceType: "Claim", id: "c" }),
  ],
};
const ids = (selecao) => selecao.recursos.map((r) => r.id);

test("seleciona do atendimento mais recente para o mais antigo, com o atendimento antes dos exames", () => {
  assert.deepEqual(ids(selecionar(bundle)), ["novo", "a", "b", "antigo", "exame-antigo"]);
  assert.deepEqual(ids(selecionar(bundle, 2)), ["novo", "a"]);
  assert.deepEqual(ids(selecionar(bundle, 4)), ["novo", "a", "b", "antigo"]);
});

test("não depende da ordem do bundle", () => {
  const invertido = { entry: [...bundle.entry].reverse() };
  assert.deepEqual(selecionar(invertido, 3), selecionar(bundle, 3));
});

test("converte as referências e nunca deixa uma apontando para o que não foi carregado", () => {
  const { recursos } = selecionar(bundle, 2);
  const [novo, a] = recursos;
  assert.equal(a.subject.reference, "Patient/p");
  assert.equal(a.encounter.reference, "Encounter/novo");
  assert.deepEqual(novo.participant[0].individual, {
    display: "Dra. X",
    identifier: { system: "http://npi", value: "999" },
  });
  assert.deepEqual(novo.participant[1], {});
  assert.deepEqual(novo.serviceProvider, { display: "Hospital" });
  assert.doesNotMatch(JSON.stringify(recursos), /urn:uuid|\?identifier=/);
});
