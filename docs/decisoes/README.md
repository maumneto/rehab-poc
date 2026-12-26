# Registro de decisões (ADRs)

Uma decisão por arquivo. O documento de requisitos fica como foi escrito; quando uma decisão muda algo dele, vale o que está no ADR.

| ADR | Pendência | Decisão | Impacto na tese |
|---|---|---|---|
| [001](001-plataforma-blockchain.md) | P-01 | Hyperledger Besu com QBFT | Cap. 5: nomear a plataforma e justificar o QBFT |
| [002](002-papel-do-servidor-fhir.md) | P-02 | Gateway como fachada FHIR; HAPI só valida | Cap. 4: trocar "armazena" por "expõe e valida" |
| [003](003-identidade-e-chaves.md) | P-03 | OIDC com contas custodiadas | Cap. 5: declarar; DID como trabalho futuro |
| [004](004-consent-fhir.md) | P-04 | `Consent` FHIR espelhado, só leitura | — |
| [005](005-politica-sem-expiracao.md) | P-05 | Permitida, com aviso | — |
| [006](006-confianca-no-gateway.md) | P-06 | Gateway confiável | Cap. 5: declarar como premissa |
| [007](007-cofre-openbao.md) | nova | OpenBao no lugar do HashiCorp Vault | Cap. 5: nomear o OpenBao |
| [008](008-interfaces-dos-contratos.md) | nova | `getPolicy` e gateways fixados no construtor | — |

A P-09 (latências da QP04) já estava decidida no próprio documento de requisitos.

## Ainda pendentes

| ID | Questão | Necessária até |
|---|---|---|
| P-07 | Linha de base da QP03 | M5 |
| P-08 | Critério de "aceitável para uso clínico" (RNF4) | antes de rodar a QP04 |
| P-10 | Ferramenta de carga na blockchain: o Caliper removeu o suporte ao Besu na versão 0.7.0. Opções: fixar a 0.6.0 (conector sem suporte) ou usar k6 com script próprio | M6 |
| P-11 | Intervalo entre blocos do QBFT. É 1 s por padrão nesta PoC e limita por baixo a latência de concessão e de revogação | antes de rodar a QP04 |
| P-12 | Ordem entre entrega e auditoria: nos passos 9 e 10 da tese o recurso é entregue antes do registro; se o registro falhar, há um acesso sem evento, o que contraria o RF3 | M2 |
