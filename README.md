# REHAB PoC

Prova de conceito da **REHAB**, arquitetura de referência para aplicações de eHealth centradas no paciente. A REHAB combina HL7 FHIR, para interoperabilidade, com blockchain permissionada e contratos inteligentes, para que o próprio paciente controle quem acessa seus dados.

A PoC faz parte da tese de doutorado de Maurício Moreira Neto (MDCC-UFC). **Usa apenas dados sintéticos: nunca coloque dados reais de pacientes aqui.**

## Estado atual

- [x] **M0. Fundação:** rede Besu/QBFT, IPFS privado e validador HAPI FHIR em Docker Compose
- [x] **M1. Contratos:** consentimento, auditoria e registro de recursos
- [ ] **M2. Gateway:** API REST, autenticação e fluxos de concessão, acesso, auditoria e revogação
- [ ] **M3. Segurança e RF6:** cifragem, compromissos, OpenBao, correção e eliminação
- [ ] **M4. Dados e implantação:** Synthea, *bootstrap* completo e diagrama de implantação
- [ ] **M5. Interoperabilidade (QP03)**
- [ ] **M6. Desempenho (QP04)**

Os casos de aceitação CT-01 a CT-17 são de ponta a ponta e dependem do gateway. Por enquanto, os testes dos contratos verificam a parte que cabe a eles em CT-01 a CT-08.

## Como executar

Requisitos: Docker com Compose, Node.js 22 ou superior e `curl`.

```bash
bash scripts/check-env.sh        # confere as ferramentas
npm ci                           # instala as dependências
npm run rede:subir               # gera a rede, sobe os contêineres e espera ficarem prontos
npm run contratos:implantar      # implanta os contratos
npm run contratos:fumaca         # percorre os fluxos nos contratos implantados
npm run rede:parar               # para o ambiente e mantém os dados
npm run rede:parar -- --limpar   # para e apaga a rede, as chaves e os dados
```

Para outra quantidade de validadores, gere a rede antes de subir:

```bash
npm run rede:gerar -- --validadores 7 --periodo 1
```

Depois de gerada a rede, `docker compose` também funciona dentro de `infra/`.

| Serviço | Endereço local |
|---|---|
| Besu, validadores 1 a N (JSON-RPC) | `http://127.0.0.1:8545` em diante |
| IPFS, nós 1 e 2 (API) | `http://127.0.0.1:5001` e `5002` |
| HAPI FHIR (só validação) | `http://127.0.0.1:8081/fhir` |

As chaves em `infra/generated/` são de desenvolvimento, ficam em claro e estão fora do Git.

## Testes

```bash
npm test             # contratos e gerador da rede; não precisa de Docker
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
infra/       Docker Compose, geração da rede e configuração do IPFS
scripts/     verificação do ambiente
docs/        requisitos e decisões
```

As pastas `gateway/`, `fhir/`, `synthetic-data/`, `experiments/` e `tests/acceptance/` serão criadas nos marcos correspondentes.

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
