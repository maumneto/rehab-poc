# ADR 021: experimento de interoperabilidade

- **Status:** aceita em 29/12/2026 (resolve a P-07)
- **Relaciona-se a:** requisitos, seção 13.1; DA1, RF4, RNF3

## Contexto

O documento deixou aberta a linha de base da QP03, pede dois sistemas simulados e mede o esforço de conectar um terceiro.

## Decisão

1. A linha de base é um **JSON proprietário** com mapeamentos ponto a ponto. Os sistemas trocam dados diretamente, sem passar pela REHAB.
2. São **três** sistemas, e não dois: o terceiro existe para medir o esforço de acrescentá-lo.
3. A conformidade é medida só na configuração FHIR. Na linha de base, "não se aplica", porque 0% seria verdade por definição e não por medição.
4. A perda por falta de campo no destino é separada da perda no caminho.
5. As regras ficam no [protocolo](../../experiments/qp03-interoperabilidade/PROTOCOLO.md), registrado antes das medições.

## Consequências

- Com dois sistemas, o FHIR exige mais mapeamentos (4 contra 2); com três, há empate (6 a 6). O Capítulo 5 deve apresentar o ganho pelo custo de acrescentar um sistema (2 contra 4), e não pelo total.
- Contando regras, e não mapeamentos, o empate só viria com um quarto sistema: o FHIR exige mais regras por mapeamento.
- A conformidade é medida contra o R4 base. Os limites do validador estão no protocolo e devem ser declarados no Capítulo 5.
- Os mapeamentos dos dois lados têm o mesmo autor. É uma ameaça à validade a declarar no Capítulo 5.
