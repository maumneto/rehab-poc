import assert from "node:assert/strict";
import { it } from "node:test";
import { SqliteLedger } from "../src/adapters/ledger/sqlite.ts";
import { AppError } from "../src/domain.ts";

const status = (esperado: number) => (erro: unknown) => erro instanceof AppError && erro.status === esperado;

it("o banco local segue as mesmas regras dos contratos", async () => {
  const banco = new SqliteLedger(":memory:");
  const politica = { grantee: "medico", resourceTypes: ["Observation"], validFrom: 0, validUntil: 0 };
  const { policyId } = await banco.grantConsent("paciente", politica);
  await banco.grantConsent("paciente", { ...politica, grantee: "vencido", validUntil: 1 });

  assert.equal(await banco.checkAccess("paciente", "medico", "Observation"), true);
  assert.equal(await banco.checkAccess("paciente", "medico", "Condition"), false);
  assert.equal(await banco.checkAccess("paciente", "vencido", "Observation"), false);
  assert.equal(await banco.checkAccess("paciente", "paciente", "Condition"), true);
  await assert.rejects(banco.revokeConsent("outro", policyId), status(403));
  await banco.revokeConsent("paciente", policyId);
  assert.equal(await banco.checkAccess("paciente", "medico", "Observation"), false);
  await assert.rejects(banco.revokeConsent("paciente", policyId), status(409));

  const registro = { resource: "Observation/1", resourceType: "Observation", cid: "a", commitment: "b" };
  await banco.registerResource("paciente", registro);
  await assert.rejects(banco.registerResource("outro", registro), status(409));
  await assert.rejects(banco.eraseResource("outro", "Observation/1"), status(403));
  await banco.updateResource("paciente", { resource: "Observation/1", cid: "c", commitment: "d" });
  assert.equal((await banco.getResource("Observation/1"))?.version, 2);
  await banco.eraseResource("paciente", "Observation/1");
  await assert.rejects(banco.updateResource("paciente", registro), status(410));

  await banco.logAccess({ requester: "medico", patient: "paciente", target: null, action: "READ", decision: "DENY" });
  assert.equal((await banco.listEvents("paciente", 0, 10))[0]?.decision, "DENY");
  banco.close();
});
