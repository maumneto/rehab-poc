# ADR 020: controle da sequência de transações no gateway

- **Status:** aceita em 28/12/2026
- **Relaciona-se a:** RF3, RNF4

## Contexto

Na primeira carga de 5 mil recursos, um evento de auditoria se perdeu. O gateway perguntava ao nó Besu o próximo número de sequência (*nonce*) da conta. Em uma situação rara, o nó devolveu um número já usado. Como o gás é gratuito, a segunda transação substituiu a primeira sem erro. A sequência contínua de *nonces* na cadeia, com o evento ausente, confirmou a causa.

O gateway percebeu a falha e respondeu `503`, mas o recurso ficou registrado sem o evento.

## Decisão

O gateway guarda o próximo *nonce* de cada conta e usa o maior entre esse valor e o informado pelo nó.

## Consequências

- Só um processo deve assinar com a conta de um gateway. Cada gateway do consórcio precisa de conta própria, como já previsto no `AuditContract`.
- Ferramentas de carga da QP04 precisam do mesmo cuidado, ou transações se perdem sem aviso.
- `npm run dados:conferir` detecta o problema, se ele voltar.

## Revisão de 31/12/2026

O ensaio da QP04 mostrou que o gateway registrava só 22 auditorias por segundo: a cada transação, o ethers fazia cinco consultas ao nó dentro da fila. Agora a transação é assinada no próprio gateway, e o nonce só é consultado no nó quando a fila está parada ou depois de uma falha. No mesmo ambiente, passou para cerca de 100 por segundo.
