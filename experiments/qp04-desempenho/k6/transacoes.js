// Cada cliente envia as suas transações já assinadas, uma de cada vez, e espera a inclusão no bloco.
import http from "k6/http";
import { sleep } from "k6";
import exec from "k6/execution";
import { SharedArray } from "k6/data";
import { Counter, Trend } from "k6/metrics";

const lotes = new SharedArray("lotes", () => JSON.parse(open(__ENV.LOTES)));
const latencia = new Trend("latencia");
const inicio = new Trend("inicio");
const fim = new Trend("fim");
const sucessos = new Counter("sucessos");
const erros = new Counter("erros");

// Sem pausa, cada cliente reenviaria logo depois de um bloco, e a latência daria sempre um intervalo
// inteiro. O sorteio espalha os envios, como os de usuários que não combinam entre si.
const pausar = () => sleep(Math.random());

export const options = {
  scenarios: {
    carga: {
      executor: "per-vu-iterations",
      vus: lotes.length,
      iterations: lotes[0].length,
      maxDuration: "30m",
    },
  },
  summaryTrendStats: ["avg", "min", "med", "p(95)", "p(99)", "max"],
};

export default function () {
  const bruta = lotes[exec.vu.idInTest - 1][exec.vu.iterationInScenario];
  pausar();
  const t0 = Date.now();
  inicio.add(t0);
  const envio = http.post(
    __ENV.BESU,
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [bruta] }),
    { headers: { "content-type": "application/json" }, timeout: "60s" },
  );
  const hash = envio.status === 200 ? envio.json("result") : null;
  const resposta = hash ? http.get(`${__ENV.CONFIRMADOR}/${hash}`, { timeout: "130s" }) : null;
  const t1 = Date.now();
  fim.add(t1);
  if (resposta && resposta.status === 200 && resposta.body === "ok") {
    latencia.add(t1 - t0);
    sucessos.add(1);
  } else {
    erros.add(1);
    if (exec.vu.iterationInScenario === 0) console.error(`falhou: ${envio.status} ${String(envio.body).slice(0, 200)}`);
  }
}

export const handleSummary = (dados) => ({ [__ENV.SAIDA]: JSON.stringify(dados.metrics) });
