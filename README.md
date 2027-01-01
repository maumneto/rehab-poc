# REHAB PoC

Prova de conceito da **REHAB**, arquitetura de referência para aplicações de eHealth centradas no paciente. A REHAB combina HL7 FHIR, para interoperabilidade, com blockchain permissionada e contratos inteligentes, para que o próprio paciente controle quem acessa seus dados.

A PoC faz parte da tese de doutorado de Maurício Moreira Neto (MDCC-UFC). **Usa apenas dados sintéticos: nunca coloque dados reais de pacientes aqui.**

## Estado atual

- [x] **M0. Fundação:** rede Besu/QBFT, IPFS privado, Keycloak e validador HAPI FHIR em Docker Compose
- [x] **M1. Contratos:** consentimento, auditoria e registro de recursos
- [x] **M2. Gateway:** API REST, autenticação, cifragem e fluxos de envio, concessão, acesso, auditoria e revogação
- [x] **M3. Segurança e RF6:** OpenBao, TLS, correção e eliminação
- [x] **M4. Dados e implantação:** Synthea, página web, preparação com um comando e diagrama de implantação
- [x] **M5. Interoperabilidade (QP03):** três sistemas simulados, linha de base, métricas e `Consent` em FHIR
- [ ] **M6. Desempenho (QP04):** programa pronto; falta a medição oficial

Os 17 casos de aceitação (CT-01 a CT-17) são executados de ponta a ponta.

## Como executar

Requisitos: Docker com Compose, Node.js 22 ou superior e `curl`. A PoC usa até 7 GiB de memória. No Linux, use o Docker Engine nativo, e não o Docker Desktop (`docker context use default`), e feche os programas pesados antes de começar.

Os contêineres não sobem sozinhos quando o computador liga: rode `npm run poc:subir`, que reaproveita os dados já carregados.

```bash
npm ci
npm run poc:subir                # prepara tudo do zero e carrega 100 pacientes sintéticos
```

Na primeira vez, conte com 20 a 30 minutos, a maior parte na carga dos dados. O comando pode ser interrompido e repetido: o que já foi feito é reaproveitado.

Depois, abra <https://127.0.0.1:3000>. O navegador vai avisar que não conhece o certificado, porque ele é local; aceite para continuar, também na tela de login. Os usuários (`paciente`, `medicoA`, `medicoB`, `cuidador`) e suas senhas estão em `infra/generated/contas.json`, e os dos pacientes sintéticos, em `infra/generated/pacientes.json`.

```bash
npm run aceitacao                # executa CT-01 a CT-17 e grava o relatório
npm run dados:conferir           # confere se todo recurso tem evento de auditoria
npm run rede:parar               # para o ambiente e mantém os dados
npm run rede:parar -- --limpar   # para e apaga a rede, as chaves e os dados
```

O relatório de cada aceitação fica em `tests/acceptance/relatorios/`, em Markdown e JSON, com o resultado de cada caso e os dados da máquina. A pasta está fora do Git. O CT-15 altera um arquivo dentro do contêiner `ipfs-node-1`, e o CT-17 desliga e religa um validador. Por isso, não rode a aceitação durante uma medição.

### Etapa por etapa

Para desenvolver, as mesmas etapas podem ser executadas separadamente, com o gateway fora do Docker:

```bash
npm run rede:gerar -- --validadores 7   # opcional; o padrão é 4
npm run rede:subir                      # rede Besu, IPFS, Keycloak, OpenBao e HAPI
npm run contratos:implantar
npm run contratos:fumaca                # opcional; testa só os contratos
npm run dados:gerar -- --pacientes 20 --recursos 50
npm run dados:contas
npm run gateway                         # deixe este terminal aberto
npm run dados:carregar                  # em outro terminal
```

Reinicie o gateway sempre que implantar os contratos ou criar contas. Se ele já estiver em contêiner, pare-o antes com `cd infra && docker compose --profile completo stop gateway`.

A cada início do HAPI, o `rede:subir` faz uma primeira validação, que pode levar alguns minutos em máquinas com pouca memória. Se o contêiner do HAPI reiniciar, rode `npm run rede:subir` de novo antes de usar o gateway.

Se algo não responder, rode `npm run diagnostico`. Ele grava o estado dos contêineres em `logs/diagnostico.txt`, sem senhas nem chaves.

| Serviço | Endereço local |
|---|---|
| Besu, validadores 1 a N (JSON-RPC) | `http://127.0.0.1:8545` em diante |
| IPFS, nós 1 e 2 (API) | `http://127.0.0.1:5001` e `5002` |
| HAPI FHIR (só validação) | `https://127.0.0.1:8081/fhir` |
| Keycloak | `https://127.0.0.1:8443` |
| OpenBao | `https://127.0.0.1:18200` |
| Gateway | `https://127.0.0.1:3000` |

Os endereços `https` usam uma autoridade certificadora local. No `curl`, acrescente `--cacert infra/generated/tls/ca.crt`.

