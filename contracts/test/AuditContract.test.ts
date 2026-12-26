import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";

const Action = { READ: 0, GRANT: 1, REVOKE: 2, WRITE: 3, ERASE: 4 };
const Decision = { PERMIT: 0, DENY: 1 };
const RESOURCE = ethers.id("recurso-1");

describe("AuditContract", () => {
  async function deploy() {
    const [gateway, gateway2, patient, doctor, otherPatient] = await ethers.getSigners();
    const audit = await ethers.deployContract("AuditContract", [
      [gateway.address, gateway2.address],
    ]);
    return { audit, gateway, gateway2, patient, doctor, otherPatient };
  }

  it("CT-07: registra acessos permitidos e negados, com solicitante, recurso e instante", async () => {
    const { audit, patient, doctor } = await loadFixture(deploy);

    const tx = await audit.logAccess(doctor, patient, RESOURCE, Action.READ, Decision.PERMIT);
    const permitAt = await time.latest();
    await expect(tx)
      .to.emit(audit, "AccessLogged")
      .withArgs(doctor.address, patient.address, RESOURCE, Action.READ, Decision.PERMIT, permitAt);
    await audit.logAccess(doctor, patient, RESOURCE, Action.READ, Decision.DENY);
    const denyAt = await time.latest();

    const events = await audit.getEvents(patient, 0, 10);
    expect(events.map((event) => [...event])).to.deep.equal([
      [doctor.address, patient.address, RESOURCE, 0n, 0n, BigInt(permitAt)],
      [doctor.address, patient.address, RESOURCE, 0n, 1n, BigInt(denyAt)],
    ]);
  });

  it("CT-08: reverte se a conta não é um gateway autorizado", async () => {
    const { audit, patient, doctor } = await loadFixture(deploy);
    for (const intruder of [patient, doctor]) {
      await expect(
        audit
          .connect(intruder)
          .logAccess(doctor, patient, RESOURCE, Action.READ, Decision.PERMIT),
      )
        .to.be.revertedWithCustomError(audit, "NotAuthorizedGateway")
        .withArgs(intruder.address);
    }
    expect(await audit.getEvents(patient, 0, 10)).to.have.length(0);
  });

  it("aceita qualquer gateway do consórcio e todas as ações", async () => {
    const { audit, gateway2, patient } = await loadFixture(deploy);
    for (const action of Object.values(Action)) {
      await audit
        .connect(gateway2)
        .logAccess(patient, patient, RESOURCE, action, Decision.PERMIT);
    }
    const events = await audit.getEvents(patient, 0, 10);
    expect(events.map((event) => Number(event.action))).to.deep.equal(Object.values(Action));
  });

  it("recusa ação ou decisão desconhecida", async () => {
    const { audit, patient, doctor } = await loadFixture(deploy);
    await expect(
      audit.logAccess(doctor, patient, RESOURCE, 5, Decision.PERMIT),
    ).to.be.revertedWithCustomError(audit, "InvalidAction");
    await expect(
      audit.logAccess(doctor, patient, RESOURCE, Action.READ, 2),
    ).to.be.revertedWithCustomError(audit, "InvalidDecision");
  });

  it("separa os eventos por paciente", async () => {
    const { audit, patient, doctor, otherPatient } = await loadFixture(deploy);
    await audit.logAccess(doctor, patient, RESOURCE, Action.READ, Decision.PERMIT);
    expect(await audit.getEvents(otherPatient, 0, 10)).to.have.length(0);
  });

  it("pagina os eventos em ordem cronológica", async () => {
    const { audit, patient, doctor } = await loadFixture(deploy);
    const ids = ["a", "b", "c", "d", "e"].map((name) => ethers.id(name));
    for (const id of ids) {
      await audit.logAccess(doctor, patient, id, Action.READ, Decision.PERMIT);
    }
    const page = async (offset: number, limit: bigint | number) =>
      (await audit.getEvents(patient, offset, limit)).map((event) => event.resourceId);

    expect(await page(0, 2)).to.deep.equal(ids.slice(0, 2));
    expect(await page(2, 2)).to.deep.equal(ids.slice(2, 4));
    expect(await page(4, 2)).to.deep.equal(ids.slice(4));
    expect(await page(5, 2)).to.deep.equal([]);
    expect(await page(0, 0)).to.deep.equal([]);
    expect(await page(1, ethers.MaxUint256)).to.deep.equal(ids.slice(1));
  });

  it("não pode ser implantado sem gateways ou com endereço nulo", async () => {
    const factory = await ethers.getContractFactory("AuditContract");
    await expect(factory.deploy([])).to.be.revertedWithCustomError(factory, "NoGateways");
    await expect(factory.deploy([ethers.ZeroAddress])).to.be.revertedWithCustomError(
      factory,
      "InvalidGateway",
    );
  });
});
