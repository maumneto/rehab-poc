import type { Rpc } from "./rpc.ts";

/**
 * Espera o validador 1 encontrar todos os outros. Depois que os contêineres sobem, isso pode passar
 * de um minuto, porque uma conexão que falha só é tentada de novo mais tarde.
 */
export async function esperarPares(rpc: Rpc, esperados: number, prazoMs = 300_000, intervaloMs = 2000) {
  const limite = Date.now() + prazoMs;
  let avisou = false;
  for (;;) {
    const pares = Number(await rpc.chamar("net_peerCount").catch(() => -1));
    if (pares === esperados) return;
    if (Date.now() >= limite) {
      throw new Error(
        pares < 0
          ? "o validador 1 não responde; veja com: docker compose ps, na pasta infra"
          : `o validador 1 deveria ter ${esperados} pares e tem ${pares}`,
      );
    }
    if (!avisou) console.log(`Esperando os validadores se conectarem (${Math.max(pares, 0)} de ${esperados})...`);
    avisou = true;
    await new Promise((resolver) => setTimeout(resolver, intervaloMs));
  }
}
