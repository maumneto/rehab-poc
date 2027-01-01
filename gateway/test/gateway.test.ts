import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { observation, setup, users } from "./fakes.ts";

describe("autenticação (DA6)", () => {
  it("exige token válido de um usuário com conta", async () => {
    const { app, call } = setup();
    for (const url of ["/consents", "/audit", "/fhir/Observation/1", "/fhir/Observation?patient=x"]) {
      assert.equal((await call(null, "GET", url)).status, 401, url);
    }
    const as = async (token: string) =>
      (await app.inject({ url: "/consents", headers: { authorization: `Bearer ${token}` } })).statusCode;
    assert.equal(await as("invalido"), 401);
    assert.equal(await as("sub-desconhecido"), 403);
  });
});

describe("leitura", () => {
  it("segue a ordem decisão, conteúdo, auditoria e só então entrega (ADR 009)", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    await grant("medicoA");
    state.calls.length = 0;

    const { status, body, headers } = await call("medicoA", "GET", url);
    assert.equal(status, 200);
    assert.match(String(headers["content-type"]), /^application\/fhir\+json/);
    assert.deepEqual(body.code, observation().code);
    assert.deepEqual(state.calls, ["checkAccess", "storage.get", "log READ PERMIT"]);
  });

  it("não entrega o recurso se a auditoria falhar", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    await grant("medicoA");
    state.auditDown = true;

    const { status, body } = await call("medicoA", "GET", url);
    assert.equal(status, 503);
    assert.equal(body.resourceType, "OperationOutcome");
  });

  it("nega sem política, registra a tentativa e não busca o conteúdo", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    await grant("medicoA", ["Condition"]);
    state.calls.length = 0;

    assert.equal((await call("medicoA", "GET", url)).status, 403);
    assert.equal((await call("medicoB", "GET", url)).status, 403);
    assert.deepEqual(state.calls, ["checkAccess", "log READ DENY", "checkAccess", "log READ DENY"]);
  });

  it("consulta o contrato a cada requisição, sem reaproveitar decisões (DA5)", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    const { body } = await grant("medicoA");
    assert.equal((await call("medicoA", "GET", url)).status, 200);
    // Muda a política sem passar pelo gateway.
    state.policies.get(body.policyId)!.status = "REVOKED";
    assert.equal((await call("medicoA", "GET", url)).status, 403);
  });

  it("responde 404 para recurso inexistente e tipo não suportado, e 410 para eliminado", async () => {
    const { call, state, sendObservation } = setup();
    const url = await sendObservation();
    assert.equal((await call("paciente", "GET", "/fhir/Observation/nao-existe")).status, 404);
    assert.equal((await call("paciente", "GET", "/fhir/Medication/1")).status, 404);
    state.resources.get(url.slice("/fhir/".length))!.status = "ERASED";
    assert.equal((await call("paciente", "GET", url)).status, 410);
  });
});

describe("conteúdo fora da cadeia (DA4)", () => {
  it("armazena só o envelope cifrado", async () => {
    const { state, sendObservation } = setup();
    await sendObservation();
    const [content] = state.contents.values();
    const envelope = JSON.parse(Buffer.from(content!).toString());
    assert.deepEqual(Object.keys(envelope).sort(), ["alg", "ciphertext", "iv", "keyId", "tag"]);
    for (const text of ["Observation", "Patient/paciente", "cardíaca"]) {
      assert.ok(!Buffer.from(content!).includes(text));
      assert.ok(!Buffer.from(envelope.ciphertext, "base64").includes(text));
    }
  });

  it("interrompe a entrega com 409 se qualquer campo do envelope for alterado", async () => {
    const { call, state, sendObservation } = setup();
    const url = await sendObservation();
    const [[cid, original]] = [...state.contents] as [[string, Uint8Array]];
    const envelope = JSON.parse(Buffer.from(original).toString());
    const flip = (value: string) => {
      const bytes = Buffer.from(value, "base64");
      bytes[0]! ^= 1;
      return bytes.toString("base64");
    };
    const variants = {
      ciphertext: { ...envelope, ciphertext: flip(envelope.ciphertext) },
      iv: { ...envelope, iv: flip(envelope.iv) },
      tag: { ...envelope, tag: flip(envelope.tag) },
      "tag curta": { ...envelope, tag: envelope.tag.slice(0, 8) },
      alg: { ...envelope, alg: "none" },
      keyId: { ...envelope, keyId: `0x${"0".repeat(64)}` },
      vazio: {},
    };
    for (const [name, value] of Object.entries(variants)) {
      state.contents.set(cid, Buffer.from(JSON.stringify(value)));
      state.calls.length = 0;
      assert.equal((await call("paciente", "GET", url)).status, 409, name);
      assert.ok(!state.calls.includes("log READ PERMIT"), name);
    }
    state.contents.set(cid, Buffer.from("não é JSON"));
    assert.equal((await call("paciente", "GET", url)).status, 409);
  });
});