As chaves e senhas em `infra/generated/` são de desenvolvimento, ficam em claro e estão fora do Git.

## API do gateway

Todas as rotas exigem token do Keycloak, menos `/health`, `/metrics` e os arquivos da página web. Erros em `/fhir` voltam como `OperationOutcome`.

| Método e rota | O que faz |
|---|---|
| `POST /consents` | Concede acesso |
| `GET /consents` | Lista as políticas do paciente |
| `DELETE /consents/{policyId}` | Revoga |
| `POST /fhir/{tipo}` | Envia um recurso |
| `GET /fhir/{tipo}/{id}` | Lê um recurso |
| `PUT /fhir/{tipo}/{id}` | Corrige um recurso e elimina a versão anterior |
| `DELETE /fhir/{tipo}/{id}` | Elimina um recurso |
| `GET /fhir/{tipo}?patient={id}` | Busca, com `_count` e `_offset` |
| `GET /fhir/Practitioner` e `GET /fhir/RelatedPerson` | Lista quem pode receber acesso |
| `GET /fhir/Consent` e `GET /fhir/Consent/{id}` | Mostra as políticas do próprio paciente em FHIR, só para leitura |
| `GET /me` | Mostra quem está conectado |
| `GET /audit` | Lista os eventos do paciente, com `limit` e `offset` |
| `GET /health` e `GET /metrics` | Saúde dos serviços e métricas do Prometheus |

Tipos aceitos: `Patient`, `Observation`, `Condition` e `Encounter`. Os usuários de teste e suas senhas estão em `infra/generated/contas.json`.

## Testes

```bash
npm test             # contratos, gateway, gerador da rede, dados sintéticos e mapeamentos da QP03; não precisa de Docker
npm run coverage     # falha se menos de 90% das funções forem cobertas
```

Análise estática dos contratos, com o [Slither](https://github.com/crytic/slither) instalado:

```bash
cd contracts && npx hardhat clean && npx hardhat compile && slither . --ignore-compile --filter-paths node_modules
```

O Slither aponta o uso de `block.timestamp` (severidade baixa). É esperado: a validade das políticas depende do horário do bloco.

## Experimento de interoperabilidade (QP03)

Com o ambiente no ar (`npm run poc:subir`):

```bash
npm run qp03 -- --pacientes 3    # ensaio
npm run qp03                     # medição completa, com os 100 pacientes
```

Os resultados (CSV e `resumo.md`) ficam em `experiments/qp03-interoperabilidade/resultados/`. As definições estão no [protocolo](experiments/qp03-interoperabilidade/PROTOCOLO.md). Se a medição for interrompida, repita o comando: ela continua de onde parou. `--sem-rede` confere só os mapeamentos, sem os serviços.

## Experimento de desempenho (QP04)

Só em Linux x64, com o Docker Engine nativo. **Apaga a rede atual da PoC**, com os dados carregados: cada número de validadores usa uma rede nova.

```bash
npm run qp04:bateria -- --apagar-rede --ensaio --validadores 10   # a máquina comporta 10?
npm run qp04:bateria -- --apagar-rede --ensaio                    # ensaio com 4, 7 e 10
npm run qp04:bateria -- --apagar-rede                             # medição oficial
```

A medição oficial exige os valores dos estudos em `experiments/qp04-desempenho/referencias.json`. Se for interrompida, repita o comando: ela continua de onde parou. Os resultados ficam em `experiments/qp04-desempenho/resultados/`, e as definições, no [protocolo](experiments/qp04-desempenho/PROTOCOLO.md).

## Estrutura

```text
contracts/       contratos em Solidity, testes e scripts de implantação
gateway/         API REST (núcleo, portas e adaptadores) e página web
synthetic-data/  geração, seleção e carga dos pacientes sintéticos
infra/           Docker Compose, geração da rede e configuração do IPFS
experiments/     experimentos do Capítulo 5
scripts/         verificação do ambiente
tests/           casos de teste de aceitação
docs/            requisitos e decisões
```

## Documentação

- [Visão de implantação](docs/implantacao.png), em [LaTeX](docs/implantacao.tex) para a tese e em [draw.io](docs/implantacao.drawio)
- [Requisitos da PoC](docs/REQUISITOS-POC-REHAB.md)
- [Decisões (ADRs) e pendências](docs/decisoes/README.md)

## Fluxo de desenvolvimento

- `main` guarda só versões estáveis, marcadas com *tag*. Os experimentos rodam sempre a partir de uma *tag*.
- `dev` é a branch de integração. Trabalhos maiores saem dela em branches `feat/...` e voltam por *pull request*.
- `docs` é a branch de trabalho da documentação. Sai de `dev` e volta para ela, para que cada versão do código leve a documentação correspondente.
- As mensagens de commit seguem o padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/).
- Toda mudança em relação aos requisitos é decidida antes de ser implementada e registrada como ADR.

## Licença

[MIT](LICENSE)
