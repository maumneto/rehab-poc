# ADR 006: gateway confiável

- **Status:** aceita em 26/12/2026 (resolve a P-06)
- **Relaciona-se a:** RNF1, RF5

## Decisão

O gateway decifra o conteúdo e o entrega ao destinatário, como no passo 8 da tese.

## Consequências

- O gateway tem acesso às chaves de conteúdo. Um gateway comprometido poderia ler dados sem consultar o contrato.
- A decisão de acesso continua sendo do contrato, mas sua aplicação depende do gateway. Isso deve ser declarado como premissa no Capítulo 5.
