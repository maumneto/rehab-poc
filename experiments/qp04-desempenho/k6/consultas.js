// Consultas por tempo fixo: checkAccess na blockchain ou leitura de recursos pelo gateway.
import http from "k6/http";
import { sleep } from "k6";
import exec from "k6/execution";
import { SharedArray } from "k6/data";
import { Counter, Trend } from "k6/metrics";

// { url, headers, corpo? } por pedido; os clientes percorrem a lista.
const pedidos = new SharedArray("pedidos", () => JSON.parse(open(__ENV.PEDIDOS)));
const latencia = new Trend("latencia", true);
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
      executor: "constant-vus",
      vus: Number(__ENV.CLIENTES),
      duration: `${__ENV.SEGUNDOS}s`,
      gracefulStop: "60s",
    },
  },
  summaryTrendStats: ["avg", "min", "med", "p(95)", "p(99)", "max"],
};

export default function () {
  const { url, headers, corpo } = pedidos[(exec.vu.idInTest + exec.vu.iterationInScenario) % pedidos.length];
  if (__ENV.PAUSA === "1") pausar();
  inicio.add(Date.now());
  const parametros = { headers, timeout: "60s" };
  const r = corpo ? http.post(url, corpo, parametros) : http.get(url, parametros);
  fim.add(Date.now());
  // __ENV.ESPERADO aparece na resposta certa: a política ativa ou o recurso pedido.
  if (r.status === 200 && String(r.body).includes(__ENV.ESPERADO)) {
    latencia.add(r.timings.duration);
    sucessos.add(1);
  } else {
    erros.add(1);
    if (exec.vu.iterationInScenario === 0) console.error(`falhou: ${r.status} ${String(r.body).slice(0, 200)}`);
  }
}

export const handleSummary = (dados) => ({ [__ENV.SAIDA]: JSON.stringify(dados.metrics) });
