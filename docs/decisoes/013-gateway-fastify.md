# ADR 013: gateway em Fastify

- **Status:** aceita em 26/12/2026
- **Relaciona-se a:** RNF4, RNF5, DA5, DA6

## Decisão

O gateway usa Fastify, entre as opções que o documento de requisitos deixava em aberto (NestJS ou Fastify). É mais leve, e por isso pesa menos nas latências da QP04. A separação por portas e adaptadores organiza o código sem depender do framework.

## Detalhes que a especificação deixava em aberto

- **Contas:** o `sub` do token identifica o usuário, e o gateway encontra a conta blockchain dele. O papel vem desse cadastro, não do token.
- **Destinatário:** é informado pela referência FHIR, como `Practitioner/medico-a`.
- **Sem cache de decisão:** o cache do ethers, ativo por padrão, foi desligado, porque poderia responder com uma decisão antiga.
- **Escritas geram duas transações:** a operação e, depois dela, o evento de auditoria. Por isso concessão, revogação e envio levam cerca de dois blocos pela API. A revogação já vale a partir do primeiro. Na QP04, medir a operação e a auditoria separadamente.
- **Se só a auditoria de uma escrita falhar**, a resposta é `503` e informa que a operação foi confirmada.
- **Busca:** gera um evento por recurso entregue. Uma busca negada gera um único evento, sem recurso associado. Se um dos recursos estiver adulterado, a busca inteira responde `409`.
- **Contas de paciente:** a rede de desenvolvimento tem um só paciente. O cadastro em volume vem com o Synthea (M4).
