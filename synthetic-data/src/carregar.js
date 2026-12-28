// Envia os dados sintéticos pela API do gateway, com cada paciente autenticado como ele mesmo.
// Pode ser interrompido e repetido: só envia o que falta.
//
// Uso: npm run dados:carregar -- [--simultaneas 30]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { ARQUIVO_PACIENTES, GATEWAY, emParalelo, lerSelecoes, pedirToken } from "./ambiente.js";
import { GERADOS } from "./parametros.js";

// Uma linha por recurso resolvido: [id no Synthea, id na PoC ou null se recusado na validação].
const REGISTRO = path.join(GERADOS, "carga.ndjson");

const contas = existsSync(ARQUIVO_PACIENTES) ? JSON.parse(readFileSync(ARQUIVO_PACIENTES, "utf8")) : {};
const resolvidos = new Map(
  existsSync(REGISTRO) ? readFileSync(REGISTRO, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [],
);
const contagem = { enviados: 0, recusados: 0, falhas: 0 };
// Muitas falhas seguidas indicam um serviço fora do ar: insistir só repetiria o erro.
const LIMITE_DE_FALHAS = 60;
let falhasSeguidas = 0;
const motivos = new Map();

const anotar = (origem, destino) => {
  resolvidos.set(origem, destino);
  appendFileSync(REGISTRO, `${JSON.stringify([origem, destino])}\n`);
};
const somarMotivo = (texto) => motivos.set(texto, (motivos.get(texto) ?? 0) + 1);

function sessao(usuario) {
  let token;
  let renovarEm = 0;
  return async () => {
    if (Date.now() >= renovarEm) {
      const { access_token, expires_in } = await pedirToken("rehab", "rehab-cli", usuario, contas[usuario].senha);
      token = access_token;
      renovarEm = Date.now() + expires_in * 500;
    }
    return token;
  };
}

async function enviar(recurso, token) {
  try {
    const resposta = await fetch(`${GATEWAY}/fhir/${recurso.resourceType}`, {
      method: "POST",
      headers: { authorization: `Bearer ${await token()}`, "content-type": "application/fhir+json" },
      body: JSON.stringify(recurso),
      signal: AbortSignal.timeout(180_000),
    });
    const corpo = await resposta.json();
    if (resposta.status < 500) falhasSeguidas = 0;
    if (resposta.status === 201) {
      anotar(recurso.id, corpo.id);
      contagem.enviados++;
    } else if (resposta.status === 409 && recurso.resourceType === "Patient") {
      anotar(recurso.id, recurso.id); // já enviado em uma execução interrompida
    } else if (resposta.status === 422) {
      anotar(recurso.id, null);
      contagem.recusados++;
      const erro = corpo.issue.find((i) => i.severity === "error" || i.severity === "fatal");
      somarMotivo(`recusado (${recurso.resourceType}): ${erro?.diagnostics}`);
    } else {
      throw new Error(`HTTP ${resposta.status} ${corpo.issue?.[0]?.diagnostics ?? ""}`);
    }
  } catch (erro) {
    contagem.falhas++;
    falhasSeguidas++;
    somarMotivo(`falha: ${erro.message}${erro.cause ? ` (${erro.cause.message})` : ""}`);
  }
}

/** O gateway atribui outro id ao atendimento, então a referência precisa apontar para ele. */
function comAtendimento(recurso) {
  const origem = recurso.encounter?.reference?.split("/")[1];
  if (!origem) return recurso;
  const { encounter, ...resto } = recurso;
  const destino = resolvidos.get(origem);
  return destino ? { ...resto, encounter: { ...encounter, reference: `Encounter/${destino}` } } : resto;
}

async function main() {
  const { values } = parseArgs({ options: { simultaneas: { type: "string", default: "30" } } });
  const simultaneas = Number(values.simultaneas);
  if (!Number.isInteger(simultaneas) || simultaneas < 1) throw new Error("--simultaneas deve ser um inteiro positivo");

  const selecoes = lerSelecoes();
  if (selecoes.some(({ paciente }) => !contas[paciente.id])) {
    throw new Error("há pacientes sem conta; rode npm run dados:contas e reinicie o gateway");
  }
  const total = selecoes.reduce((soma, { recursos }) => soma + recursos.length + 1, 0);
  const restantes = total - resolvidos.size;
  console.log(`${total} recursos, ${restantes} a enviar.`);

  const inicio = Date.now();
  const feitos = () => contagem.enviados + contagem.recusados + contagem.falhas;
  const progresso = setInterval(() => {
    const segundos = (Date.now() - inicio) / 1000;
    console.log(`  ${feitos()} de ${restantes} (${(feitos() / segundos).toFixed(1)} por segundo)`);
  }, 15_000);

  await emParalelo(selecoes, simultaneas, async ({ paciente, recursos }) => {
    const token = sessao(paciente.id);
    for (const recurso of [paciente, ...recursos]) {
      if (falhasSeguidas >= LIMITE_DE_FALHAS) return;
      if (!resolvidos.has(recurso.id)) await enviar(comAtendimento(recurso), token);
    }
  });
  clearInterval(progresso);

  const segundos = Math.round((Date.now() - inicio) / 1000);
  console.log(`Fim em ${segundos} s: ${contagem.enviados} enviados, ${contagem.recusados} recusados, ${contagem.falhas} falhas.`);
  for (const [motivo, vezes] of motivos) console.log(`  ${vezes}x ${motivo}`);
  if (falhasSeguidas >= LIMITE_DE_FALHAS) {
    console.error("Interrompido por excesso de falhas. Confira os serviços com: npm run diagnostico");
  }
  if (contagem.falhas > 0) {
    console.error("Repita o comando para enviar o que falhou.");
    process.exitCode = 1;
  }
}

main().catch((erro) => {
  console.error(`Erro: ${erro.message}${erro.cause ? ` (${erro.cause.message})` : ""}`);
  process.exit(1);
});
