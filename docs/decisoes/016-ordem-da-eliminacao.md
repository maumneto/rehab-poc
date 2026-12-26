# ADR 016: o contrato autoriza antes de o conteúdo ser destruído

- **Status:** aceita em 26/12/2026
- **Relaciona-se a:** RF5, RF6
- **Altera:** a ordem dos passos da eliminação na seção 9.4 do documento de requisitos

## Contexto

Na ordem original, o conteúdo e a chave eram apagados antes do registro na cadeia. Alguém que não fosse o titular poderia destruir dados antes de o contrato recusar o pedido.

## Decisão

- **Eliminação:** o contrato autoriza e marca `ERASED`, a auditoria é registrada, a chave é destruída e o conteúdo é removido do IPFS.
- **Correção:** a nova versão é cifrada e registrada na cadeia, a auditoria é registrada e a versão anterior é destruída da mesma forma.

## Se algo falhar

- Na eliminação, a resposta é `503` e o recurso já não é entregue. Repetir o `DELETE` conclui a limpeza, sem criar outro evento.
- Na correção, a nova versão vale, mas a remoção da anterior não é refeita automaticamente. O log do gateway informa o CID e a chave pendentes.
- Se o contrato recusar um registro, a cópia recém-cifrada e sua chave são destruídas. Se a rede cair no meio, elas ficam, porque a transação ainda pode ser confirmada.

## Consequências

- Remover um conteúdo aciona a coleta de lixo do nó IPFS inteiro, e o tempo cresce com o volume armazenado. Observar com os dados do Synthea (M4).
- O CID e o compromisso continuam na cadeia. Sem a chave, não permitem recuperar nem verificar o conteúdo.