describe("correção (RF6)", () => {
  const corrected = (url: string, extra = {}) => ({
    ...observation(),
    id: url.split("/").at(-1),
    code: { text: "Valor corrigido" },
    ...extra,
  });

  it("entrega a nova versão e elimina a anterior, depois de a cadeia confirmar", async () => {
    const { call, state, sendObservation } = setup();
    const url = await sendObservation();
    const [oldCid] = state.contents.keys();
    const [oldKey] = state.keys.keys();

    const { status, body } = await call("paciente", "PUT", url, corrected(url));
    assert.equal(status, 200);
    assert.equal(body.meta.versionId, "2");
    assert.deepEqual(state.calls, [
      "validate",
      "ledger.update",
      "log WRITE PERMIT",
      "keys.destroy",
      "storage.remove",
    ]);
    assert.equal(state.contents.size, 1);
    assert.ok(!state.contents.has(oldCid!) && !state.keys.has(oldKey!));
    assert.equal((await call("paciente", "GET", url)).body.code.text, "Valor corrigido");
  });

  it("recusa quem não é o titular, registra a tentativa e não altera nada", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    await grant("medicoA");
    for (const user of ["medicoA", "sistema", "outroPaciente"] as const) {
      state.calls.length = 0;
      assert.equal((await call(user, "PUT", url, corrected(url))).status, 403, user);
      assert.deepEqual(state.calls, ["log WRITE DENY"], user);
    }
    assert.equal(state.contents.size, 1);
  });

  it("recusa id divergente, recurso inválido e troca de paciente", async () => {
    const { call, state, sendObservation } = setup();
    const url = await sendObservation();
    const put = async (extra: object) => (await call("paciente", "PUT", url, corrected(url, extra))).status;
    assert.equal(await put({ id: "outro" }), 400);
    assert.equal(await put({ status: undefined }), 422);
    assert.equal(await put({ subject: { reference: "Patient/outro" } }), 403);
    assert.equal([...state.resources.values()][0]!.version, 1);
  });
});

describe("eliminação (RF6)", () => {
  it("o contrato autoriza antes de a chave e o conteúdo serem destruídos (ADR 016)", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    await grant("medicoA");
    state.calls.length = 0;

    assert.equal((await call("paciente", "DELETE", url)).status, 204);
    assert.deepEqual(state.calls, ["ledger.erase", "log ERASE PERMIT", "keys.destroy", "storage.remove"]);
    assert.equal(state.contents.size + state.keys.size, 0);
    for (const user of ["medicoA", "paciente"] as const) {
      assert.equal((await call(user, "GET", url)).status, 410);
    }
    assert.equal((await call("paciente", "PUT", url, { ...observation(), id: url.split("/").at(-1) })).status, 410);
  });

  it("recusa quem não é o titular sem destruir nada", async () => {
    const { call, state, sendObservation, grant } = setup();
    const url = await sendObservation();
    await grant("medicoA");
    state.calls.length = 0;
    assert.equal((await call("medicoA", "DELETE", url)).status, 403);
    assert.deepEqual(state.calls, ["log ERASE DENY"]);
    assert.equal((await call("paciente", "GET", url)).status, 200);
  });

  it("se a limpeza falhar, avisa, e repetir o pedido a conclui sem novo evento", async () => {
    const { call, state, sendObservation } = setup();
    const url = await sendObservation();
    state.storageDown = true;
    const failed = await call("paciente", "DELETE", url);
    assert.equal(failed.status, 503);
    assert.match(failed.body.issue[0].diagnostics, /remoção do conteúdo antigo não terminou/);
    assert.equal(state.keys.size, 0);

    state.storageDown = false;
    const events = state.events.length;
    assert.equal((await call("paciente", "DELETE", url)).status, 204);
    assert.equal(state.contents.size, 0);
    assert.equal(state.events.length, events);
  });
});

