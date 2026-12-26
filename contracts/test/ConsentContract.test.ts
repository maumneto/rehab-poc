import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";

const OBSERVATION = ethers.id("Observation");
const CONDITION = ethers.id("Condition");
const ACTIVE = 0n;
const REVOKED = 1n;

describe("ConsentContract", () => {
  async function deploy() {
    const [patient, doctorA, doctorB, otherPatient] = await ethers.getSigners();
    const consent = await ethers.deployContract("ConsentContract");
    const now = await time.latest();

    async function grant({
      from = patient,
      to = doctorA.address,
      types = [OBSERVATION],
      validFrom = now,
      validUntil = now + 3600,
    } = {}) {
      const tx = await consent.connect(from).grantConsent(to, types, validFrom, validUntil);
      await tx.wait();
      const ids = await consent.getPolicies(from.address);
      return { tx, policyId: ids[ids.length - 1] };
    }

    // Avalia no instante do último bloco, como faz um nó Besu.
    const check = (grantee: string, type = OBSERVATION, owner = patient.address) =>
      consent.checkAccess(owner, grantee, type, { blockTag: "latest" });

    return { consent, patient, doctorA, doctorB, otherPatient, now, grant, check };
  }

  describe("concessão (RF1)", () => {
    it("CT-01: permite o tipo concedido ao destinatário", async () => {
      const { doctorA, grant, check } = await loadFixture(deploy);
      expect(await check(doctorA.address)).to.equal(false);
      await grant();
      expect(await check(doctorA.address)).to.equal(true);
    });

    it("CT-02: nega um tipo de recurso fora do escopo", async () => {
      const { doctorA, grant, check } = await loadFixture(deploy);
      await grant();
      expect(await check(doctorA.address, CONDITION)).to.equal(false);
    });

    it("CT-03: nega um destinatário sem política", async () => {
      const { doctorB, grant, check } = await loadFixture(deploy);
      await grant();
      expect(await check(doctorB.address)).to.equal(false);
    });

    it("não estende a política aos dados de outro paciente", async () => {
      const { doctorA, otherPatient, grant, check } = await loadFixture(deploy);
      await grant();
      expect(await check(doctorA.address, OBSERVATION, otherPatient.address)).to.equal(false);
    });

    it("o titular sempre acessa os próprios dados, sem política (ADR 012)", async () => {
      const { patient, check } = await loadFixture(deploy);
      expect(await check(patient.address)).to.equal(true);
    });

    it("aceita vários tipos na mesma política", async () => {
      const { doctorA, grant, check } = await loadFixture(deploy);
      await grant({ types: [OBSERVATION, CONDITION] });
      expect(await check(doctorA.address, OBSERVATION)).to.equal(true);
      expect(await check(doctorA.address, CONDITION)).to.equal(true);
    });

    it("emite ConsentGranted e guarda a política", async () => {
      const { consent, patient, doctorA, now, grant } = await loadFixture(deploy);
      const { tx, policyId } = await grant({ types: [OBSERVATION, CONDITION] });
      await expect(tx)
        .to.emit(consent, "ConsentGranted")
        .withArgs(policyId, patient.address, doctorA.address);

      const policy = await consent.getPolicy(policyId);
      expect(policy.policyId).to.equal(policyId);
      expect(policy.patient).to.equal(patient.address);
      expect(policy.grantee).to.equal(doctorA.address);
      expect([...policy.resourceTypes]).to.deep.equal([OBSERVATION, CONDITION]);
      expect(policy.validFrom).to.equal(now);
      expect(policy.validUntil).to.equal(now + 3600);
      expect(policy.status).to.equal(ACTIVE);
      expect(policy.createdAt).to.equal(await time.latest());
      expect(policy.revokedAt).to.equal(0);
    });

    it("gera identificadores distintos para concessões iguais", async () => {
      const { consent, patient, grant } = await loadFixture(deploy);
      const first = await grant();
      const second = await grant();
      expect(first.policyId).to.not.equal(second.policyId);
      expect([...(await consent.getPolicies(patient.address))]).to.deep.equal([
        first.policyId,
        second.policyId,
      ]);
    });

    it("recusa parâmetros inválidos", async () => {
      const { consent, now, grant } = await loadFixture(deploy);
      await expect(grant({ to: ethers.ZeroAddress })).to.be.revertedWithCustomError(
        consent,
        "InvalidGrantee",
      );
      await expect(grant({ types: [] })).to.be.revertedWithCustomError(
        consent,
        "EmptyResourceTypes",
      );
      await expect(
        grant({ validFrom: now + 10, validUntil: now + 9 }),
      ).to.be.revertedWithCustomError(consent, "InvalidValidity");
    });
  });

  describe("validade", () => {
    it("CT-04: vale de validFrom a validUntil, inclusive, e nega fora disso", async () => {
      const { doctorA, now, grant, check } = await loadFixture(deploy);
      const validFrom = now + 100;
      const validUntil = now + 200;
      await grant({ validFrom, validUntil });

      await time.increaseTo(validFrom - 1);
      expect(await check(doctorA.address)).to.equal(false);
      await time.increaseTo(validFrom);
      expect(await check(doctorA.address)).to.equal(true);
      await time.increaseTo(validUntil);
      expect(await check(doctorA.address)).to.equal(true);
      await time.increaseTo(validUntil + 1);
      expect(await check(doctorA.address)).to.equal(false);
    });

    it("CT-04: nega uma política criada já expirada", async () => {
      const { doctorA, now, grant, check } = await loadFixture(deploy);
      await grant({ validFrom: now - 200, validUntil: now - 100 });
      expect(await check(doctorA.address)).to.equal(false);
    });

    it("validUntil = 0 não expira, mas pode ser revogada (ADR 005)", async () => {
      const { consent, doctorA, now, grant, check } = await loadFixture(deploy);
      const { policyId } = await grant({ validUntil: 0 });
      await time.increaseTo(now + 10 * 365 * 24 * 3600);
      expect(await check(doctorA.address)).to.equal(true);
      await consent.revokeConsent(policyId);
      expect(await check(doctorA.address)).to.equal(false);
    });
  });

  describe("revogação (RF2)", () => {
    it("CT-05: nega o acesso a partir do bloco da revogação e preserva a política", async () => {
      const { consent, patient, doctorA, grant, check } = await loadFixture(deploy);
      const { policyId } = await grant();
      await expect(consent.revokeConsent(policyId))
        .to.emit(consent, "ConsentRevoked")
        .withArgs(policyId, patient.address);

      expect(await check(doctorA.address)).to.equal(false);
      const policy = await consent.getPolicy(policyId);
      expect(policy.status).to.equal(REVOKED);
      expect(policy.revokedAt).to.equal(await time.latest());
      expect([...(await consent.getPolicies(patient.address))]).to.deep.equal([policyId]);
    });

    it("CT-06: reverte se quem revoga não é o titular", async () => {
      const { consent, doctorA, otherPatient, grant, check } = await loadFixture(deploy);
      const { policyId } = await grant();
      for (const intruder of [doctorA, otherPatient]) {
        await expect(consent.connect(intruder).revokeConsent(policyId))
          .to.be.revertedWithCustomError(consent, "NotPolicyOwner")
          .withArgs(policyId, intruder.address);
      }
      expect(await check(doctorA.address)).to.equal(true);
    });

    it("revogar uma política não afeta outra ainda ativa", async () => {
      const { consent, doctorA, grant, check } = await loadFixture(deploy);
      const first = await grant();
      await grant();
      await consent.revokeConsent(first.policyId);
      expect(await check(doctorA.address)).to.equal(true);
    });

    it("permite conceder de novo depois de revogar", async () => {
      const { consent, doctorA, grant, check } = await loadFixture(deploy);
      const { policyId } = await grant();
      await consent.revokeConsent(policyId);
      await grant();
      expect(await check(doctorA.address)).to.equal(true);
    });

    it("reverte ao revogar duas vezes ou uma política inexistente", async () => {
      const { consent, grant } = await loadFixture(deploy);
      const { policyId } = await grant();
      await consent.revokeConsent(policyId);
      await expect(consent.revokeConsent(policyId)).to.be.revertedWithCustomError(
        consent,
        "PolicyAlreadyRevoked",
      );
      await expect(consent.revokeConsent(ethers.id("x"))).to.be.revertedWithCustomError(
        consent,
        "PolicyNotFound",
      );
      await expect(consent.getPolicy(ethers.id("x"))).to.be.revertedWithCustomError(
        consent,
        "PolicyNotFound",
      );
    });
  });
});
