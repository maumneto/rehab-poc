// Confere, direto na blockchain, se todo recurso registrado tem o seu evento de auditoria (RF3).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Contract, JsonRpcProvider } from "ethers";
import { emParalelo } from "./ambiente.js";
import { GERADOS } from "./parametros.js";

const GRAVACAO = 3n; // AuditContract: Action.WRITE
const PAGINA = 1000;

const ler = (nome) => {
  const arquivo = path.join(GERADOS, nome);
  return existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {};
};

async function main() {
  const contratos = ler("contratos.json");
  const contas = Object.values({ ...ler("contas.json"), ...ler("pacientes.json") });
  const provedor = new JsonRpcProvider(process.env.BESU_RPC_URL ?? "http://127.0.0.1:8545", contratos.chainId, {
    staticNetwork: true,
  });
  const registro = new Contract(contratos.ResourceRegistry, ["function getResources(address) view returns (bytes32[])"], provedor);
  const auditoria = new Contract(
    contratos.AuditContract,
    ["function getEvents(address, uint256, uint256) view returns (tuple(address requester, address patient, bytes32 resourceId, uint8 action, uint8 decision, uint64 timestamp)[])"],
    provedor,
  );

  let recursos = 0;
  let semEvento = 0;
  await emParalelo(contas.filter(({ papel }) => papel === "paciente"), 10, async ({ address, referencia }) => {
    const gravados = new Set();
    for (let inicio = 0, pagina; !pagina || pagina.length === PAGINA; inicio += PAGINA) {
      pagina = await auditoria.getEvents(address, inicio, PAGINA);
      for (const evento of pagina) if (evento.action === GRAVACAO) gravados.add(evento.resourceId);
    }
    const ids = await registro.getResources(address);
    const faltando = ids.filter((id) => !gravados.has(id));
    recursos += ids.length;
    semEvento += faltando.length;
    for (const id of faltando) console.error(`  sem evento de auditoria: ${referencia}, recurso ${id}`);
  });
  provedor.destroy();
  console.log(`${recursos} recursos na blockchain, ${semEvento} sem evento de auditoria.`);
  if (semEvento > 0) process.exitCode = 1;
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}`);
  process.exit(1);
});
