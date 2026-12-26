# ADR 008: complementos às interfaces dos contratos

- **Status:** aceita em 26/12/2026
- **Altera:** seção 7 do documento de requisitos (só acrescenta; nada foi removido)

## Decisão

1. **`ConsentContract.getPolicy(policyId)`**. A interface original só devolvia identificadores, e `GET /consents` precisa mostrar destinatário, tipos e validade.
2. **Gateways autorizados definidos no construtor do `AuditContract`**. A interface exigia "apenas gateways autorizados", mas não dizia quem autoriza. Uma conta administradora seria uma autoridade central, o que o RF5 evita.

## Consequências

- Incluir ou remover um gateway exige implantar um novo `AuditContract`. É coerente com a opção por contratos imutáveis (seção 7.4).

## Detalhes que a especificação deixava em aberto

- Os retornos `/* AuditEvent[] */` e `/* ResourceRecord */` seguem as estruturas da seção 6.2.
- `grantConsent` recusa destinatário nulo, lista de tipos vazia e `validUntil` anterior a `validFrom`.
- `eraseResource` só marca o registro como `ERASED`, como na seção 9.4. O CID e o compromisso continuam no estado, e o que os torna inúteis é a destruição da chave e do conteúdo.
- `getEvents` e `getPolicies` podem ser consultados por qualquer conta com acesso RPC. Numa chamada `view` o remetente não é autenticado, então restringir a leitura ao titular cabe ao gateway.
