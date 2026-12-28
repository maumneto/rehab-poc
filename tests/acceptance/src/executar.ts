import { conferirGateway, conferirValidador, provedor } from "./ambiente.ts";
import { casos } from "./casos.ts";
import { gravarRelatorio, type Resultado } from "./relatorio.ts";

async function main() {
  await conferirGateway();
  await conferirValidador();
  const inicio = new Date();
  const resultados: Resultado[] = [];

  for (const { executar, ...caso } of casos) {
    const t0 = performance.now();
    let passou = true;
    let obtido: string;
    try {
      obtido = await executar();
    } catch (erro) {
      passou = false;
      obtido = erro instanceof Error ? erro.message : String(erro);
    }
    const duracaoMs = Math.round(performance.now() - t0);
    resultados.push({ ...caso, passou, obtido, duracaoMs });
    console.log(`${passou ? "ok    " : "FALHOU"} ${caso.id} (${caso.requisito}) ${caso.cenario}`);
    if (!passou) console.log(`       ${obtido}`);
  }

  const aprovados = resultados.filter((r) => r.passou).length;
  console.log(`\n${aprovados} de ${resultados.length} casos aprovados.`);
  console.log(`Relatório: ${await gravarRelatorio(inicio, resultados)}`);
  if (aprovados < resultados.length) process.exitCode = 1;
}

main()
  .catch((erro: Error) => {
    console.error(`Erro: ${erro.message}`);
    process.exitCode = 1;
  })
  .finally(() => provedor.destroy());
