# ADR 010: um bloco por segundo

- **Status:** aceita em 26/12/2026 (resolve a P-11)
- **Relaciona-se a:** RNF4, QP04

## Decisão

O QBFT usa `blockperiodseconds = 1` em todas as combinações da QP04.

## A justificar no Capítulo 5

O intervalo precisa ser declarado e justificado quando os experimentos forem escritos. Argumentos disponíveis:

- É o menor valor do parâmetro, que é inteiro e em segundos. Assim, a espera pelo próximo bloco pesa o mínimo possível nas latências medidas.
- Fica constante em todas as combinações, então as diferenças observadas vêm dos fatores estudados (concorrência, validadores e latência de rede), e não do intervalo.
- Comporta o pior cenário de rede previsto: com 100 ms de atraso por nó, a proposta e as fases do QBFT somam poucas centenas de milissegundos de propagação. Confirmar com o intervalo real entre blocos medido no bloco B2.

## Cuidados ao relatar

- As latências de concessão, revogação e auditoria incluem a espera pelo próximo bloco. Não são o custo do consenso isolado.
- Informar o intervalo configurado e o intervalo médio observado em cada combinação.
