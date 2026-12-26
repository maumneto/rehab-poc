// Teste de fumaça: percorre concessão, decisão, auditoria, revogação e eliminação nos contratos
// implantados na rede Besu. Não passa pelo gateway; os CT-01 a CT-17 completos vêm nos marcos M2 e M3.
import assert from "node:assert/strict";
import { ethers } from "hardhat";
import contas from "../../infra/generated/contas.json";
import contratos from "../../infra/generated/contratos.json";

const OBSERVATION = ethers.id("Observation");
const CONDITION = ethers.id("Condition");

async function etapa(nome: string, executar: () => Promise<void>) {
  const inicio = Date.now();
  await executar();
  console.log(`ok: ${nome} (${Date.now() - inicio} ms)`);
}

async function main() {
  const { paciente, medicoA, medicoB } = contas;
  const comoPaciente = await ethers.getSigner(paciente.address);
  const comoGateway = await ethers.getSigner(contas.gateway.address);
  const comoMedico = await ethers.getSigner(medicoA.address);

  const consent = await ethers.getContractAt("ConsentContract", contratos.ConsentContract, comoPaciente);
  const audit = await ethers.getContractAt("AuditContract", contratos.AuditContract, comoGateway);
  const registry = await ethers.getContractAt("ResourceRegistry", contratos.ResourceRegistry, comoPaciente);

  const permitido = (medico: string, tipo = OBSERVATION) =>
    consent.checkAccess(paciente.address, medico, tipo);
  const resourceId = ethers.hexlify(ethers.randomBytes(32));
  let policyId = "";

  await etapa("concessão grava a política", async () => {
    await (await consent.grantConsent(medicoA.address, [OBSERVATION], 0, 0)).wait();
    policyId = [...(await consent.getPolicies(paciente.address))].at(-1)!;
  });
  await etapa("decisão respeita destinatário e tipo", async () => {
    assert.equal(await permitido(medicoA.address), true);
    assert.equal(await permitido(medicoA.address, CONDITION), false);
    assert.equal(await permitido(medicoB.address), false);
  });
  await etapa("auditoria só aceita o gateway", async () => {
    await (await audit.logAccess(medicoA.address, paciente.address, resourceId, 0, 0)).wait();
    const eventos = await audit.getEvents(paciente.address, 0, 1000);
    assert.equal(eventos.at(-1)!.resourceId, resourceId);
    await assert.rejects(
      audit.connect(comoMedico).logAccess(medicoA.address, paciente.address, resourceId, 0, 0),
    );
  });
  await etapa("terceiro não revoga", async () => {
    await assert.rejects(consent.connect(comoMedico).revokeConsent(policyId));
    assert.equal(await permitido(medicoA.address), true);
  });
  await etapa("revogação tem efeito após a finalidade", async () => {
    await (await consent.revokeConsent(policyId)).wait();
    assert.equal(await permitido(medicoA.address), false);
  });
  await etapa("registro, correção e eliminação de recurso", async () => {
    await (await registry.registerResource(resourceId, OBSERVATION, "cid-1", ethers.id("1"))).wait();
    await (await registry.updateResource(resourceId, "cid-2", ethers.id("2"))).wait();
    await (await registry.eraseResource(resourceId)).wait();
    const registro = await registry.getResource(resourceId);
    assert.deepEqual([registro.cid, registro.version, registro.status], ["cid-2", 2n, 1n]);
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
