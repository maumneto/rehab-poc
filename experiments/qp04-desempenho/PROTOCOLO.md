# Protocolo do experimento de desempenho (QP04)

Escrito **antes** da primeira medição. Mudanças posteriores ficam no fim, com data e motivo.

## Pergunta

Que custo de desempenho a camada blockchain da REHAB introduz sob cargas realistas de eHealth, e esse custo é aceitável para uso clínico?

## Operações

| Operação | O que é medido | Por onde |
|---|---|---|
| Concessão | envio de `grantConsent` até a inclusão em um bloco | direto na blockchain |
| Revogação | envio de `revokeConsent` até a inclusão em um bloco | direto na blockchain |
| Auditoria | envio de `logAccess` até a inclusão em um bloco | direto na blockchain |
| Verificação | consulta `checkAccess` (sem transação) | direto na blockchain |
| Leitura | leitura de uma `Observation` por um médico autorizado, com login já feito: política, IPFS, cofre, decifragem e auditoria | gateway |
| **Leitura sem blockchain** | a mesma leitura, com políticas, registros e auditoria em um banco SQLite local, gravado em disco a cada acesso | gateway |
| Efeito da revogação | envio de `revokeConsent` até a primeira resposta negativa de `checkAccess`, sem outra carga | direto na blockchain |

No QBFT, a inclusão em um bloco é definitiva. O custo da blockchain na leitura é a diferença entre as duas leituras.

## Fatores

| Fator | Níveis |
|---|---|
| Clientes simultâneos | 10, 50, 100, 200, 500 |
| Validadores | 4 e 7 (ver alterações de 01/01/2027) |
| Atraso de rede por validador | 0, 20, 50 e 100 ms, com variação de ±10% (tempo de ida e volta ≈ 2 × o atraso) |

- **B1, escalabilidade:** todos os clientes × todos os validadores, sem atraso.
- **B2, efeito da rede:** todos os atrasos × todos os validadores, com 100 clientes.
- A combinação de 100 clientes sem atraso serve aos dois blocos e é medida uma vez: são 8 combinações por número de validadores.
- A leitura sem blockchain não depende dos validadores nem do atraso, e é medida só na rede de 4 validadores, no bloco B1.
- O efeito da revogação não depende dos clientes, e é medido uma vez por atraso e número de validadores.

**Limitação declarada:** o documento de requisitos previa também 10 validadores, que não cabem na memória da máquina de experimentos. Uma rede de 4 tolera um validador com falha, e uma de 7, dois.

## Execução

- **5 repetições** por combinação. Dentro de cada repetição, a ordem das combinações é sorteada com semente fixa (2027), para que o crescimento do estado e o aquecimento da máquina não se confundam com um fator.
- **Carga fechada:** cada cliente só faz a próxima operação quando a anterior termina. Antes de cada transação e de cada leitura há uma pausa sorteada de 0 a 1 s, fora do tempo medido, para que os envios não fiquem sincronizados com os blocos. A verificação não tem pausa.
- **Transações:** 30 por cliente até 100 clientes, e 15 acima disso. Cada cliente usa a própria conta. São assinadas antes, para que o custo da assinatura não entre na medida.
- **Verificação:** 20 s. **Leitura:** 40 s. **Efeito da revogação:** 10 amostras por repetição.
- Antes da primeira repetição há uma rodada de aquecimento, descartada. Entre execuções, espera-se a fila de transações esvaziar.
- O atraso é aplicado com `tc netem` só na rede entre os validadores, conferido com `ping` antes de medir e removido depois.
- Contratos próprios do experimento, iguais aos da PoC, em uma rede criada para cada número de validadores.

## Medidas

- **Latência:** média, p50, p95 e p99 de cada execução. Nas tabelas, média e desvio padrão entre as 5 repetições.
- **Vazão:** operações concluídas com sucesso, divididas pelo tempo entre o primeiro envio e a última conclusão. Com carga fechada, ela é limitada pelo número de clientes, pela pausa e pela latência: **não é a capacidade máxima da rede**.
- **Erros:** contados e relatados. Ter erros ou valores extremos não é motivo para descartar uma execução.
- **Validade:** se um contêiner parar ou reiniciar, a execução em andamento é descartada, a medição para, e a rede é recriada antes de continuar. É a única causa de descarte.
- **CPU e memória** de cada contêiner, com `docker stats`, a cada 2 s aproximadamente.

## O que é "aceitável para uso clínico" (P-08)

O critério é a comparação com os estudos da revisão: George e Chacko (2022), Ferreira et al. (2025) e Prayitno et al. (2025). Para cada operação que tenha equivalente em algum deles:

