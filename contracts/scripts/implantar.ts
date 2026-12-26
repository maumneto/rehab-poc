// Implanta os contratos na rede e grava os endereços em infra/generated/contratos.json.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ethers, network } from "hardhat";
import contas from "../../infra/generated/contas.json";

async function main() {
  const implantador = await ethers.getSigner(contas.implantador.address);

  const consent = await ethers.deployContract("ConsentContract", implantador);
  const audit = await ethers.deployContract(
    "AuditContract",
    [[contas.gateway.address]],
    implantador,
  );
  const registry = await ethers.deployContract("ResourceRegistry", implantador);
  await Promise.all([consent, audit, registry].map((c) => c.waitForDeployment()));

  const contratos = {
    chainId: network.config.chainId,
    ConsentContract: await consent.getAddress(),
    AuditContract: await audit.getAddress(),
    ResourceRegistry: await registry.getAddress(),
  };
  writeFileSync(
    path.join(__dirname, "../../infra/generated/contratos.json"),
    `${JSON.stringify(contratos, null, 2)}\n`,
  );
  console.log(contratos);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
