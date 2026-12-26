import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";

const ID = ethers.id("observation-1");
const OBSERVATION = ethers.id("Observation");
const CID_1 = "bafy-versao-1";
const CID_2 = "bafy-versao-2";
const COMMITMENT_1 = ethers.id("compromisso-1");
const COMMITMENT_2 = ethers.id("compromisso-2");
const ACTIVE = 0n;
const ERASED = 1n;

describe("ResourceRegistry", () => {
  async function deploy() {
    const [patient, intruder] = await ethers.getSigners();
    const registry = await ethers.deployContract("ResourceRegistry");
    return { registry, patient, intruder };
  }

  async function deployRegistered() {
    const context = await deploy();
    await context.registry.registerResource(ID, OBSERVATION, CID_1, COMMITMENT_1);
    return context;
  }

  it("registra o recurso em nome de quem envia a transação", async () => {
    const { registry, patient } = await loadFixture(deployRegistered);
    expect([...(await registry.getResource(ID))]).to.deep.equal([
      ID,
      patient.address,
      OBSERVATION,
      CID_1,
      COMMITMENT_1,
      1n,
      ACTIVE,
    ]);
  });

  it("recusa identificador repetido e CID vazio", async () => {
    const { registry, intruder } = await loadFixture(deployRegistered);
    await expect(
      registry.connect(intruder).registerResource(ID, OBSERVATION, CID_2, COMMITMENT_2),
    ).to.be.revertedWithCustomError(registry, "ResourceAlreadyExists");
    await expect(
      registry.registerResource(ethers.id("outro"), OBSERVATION, "", COMMITMENT_1),
    ).to.be.revertedWithCustomError(registry, "EmptyCid");
    await expect(registry.updateResource(ID, "", COMMITMENT_2)).to.be.revertedWithCustomError(
      registry,
      "EmptyCid",
    );
  });

  it("correção troca CID e compromisso e incrementa a versão (RF6)", async () => {
    const { registry, patient } = await loadFixture(deployRegistered);
    await registry.updateResource(ID, CID_2, COMMITMENT_2);
    expect([...(await registry.getResource(ID))]).to.deep.equal([
      ID,
      patient.address,
      OBSERVATION,
      CID_2,
      COMMITMENT_2,
      2n,
      ACTIVE,
    ]);
  });

  it("eliminação é definitiva (RF6)", async () => {
    const { registry } = await loadFixture(deployRegistered);
    await registry.eraseResource(ID);
    expect((await registry.getResource(ID)).status).to.equal(ERASED);

    await expect(
      registry.updateResource(ID, CID_2, COMMITMENT_2),
    ).to.be.revertedWithCustomError(registry, "ResourceIsErased");
    await expect(registry.eraseResource(ID)).to.be.revertedWithCustomError(
      registry,
      "ResourceIsErased",
    );
    await expect(
      registry.registerResource(ID, OBSERVATION, CID_2, COMMITMENT_2),
    ).to.be.revertedWithCustomError(registry, "ResourceAlreadyExists");
  });

  it("só o titular corrige ou elimina", async () => {
    const { registry, intruder } = await loadFixture(deployRegistered);
    const asIntruder = registry.connect(intruder);
    await expect(
      asIntruder.updateResource(ID, CID_2, COMMITMENT_2),
    ).to.be.revertedWithCustomError(registry, "NotResourceOwner");
    await expect(asIntruder.eraseResource(ID)).to.be.revertedWithCustomError(
      registry,
      "NotResourceOwner",
    );
  });

  it("lista os recursos do paciente, inclusive os eliminados (ADR 012)", async () => {
    const { registry, patient, intruder } = await loadFixture(deployRegistered);
    const second = ethers.id("observation-2");
    const fromOther = ethers.id("observation-3");
    await registry.registerResource(second, OBSERVATION, CID_2, COMMITMENT_2);
    await registry.connect(intruder).registerResource(fromOther, OBSERVATION, CID_2, COMMITMENT_2);
    await registry.updateResource(ID, CID_2, COMMITMENT_2);
    await registry.eraseResource(second);

    expect([...(await registry.getResources(patient))]).to.deep.equal([ID, second]);
    expect([...(await registry.getResources(intruder))]).to.deep.equal([fromOther]);
  });

  it("reverte para recurso inexistente", async () => {
    const { registry } = await loadFixture(deploy);
    await expect(registry.getResource(ID)).to.be.revertedWithCustomError(
      registry,
      "ResourceNotFound",
    );
    await expect(registry.eraseResource(ID)).to.be.revertedWithCustomError(
      registry,
      "ResourceNotFound",
    );
  });
});