describe("envio (RF4)", () => {
  it("valida, atribui id e registra em nome do titular, também pelo sistema externo", async () => {
    const { call, state } = setup();
    const { status, body, headers } = await call("sistema", "POST", "/fhir/Observation", {
      ...observation(),
      id: "escolhido-pelo-cliente",
    });
    assert.equal(status, 201);
    assert.notEqual(body.id, "escolhido-pelo-cliente");
    assert.equal(headers.location, `/fhir/Observation/${body.id}/_history/1`);
    assert.equal(state.resources.get(`Observation/${body.id}`)!.patient, users.paciente.address);
    const [event] = state.events;
    assert.deepEqual(
      [event!.action, event!.requester, event!.patient],
      ["WRITE", users.sistema.address, users.paciente.address],
    );
  });

  it("recusa recurso inválido com 422 e OperationOutcome, sem gravar nada", async () => {
    const { call, state } = setup();
    const { status: _, ...invalid } = observation();
    const response = await call("paciente", "POST", "/fhir/Observation", invalid);
    assert.equal(response.status, 422);
    assert.equal(response.body.resourceType, "OperationOutcome");
    assert.equal(state.contents.size + state.resources.size, 0);
  });

  it("recusa tipo trocado, titular desconhecido e quem não pode enviar", async () => {
    const { call } = setup();
    const post = async (user: "paciente" | "outroPaciente" | "medicoA", type: string, body: object) =>
      (await call(user, "POST", `/fhir/${type}`, body)).status;
    assert.equal(await post("paciente", "Condition", observation()), 400);
    assert.equal(await post("paciente", "Observation", { ...observation(), subject: undefined }), 422);
    assert.equal(
      await post("paciente", "Observation", { ...observation(), subject: { reference: "Patient/x" } }),
      422,
    );
    assert.equal(await post("outroPaciente", "Observation", observation()), 403);
    assert.equal(await post("medicoA", "Observation", observation()), 403);
  });

  it("não deixa cópia cifrada nem chave quando o contrato recusa o registro", async () => {
    const { call, state } = setup();
    const patient = { resourceType: "Patient", status: "x" };
    assert.equal((await call("paciente", "POST", "/fhir/Patient", patient)).status, 201);
    assert.equal((await call("paciente", "POST", "/fhir/Patient", patient)).status, 409);
    assert.equal(state.contents.size, 1);
    assert.equal(state.keys.size, 1);
  });

  it("avisa que a escrita valeu quando só a auditoria falha", async () => {
    const { call, state } = setup();
    state.auditDown = true;
    const { status, body } = await call("paciente", "POST", "/fhir/Observation", observation());
    assert.equal(status, 503);
    assert.match(body.issue[0].diagnostics, /confirmada na blockchain/);
  });
});

describe("busca", () => {
  it("pagina os recursos do tipo e registra um evento por recurso entregue", async () => {
    const { call, state, sendObservation, grant } = setup();
    for (let i = 0; i < 3; i++) await sendObservation();
    await grant("medicoA");
    state.events.length = 0;

    const first = await call("medicoA", "GET", "/fhir/Observation?patient=paciente&_count=2");
    assert.equal(first.body.total, 3);
    assert.equal(first.body.entry.length, 2);
    assert.equal(state.events.length, 2);
    const next = first.body.link.find((l: { relation: string }) => l.relation === "next").url;
    const second = await call("medicoA", "GET", next);
    assert.equal(second.body.entry.length, 1);
    assert.equal(second.body.link.length, 1);
  });

  it("nega sem política e registra a tentativa", async () => {
    const { call, state, sendObservation } = setup();
    await sendObservation();
    assert.equal((await call("medicoA", "GET", "/fhir/Observation?patient=paciente")).status, 403);
    assert.equal(state.events.at(-1)!.decision, "DENY");
    assert.equal((await call("medicoA", "GET", "/fhir/Observation?patient=x")).status, 404);
    assert.equal((await call("medicoA", "GET", "/fhir/Observation")).status, 400);
  });
});

describe("consentimento (RF1, RF2)", () => {
  it("concede, lista e revoga, com eventos de auditoria", async () => {
    const { call, state, grant } = setup();
    const validUntil = "2027-03-01T00:00:00.000Z";
    const granted = await grant("medicoA", ["Observation", "Condition"], { validUntil });
    assert.equal(granted.status, 201);
    assert.equal(granted.body.warning, undefined);

    const [policy] = (await call("paciente", "GET", "/consents")).body;
    assert.equal(policy.grantee, users.medicoA.reference);
    assert.equal(policy.validUntil, validUntil);

    const revoked = await call("paciente", "DELETE", `/consents/${granted.body.policyId}`);
    assert.equal(revoked.status, 200);
    assert.deepEqual(state.events.map((e) => e.action), ["GRANT", "REVOKE"]);
  });

  it("avisa quando a política não tem expiração (ADR 005)", async () => {
    const { grant } = setup();
    assert.match((await grant("medicoA")).body.warning, /sem data de expiração/);
  });

  it("recusa pedidos inválidos, inclusive campo com nome errado", async () => {
    const { call, grant } = setup();
    assert.equal((await grant("medicoA", [])).status, 400);
    assert.equal((await grant("medicoA", ["Medication"])).status, 400);
    assert.equal((await grant("medicoA", ["Observation"], { validuntil: "2027-01-01T00:00:00Z" })).status, 400);
    assert.equal((await grant("medicoA", ["Observation"], { validUntil: "amanhã" })).status, 400);
    const unknown = { grantee: "Practitioner/x", resourceTypes: ["Observation"] };
    assert.equal((await call("paciente", "POST", "/consents", unknown)).status, 422);
    const byDoctor = { grantee: users.medicoB.reference, resourceTypes: ["Observation"] };
    assert.equal((await call("medicoA", "POST", "/consents", byDoctor)).status, 403);
  });

  it("só o titular revoga, e a decisão é do contrato", async () => {
    const { call, state, grant } = setup();
    const { policyId } = (await grant("medicoA")).body;
    assert.equal((await call("outroPaciente", "DELETE", `/consents/${policyId}`)).status, 403);
    assert.equal(state.policies.get(policyId)!.status, "ACTIVE");
    assert.equal((await call("paciente", "DELETE", "/consents/123")).status, 400);
  });
});

