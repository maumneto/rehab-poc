import "@nomicfoundation/hardhat-toolbox";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } from "hardhat/builtin-tasks/task-names";
import { HardhatUserConfig, subtask } from "hardhat/config";

const SOLC_VERSION = "0.8.39";

// Usa o compilador do pacote npm "solc", cuja versão exata fica no package-lock.json. Assim o
// resultado é o mesmo no Mac (ARM64) e no G15 (x86-64), sem baixar binários na compilação.
subtask(
  TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD,
  async (args: { solcVersion: string }, _hre, runSuper) => {
    if (args.solcVersion !== SOLC_VERSION) return runSuper();
    const longVersion: string = require("solc")
      .version()
      .replace(/\.Emscripten\.clang$/, "");
    return {
      compilerPath: require.resolve("solc/soljson.js"),
      isSolcJs: true,
      version: args.solcVersion,
      longVersion,
    };
  },
);

// Contas de desenvolvimento criadas por infra/scripts/gerar-rede.js.
const accountsFile = path.join(__dirname, "../infra/generated/contas.json");
const accounts: string[] = existsSync(accountsFile)
  ? Object.values(
      JSON.parse(readFileSync(accountsFile, "utf8")) as Record<string, { privateKey: string }>,
    ).map((account) => account.privateKey)
  : [];

const config: HardhatUserConfig = {
  solidity: {
    version: SOLC_VERSION,
    // A mesma versão da EVM é ativada na gênese da rede (infra/scripts/gerar-rede.js).
    settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 } },
  },
  paths: { sources: "./src" },
  networks: {
    hardhat: { hardfork: "cancun" },
    besu: {
      url: process.env.BESU_RPC_URL ?? "http://127.0.0.1:8545",
      chainId: 2027,
      gasPrice: 0,
      accounts,
    },
  },
};

export default config;
