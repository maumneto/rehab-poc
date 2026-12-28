# REHAB PoC

Prova de conceito da **REHAB**, arquitetura de referência para aplicações de eHealth centradas no paciente. A REHAB combina HL7 FHIR, para interoperabilidade, com blockchain permissionada e contratos inteligentes, para que o próprio paciente controle quem acessa seus dados.

A PoC faz parte da tese de doutorado de Maurício Moreira Neto (MDCC-UFC). **Usa apenas dados sintéticos: nunca coloque dados reais de pacientes aqui.**

## Estado atual

- [x] **M0. Fundação:** rede Besu/QBFT, IPFS privado, Keycloak e validador HAPI FHIR em Docker Compose
- [x] **M1. Contratos:** consentimento, auditoria e registro de recursos
- [x] **M2. Gateway:** API REST, autenticação, cifragem e fluxos de envio, concessão, acesso, auditoria e revogação
- [x] **M3. Segurança e RF6:** OpenBao, TLS, correção e eliminação
- [ ] **M4. Dados e implantação:** Synthea, *bootstrap* completo e diagrama de implantação
- [ ] **M5. Interoperabilidade (QP03)**
- [ ] **M6. Desempenho (QP04)**

Os 17 casos de aceitação (CT-01 a CT-17) são executados de ponta a ponta.

## Como executar

Requisitos: Docker com Compose, Node.js 22 ou superior e `curl`. Reserve ao menos 5 GB de memória para o Docker.

```bash
bash scripts/check-env.sh        # confere as ferramentas
npm ci                           # instala as dependências
npm run rede:subir               # gera a rede, sobe os contêineres e espera ficarem prontos
npm run contratos:implantar      # implanta os contratos
npm run gateway                  # inicia a API em https://127.0.0.1:3000; deixe este terminal aberto
```

Em outro terminal:

```bash
npm run aceitacao                # executa CT-01 a CT-17 e grava o relatório
npm run rede:parar               # para o ambiente e mantém os dados
npm run rede:parar -- --limpar   # para e apaga a rede, as chaves e os dados
```

O relatório de cada execução fica em `tests/acceptance/relatorios/`, em Markdown e JSON, com o resultado de cada caso e os dados da máquina. A pasta está fora do Git.

O CT-15 altera um arquivo dentro do contêiner `ipfs-node-1`, e o CT-17 desliga e religa um validador. Por isso, não rode a aceitação durante uma medição.

A cada início do HAPI, o `rede:subir` faz uma primeira validação, que pode levar alguns minutos em máquinas com pouca memória. Se o contêiner do HAPI reiniciar, rode `npm run rede:subir` de novo antes de usar o gateway.

Se algo não responder, rode `npm run diagnostico`. Ele grava o estado dos contêineres em `logs/diagnostico.txt`, sem senhas nem chaves.

Depois de implantar os contratos de novo, reinicie o gateway. Para testar só os contratos, sem o gateway, use `npm run contratos:fumaca`.

Para outra quantidade de validadores, gere a rede antes de subir:

```bash
npm run rede:gerar -- --validadores 7 --periodo 1
```

Depois de gerada a rede, `docker compose` também funciona dentro de `infra/`.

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

Todas as rotas exigem token do Keycloak, menos `/health` e `/metrics`. Erros em `/fhir` voltam como `OperationOutcome`.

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
| `GET /audit` | Lista os eventos do paciente, com `limit` e `offset` |
| `GET /health` e `GET /metrics` | Saúde dos serviços e métricas do Prometheus |

Tipos aceitos: `Patient`, `Observation`, `Condition` e `Encounter`. Os usuários de teste e suas senhas estão em `infra/generated/contas.json`.

## Testes

```bash
npm test             # contratos, gateway e gerador da rede; não precisa de Docker
npm run coverage     # falha se menos de 90% das funções forem cobertas
```

Análise estática dos contratos, com o [Slither](https://github.com/crytic/slither) instalado:

```bash
cd contracts && npx hardhat clean && npx hardhat compile && slither . --ignore-compile --filter-paths node_modules
```

O Slither aponta o uso de `block.timestamp` (severidade baixa). É esperado: a validade das políticas depende do horário do bloco.

## Estrutura

```text
contracts/   contratos em Solidity, testes e scripts de implantação
gateway/     API REST: núcleo, portas e adaptadores
infra/       Docker Compose, geração da rede e configuração do IPFS
scripts/     verificação do ambiente
tests/       casos de teste de aceitação
docs/        requisitos e decisões
```

As pastas `fhir/`, `synthetic-data/` e `experiments/` serão criadas nos marcos correspondentes.

## Documentação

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
