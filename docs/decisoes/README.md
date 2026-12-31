# Registro de decisões (ADRs)

Uma decisão por arquivo. O documento de requisitos fica como foi escrito; quando uma decisão muda algo dele, vale o que está no ADR.

| ADR | Pendência | Decisão | Impacto na tese |
|---|---|---|---|
| [001](001-plataforma-blockchain.md) | P-01 | Hyperledger Besu com QBFT | Cap. 5: nomear a plataforma e justificar o QBFT |
| [002](002-papel-do-servidor-fhir.md) | P-02 | Gateway como fachada FHIR; HAPI só valida | Cap. 4: trocar "armazena" por "expõe e valida" |
| [003](003-identidade-e-chaves.md) | P-03 | OIDC com contas custodiadas | Cap. 5: declarar; DID como trabalho futuro |
| [004](004-consent-fhir.md) | P-04, P-14 | `Consent` FHIR espelhado, só leitura (M5) | — |
| [005](005-politica-sem-expiracao.md) | P-05 | Permitida, com aviso | — |
| [006](006-confianca-no-gateway.md) | P-06 | Gateway confiável | Cap. 5: declarar como premissa |
| [007](007-cofre-openbao.md) | nova | OpenBao no lugar do HashiCorp Vault | Cap. 5: nomear o OpenBao |
| [008](008-interfaces-dos-contratos.md) | nova | `getPolicy` e gateways fixados no construtor | — |
| [009](009-auditoria-antes-da-entrega.md) | P-12 | Auditoria confirmada antes da entrega do recurso | Cap. 4: passos 9 e 10 invertidos |
| [010](010-intervalo-entre-blocos.md) | P-11 | Um bloco por segundo | Cap. 5: declarar e justificar |
| [011](011-cifragem-antecipada.md) | nova | Cifragem já no M2, com chaves em arquivo até o M3 | — |
| [012](012-listagem-e-leitura-do-titular.md) | nova | `getResources` e leitura pelo próprio titular | — |
| [013](013-gateway-fastify.md) | nova | Gateway em Fastify | — |
| [014](014-openbao-persistente.md) | nova | OpenBao persistente, e não em modo dev | Cap. 5: declarar as limitações |
| [015](015-tls.md) | nova | TLS 1.3 no gateway, Keycloak, OpenBao e HAPI | Cap. 5: declarar que Besu e IPFS ficam sem TLS |
| [016](016-ordem-da-eliminacao.md) | nova | O contrato autoriza antes de o conteúdo ser destruído | — |
| [017](017-dados-sinteticos.md) | nova | 100 pacientes do Synthea, até 50 recursos cada | Cap. 5: descrever os dados e a semente |
| [018](018-pagina-web-e-diretorio.md) | P-13 | Página web e diretório de profissionais | — |
| [019](019-implantacao-em-conteiner.md) | nova | Gateway em contêiner e preparação com um comando | Cap. 4 ou 5: visão de implantação |
| [020](020-controle-de-nonce.md) | nova | Controle do *nonce* no gateway | — |
| [021](021-experimento-de-interoperabilidade.md) | P-07 | QP03: três sistemas, JSON proprietário como linha de base | Cap. 5: descrever a linha de base e apresentar o ganho por sistema acrescentado |
| [022](022-limites-de-memoria.md) | nova | Limites de memória e formato Forest no Besu | Cap. 5: declarar limites e formato na QP04 |

A P-09 (latências da QP04) já estava decidida no próprio documento de requisitos.

## Ainda pendentes

| ID | Questão | Necessária até |
|---|---|---|
| P-08 | Critério de "aceitável para uso clínico" (RNF4) | antes de rodar a QP04 |
| P-10 | Ferramenta de carga na blockchain: o Caliper removeu o suporte ao Besu na versão 0.7.0. Opções: fixar a 0.6.0 (conector sem suporte) ou usar k6 com script próprio | M6 |
