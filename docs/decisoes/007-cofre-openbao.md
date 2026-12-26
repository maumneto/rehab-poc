# ADR 007: OpenBao como cofre de chaves

- **Status:** aceita em 26/12/2026
- **Altera:** seções 5, 10 e 14 do documento de requisitos, que propunham o HashiCorp Vault

## Contexto

A tese exige tecnologias de código aberto. Em agosto de 2023 a HashiCorp mudou a licença do Vault de MPL 2.0 para Business Source License, que não é uma licença de código aberto.

## Decisão

Usar o OpenBao, fork do Vault mantido na Linux Foundation sob MPL 2.0.

## Consequências

- Onde o documento de requisitos diz "Vault", leia-se OpenBao.
- O gateway acessa o cofre por `KeyPort`.
- O OpenBao entra no ambiente no M3.

## Fontes

- <https://www.hashicorp.com/blog/hashicorp-adopts-business-source-license>
- <https://infoq.com/news/2026/11/vault-fork-openbao-27>