describe("auditoria (RF3)", () => {
  it("cada usuário só consulta os eventos dos próprios dados", async () => {
    const { call, sendObservation } = setup();
    const url = await sendObservation();
    await call("medicoB", "GET", url);
    const { body } = await call("paciente", "GET", "/audit");
    assert.deepEqual(
      body.map((e: Record<string, string>) => [e.requester, e.action, e.decision]),
      [
        ["Patient/paciente", "WRITE", "PERMIT"],
        ["Practitioner/medico-b", "READ", "DENY"],
      ],
    );
    assert.deepEqual((await call("outroPaciente", "GET", "/audit")).body, []);
  });
});

describe("diretório", () => {
  it("lista quem pode receber acesso, só para usuários autenticados", async () => {
    const { app, call } = setup();
    assert.equal((await app.inject("/fhir/Practitioner")).statusCode, 401);
    const { body } = await call("paciente", "GET", "/fhir/Practitioner");
    assert.deepEqual(
      body.entry.map((e: { resource: { id: string } }) => e.resource.id),
      ["medico-a", "medico-b"],
    );
    assert.equal((await call("paciente", "GET", "/fhir/Practitioner/medico-a")).status, 200);
    assert.equal((await call("paciente", "GET", "/fhir/Practitioner/x")).status, 404);
  });

  it("não aceita escrita nem serve pacientes", async () => {
    const { call } = setup();
    const body = { resourceType: "Practitioner" };
    assert.equal((await call("paciente", "POST", "/fhir/Practitioner", body)).status, 404);
    assert.equal((await call("medicoA", "GET", "/fhir/Patient")).status, 400);
    assert.equal((await call("medicoA", "GET", "/me")).body.role, "medico");
  });
});

describe("página web", () => {
  it("é servida sem login, com política de segurança que só libera o gateway e o provedor", async () => {
    const { app } = setup();
    const page = await app.inject("/app/");
    assert.equal(page.statusCode, 200);
    const policy = String(page.headers["content-security-policy"]);
    assert.match(policy, /default-src 'none'/);
    assert.match(policy, /connect-src 'self' https:\/\/idp\.example;/);
    assert.equal((await app.inject("/")).headers.location, "/app/");
    assert.equal((await app.inject("/app/config.json")).json().clientId, "rehab-web");
  });
});

describe("operação", () => {
  it("expõe saúde e métricas sem autenticação", async () => {
    const { app } = setup();
    assert.equal((await app.inject("/health")).statusCode, 200);
    assert.match((await app.inject("/metrics")).body, /rehab_http_request_duration_seconds/);
  });
});

describe("espelho Consent (ADR 004)", () => {
  it("mostra as políticas do contrato, só ao próprio paciente e só para leitura", async () => {
    const { call, grant } = setup();
    const { body } = await grant("medicoA", ["Observation", "Condition"], { validUntil: "2030-01-01T00:00:00Z" });
    const id = body.policyId.slice(2);

    const { status, body: consent } = await call("paciente", "GET", `/fhir/Consent/${id}`);
    assert.equal(status, 200);
    assert.equal(consent.status, "active");
    assert.equal(consent.patient.reference, "Patient/paciente");
    assert.equal(consent.provision.period.end, "2030-01-01T00:00:00.000Z");
    assert.equal(consent.provision.actor[0].reference.reference, "Practitioner/medico-a");
    assert.deepEqual(consent.provision.class.map((c: { code: string }) => c.code), ["Observation", "Condition"]);

    assert.equal((await call("medicoA", "GET", `/fhir/Consent/${id}`)).status, 404);
    assert.equal((await call("medicoA", "GET", "/fhir/Consent?patient=paciente")).status, 403);
    assert.equal((await call("paciente", "POST", "/fhir/Consent", consent)).status, 404);

    await call("paciente", "DELETE", `/consents/${body.policyId}`);
    const { body: bundle } = await call("paciente", "GET", "/fhir/Consent?patient=Patient/paciente");
    assert.equal(bundle.total, 1);
    assert.equal(bundle.entry[0].resource.status, "inactive");
  });
});