1. usa-se a condição da REHAB mais próxima da do estudo em nós e em carga: 7 validadores e 500 clientes para concessão e revogação, e 4 validadores para o efeito da revogação, sempre sem atraso;
2. a latência média da REHAB é **melhor** se não passar do menor valor relatado nos estudos, fica **dentro da faixa** se estiver entre o menor e o maior, e é **pior** se passar do maior;
3. a vazão é relatada, mas só comparada quando o estudo também usar carga fechada;
4. operação sem equivalente é relatada sem julgamento.

Isso mostra se a REHAB está na faixa do que a literatura considera viável. **Não prova aceitação por médicos ou pacientes**, que exigiria um estudo com usuários.

Os valores dos três estudos ficam em [`referencias.json`](referencias.json), com página ou tabela de origem, e são preenchidos **antes** da medição oficial. Sem eles, o programa só aceita ensaios.

## O que esperar

- A latência das transações deve ficar em torno de 0,5 a 1 s sem atraso: com blocos a cada 1 s (ADR 010), a espera média pelo próximo é de 0,5 s. **Boa parte dela é configuração, e não custo de processamento**.
- O atraso de rede deve aumentar a latência, porque o QBFT troca três rodadas de mensagens por bloco.
- A verificação deve levar milissegundos, por não gerar transação.
- A leitura deve custar pouco mais que uma transação, por causa do evento de auditoria.

## Ameaças à validade

- **Tudo roda em uma máquina,** inclusive o gerador de carga. Validadores disputam a mesma CPU, e o efeito de acrescentar validadores mistura consenso e disputa.
- **O atraso é emulado** e não reproduz perda de pacotes nem mudança de rota.
- **A carga fechada** subestima o que ocorreria com chegadas independentes dos clientes.
- **O gateway é um único processo,** com limite de memória (ADR 022). A 500 clientes, ele pode ser o gargalo, e não a blockchain.
- **O SQLite é uma linha de base favorável:** não tem servidor nem replicação. O custo medido da blockchain é, portanto, um limite superior.
- **Os estudos de comparação** usaram outras plataformas, máquinas e cargas:
  - George e Chacko (2022) usam Raft, que não tolera validadores maliciosos, e uma carga várias vezes maior que a daqui;
  - Prayitno et al. (2025) usam blocos de 2 s, contra 1 s aqui, o que favorece a REHAB no efeito da revogação;
  - Ferreira et al. (2025) chamam os próprios resultados de ilustrativos, informam a mediana e não dizem a plataforma nem o número de nós.

## Alterações

31/12/2026, depois de um ensaio no ambiente de desenvolvimento e antes de qualquer medição oficial:

- **Pausa sorteada entre as operações.** Sem ela, cada cliente reenviava logo depois de um bloco, e a latência de concessão, revogação e auditoria dava sempre um intervalo inteiro (974 a 986 ms), qualquer que fosse o custo real. A expectativa de latência foi corrigida de acordo.
- **Conexões ao Besu.** O limite padrão, de 80, recusava parte dos clientes a partir de 100. Passou a 2.000.
- **Transações pendentes por conta.** O limite padrão, de 200, recusava auditorias do gateway, que usa uma só conta, com 500 clientes. Passou a 5.000.
- **Gateway.** Ele fazia cinco consultas desnecessárias ao nó por transação e saturava em 22 leituras por segundo. A correção (ADR 020) evita atribuir à blockchain um custo do código do gateway.

01/01/2027, depois de um ensaio na máquina de experimentos e antes de qualquer medição oficial:

- **Validadores: 4 e 7.** Com 10, faltava memória: 11,2 GiB livres para 12,6 GiB exigidos. É a limitação que o protocolo já previa.
- **Limites de memória.** O validador 1 foi encerrado por falta de memória nas duas redes. Com 4 validadores, isso causou 3.018 erros na leitura com 500 clientes; com 7, 1.230 erros na concessão com 50 ms de atraso. Os limites subiram para 1.400 MB no validador 1 e 1.100 MB nos demais (ADR 022).
- **HAPI FHIR parado durante a carga.** Ele só valida o que é gravado, e a gravação não é medida. Os recursos lidos são validados e gravados antes.
- **Reinício de contêiner interrompe a medição.** Antes, ela seguia e gravava um resultado inválido.

02/01/2027, depois de dois ensaios e antes de qualquer medição oficial:

- **Valores dos estudos preenchidos**, com tabela e página. Só concessão, revogação e efeito da revogação têm equivalente.
- **Critério em três níveis.** O anterior aceitava qualquer latência até o maior valor dos estudos, de mais de 5 s, obtido em uma máquina que recebia mais transações do que processava. Seria atendido quase por definição. O novo separa quem supera todos os estudos de quem só fica na faixa deles. A mudança foi feita já com os ensaios conhecidos, e só torna o critério mais exigente.
- **Condições de comparação fixadas**, uma por operação, para não serem escolhidas depois dos resultados.
