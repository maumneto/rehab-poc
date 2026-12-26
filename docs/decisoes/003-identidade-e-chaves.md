# ADR 003: OIDC com contas custodiadas

- **Status:** aceita em 26/12/2026 (resolve a P-03)
- **Relaciona-se a:** DA6

## Decisão

Os usuários se autenticam por OIDC (Keycloak). O gateway guarda a conta blockchain de cada usuário e assina em nome dele.

## Consequências

- Nos contratos, `msg.sender` é sempre a conta do próprio titular, mesmo quando quem envia a transação é o gateway. Por isso nenhum contrato aceita o endereço do paciente como parâmetro de escrita.
- O paciente depende do gateway para assinar. É uma limitação a declarar no Capítulo 5, com DID e carteira no cliente como trabalho futuro.
