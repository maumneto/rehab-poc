import path from "node:path";

/** SHA-256 dos dados com os valores padrão (100 pacientes, 50 recursos cada), em qualquer máquina e data. */
export const SHA256_PADRAO = "ba9c28940ce7";

/** Versão, semente e parâmetros do Synthea, fixos para que todos gerem os mesmos pacientes. */
export const SYNTHEA = {
  versao: "4.0.0",
  url: "https://github.com/synthetichealth/synthea/releases/download/v4.0.0/synthea-with-dependencies.jar",
  sha256: "ed43c20ad40ba5c3bc724503a5af032715fe3c491620b766148e7c2361e6ecc1",
  semente: 2027,
  dataDeReferencia: "20261201",
  estado: "Massachusetts",
};

export const PASTA = path.join(import.meta.dirname, "../output");
export const GERADOS =
  process.env.REHAB_GENERATED_DIR ?? path.join(import.meta.dirname, "../../infra/generated");
