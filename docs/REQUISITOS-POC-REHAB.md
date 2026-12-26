# Especificação da Prova de Conceito (PoC) da REHAB

> **Documento:** requisitos e especificação de implementação da PoC da arquitetura de referência REHAB
> **Base:** Capítulo 4 da tese (versão de 24/12/2026), especialmente as Seções de Requisitos, Decisões Arquiteturais, Camadas, Mecanismo de Compartilhamento, Propriedades de Segurança e Plano de Instanciação e Avaliação
> **Autor da tese:** Maurício Moreira Neto (MDCC-UFC)
> **Status:** rascunho para implementação (rev. 25/12/2026: ambientes de desenvolvimento e de experimento; latência de rede como fator da QP04)

---

## Como ler este documento

Este documento mistura dois tipos de conteúdo, sempre identificados:

| Marcador | Significado |
|---|---|
| 📘 **Tese** | Vem diretamente do texto da tese (requisito, decisão, fluxo ou métrica). Não deve ser alterado sem alterar a tese. |
| 🛠️ **Proposta** | Decisão de implementação sugerida para a PoC. A tese deixa a escolha para a instanciação; pode ser trocada sem mudar a tese. |
| ⚠️ **Decisão pendente** | Ponto em que a tese não define o suficiente para implementar, ou em que há uma tensão no texto. Precisa de decisão do autor antes ou durante a implementação. |

---

## Sumário

1. [Objetivo e escopo da PoC](#1-objetivo-e-escopo-da-poc)
2. [Requisitos herdados da tese](#2-requisitos-herdados-da-tese)
3. [Decisões arquiteturais herdadas](#3-decisões-arquiteturais-herdadas)
4. [Arquitetura da PoC (camadas e componentes)](#4-arquitetura-da-poc-camadas-e-componentes)
5. [Pilha tecnológica proposta](#5-pilha-tecnológica-proposta)
6. [Modelo de dados](#6-modelo-de-dados)
7. [Contratos inteligentes](#7-contratos-inteligentes)
8. [API do gateway](#8-api-do-gateway)
9. [Fluxos funcionais](#9-fluxos-funcionais)
10. [Segurança e criptografia](#10-segurança-e-criptografia)
11. [Dados sintéticos](#11-dados-sintéticos)
12. [Casos de teste de aceitação (RF1–RF6)](#12-casos-de-teste-de-aceitação-rf1rf6)
13. [Instrumentação para os experimentos (QP03 e QP04)](#13-instrumentação-para-os-experimentos-qp03-e-qp04)
14. [Implantação, infraestrutura e ambientes](#14-implantação-infraestrutura-e-ambientes)
15. [Estrutura do repositório](#15-estrutura-do-repositório)
16. [Fora de escopo e limitações declaradas](#16-fora-de-escopo-e-limitações-declaradas)
17. [Decisões pendentes](#17-decisões-pendentes)
18. [Plano de implementação em marcos](#18-plano-de-implementação-em-marcos)
19. [Rastreabilidade](#19-rastreabilidade)

---

## 1. Objetivo e escopo da PoC

📘 **Tese.** A REHAB será instanciada em uma PoC que implemente as cinco camadas com tecnologias de código aberto: um servidor de recursos HL7 FHIR, uma blockchain permissionada com consenso tolerante a falhas bizantinas, os contratos inteligentes de consentimento e de auditoria, o armazenamento fora da cadeia em IPFS e um gateway de API REST. A PoC deve:

- [ ] executar os quatro fluxos do mecanismo de compartilhamento: **concessão, acesso, auditoria e revogação** (mais a **eliminação**, ligada ao RF6);
- [ ] permitir verificar, por casos de teste, que os requisitos **RF1 a RF6** são atendidos;
- [ ] usar **apenas dados clínicos sintéticos**: nenhum dado real de paciente é tratado;
- [ ] servir de base para os dois experimentos do Capítulo 5: **interoperabilidade (QP03)** e **desempenho (QP04)**.

### 1.1 Papel da PoC na tese

| Etapa do ProSA-RA | Papel da PoC |
|---|---|
| RA-3 (representação) | Gera a **visão de implantação**, prometida no Cap. 4 para ser produzida com a PoC. |
| RA-4 (avaliação) | Instancia a arquitetura e produz evidência para a QP02 (fluxos), a QP03 (interoperabilidade) e a QP04 (desempenho). |

### 1.2 Atores

| Ator | Descrição | Cliente na PoC |
|---|---|---|
| Paciente | Titular dos dados; concede, revoga e audita acessos | Aplicativo do paciente (CLI ou web simples) |
| Médico | Consome dados mediante autorização | Portal do médico (CLI ou web simples) |
| Cuidador | Consome dados mediante autorização | Mesmo cliente do médico, com outro papel |
| Sistema de eHealth externo | Troca dados com a REHAB via FHIR | Cliente FHIR de teste (scripts) |
| Instituição do consórcio | Opera nós validadores | Nós da rede blockchain |

---

## 2. Requisitos herdados da tese

📘 **Tese (Tabela 9 do Cap. 4).** A coluna "Como a PoC atende" é 🛠️ proposta.

### 2.1 Requisitos funcionais

| ID | Requisito (tese) | Como a PoC atende |
|---|---|---|
| **RF1** | O paciente pode conceder acesso a dados de saúde específicos, delimitado por tipo de recurso e destinatário. | Função `grantConsent(grantee, resourceTypes[], validUntil)` no `ConsentContract`; endpoint `POST /consents`. |
| **RF2** | O paciente pode revogar a qualquer momento um acesso concedido anteriormente. | Função `revokeConsent(policyId)`; endpoint `DELETE /consents/{id}`; efeito imediato após finalidade do bloco. |
| **RF3** | Todo acesso aos dados do paciente é registrado no livro-razão como um evento auditável. | `AuditContract.logAccess(...)` chamado pelo gateway a cada leitura (permitida **ou negada**); endpoint `GET /audit`. |
| **RF4** | Os dados de saúde são trocados entre sistemas heterogêneos por meio do modelo de dados HL7 FHIR. | Toda entrada e saída clínica em recursos FHIR R4 (JSON), validados antes da gravação. |
| **RF5** | As decisões de acesso são aplicadas por contratos inteligentes, sem autoridade central de confiança. | O gateway **não decide**: consulta `ConsentContract.checkAccess(...)` e só entrega se o contrato retornar `true`. |
| **RF6** | Os conteúdos clínicos podem ser corrigidos ou eliminados a pedido do titular sem comprometer a integridade do registro na cadeia. | Conteúdo cifrado no IPFS (remoção com *unpin* e *garbage collection*) mais destruição da chave do conteúdo; na cadeia fica apenas um compromisso com chave (HMAC), que se torna inverificável. |

### 2.2 Requisitos não funcionais

| ID | Requisito (tese) | Como a PoC atende / como é medido |
|---|---|---|
| **RNF1** | Confidencialidade: conteúdos clínicos protegidos contra divulgação não autorizada. | Cifragem AES-256-GCM antes do IPFS; descriptografia só após autorização do contrato; TLS em todas as interfaces. |
| **RNF2** | Integridade: registros não podem ser alterados sem detecção. | Compromisso do conteúdo gravado na cadeia e verificado a cada leitura; imutabilidade do livro-razão. |
| **RNF3** | Interoperabilidade: a camada de dados segue um padrão reconhecido. | HL7 FHIR R4; validação de conformidade com o validador oficial. Medido no experimento QP03. |
| **RNF4** | Desempenho: o custo do controle de acesso fica em limites aceitáveis para uso clínico. | Medido no experimento QP04 (latência, vazão, CPU e memória). |
| **RNF5** | Reusabilidade: componentes e interfaces independentes de plataforma. | Interfaces entre camadas definidas por contratos de API e por interfaces de adaptador (*ports and adapters*); a plataforma blockchain fica atrás de um adaptador substituível. |

---

## 3. Decisões arquiteturais herdadas

📘 **Tese (Tabela 10 do Cap. 4).** A implementação **deve** respeitar estas decisões.

| ID | Decisão (tese) | Implicação para a PoC |
|---|---|---|
| **DA1** | HL7 FHIR como modelo de dados de todo o conteúdo clínico. | Nenhum formato proprietário no caminho principal. O formato proprietário existe **apenas** como linha de base do experimento QP03. |
| **DA2** | Blockchain permissionada operada por um consórcio. | Rede privada com nós conhecidos (mínimo de 4 validadores). |
| **DA3** | Consenso BFT da família do PBFT. | A plataforma deve oferecer consenso BFT com finalidade determinística (ver ⚠️ P-01). |
| **DA4** | Conteúdo clínico fora da cadeia, cifrado; na cadeia apenas *hashes*/compromissos e metadados. | IPFS para o conteúdo; na cadeia, CID, compromisso e metadados de acesso, **nunca** dado clínico em claro. |
| **DA5** | Consentimento como política em contrato inteligente, avaliada a cada requisição, por atributos (destinatário, tipo de recurso, validade). | Modelo tipo ABAC no contrato; avaliação a cada leitura, sem cache de decisão no gateway. |
| **DA6** | Cada requisição vinculada a uma identidade verificável (DID ou OAuth2) antes da decisão. | Autenticação obrigatória no gateway; mapeamento da identidade para o endereço na blockchain (ver ⚠️ P-03). |

---

## 4. Arquitetura da PoC (camadas e componentes)

📘 **Tese.** Cinco camadas mais uma preocupação transversal. Cada camada se comunica apenas com as camadas imediatamente acima e abaixo.

```text
┌───────────────────────────────────────────────────────────────────────┐
│ 1. PARTES INTERESSADAS                                                │
│   App do paciente │ Portal do médico │ App do cuidador │ Sist. externo│
├───────────────────────────────────────────────────────────────────────┤  ┌──────────────┐
│ 2. APLICAÇÃO                                                          │  │ TRANSVERSAL: │
│   Gateway de API (REST) │ Interface de consentimento │ Autenticação   │  │ segurança e  │
├───────────────────────────────────────────────────────────────────────┤  │ auditoria    │
│ 3. INTEROPERABILIDADE (HL7 FHIR)                                      │  │              │
│   Servidor/fachada FHIR │ Recursos FHIR │ Validação e terminologia    │  │ criptografia │
├───────────────────────────────────────────────────────────────────────┤  │ integridade  │
│ 4. CONFIANÇA (BLOCKCHAIN)                                             │  │ gestão de    │
│   ConsentContract │ AuditContract │ Livro-razão permissionado │ BFT   │  │ chaves       │
├───────────────────────────────────────────────────────────────────────┤  │ registro de  │
│ 5. ARMAZENAMENTO                                                      │  │ acessos      │
│   IPFS (conteúdo cifrado) │ Na cadeia: CID, compromisso, metadados    │  └──────────────┘
└───────────────────────────────────────────────────────────────────────┘
```

### 4.1 Componentes e responsabilidades

| Camada | Componente | Responsabilidade | Implementação 🛠️ |
|---|---|---|---|
| Partes interessadas | App do paciente | Concede/revoga, consulta auditoria, envia e elimina dados | CLI + página web mínima |
| Partes interessadas | Portal do médico | Solicita recursos do paciente | CLI + página web mínima |
| Partes interessadas | Sistema externo | Envia e recebe recursos FHIR | Scripts de teste |
| Aplicação | Gateway de API | Ponto único de entrada; orquestra as camadas | Serviço REST |
| Aplicação | Interface de consentimento | Traduz decisões do paciente em transações | Módulo do gateway |
| Aplicação | Autenticação | Vincula a requisição a uma identidade | Provedor OAuth2/OIDC (ver P-03) |
| Interoperabilidade | Servidor/fachada FHIR | Expõe a API FHIR REST | Ver ⚠️ P-02 |
| Interoperabilidade | Validação e terminologia | Verifica conformidade com perfis e conjuntos de valores | Validador oficial HL7 |
| Confiança | `ConsentContract` | Guarda as políticas e decide o acesso | Contrato inteligente |
| Confiança | `AuditContract` | Registra os eventos de acesso | Contrato inteligente |
| Confiança | `ResourceRegistry` 🛠️ | Liga o recurso ao CID, ao compromisso e ao titular | Contrato inteligente (pode ser parte do `ConsentContract`) |
| Confiança | Livro-razão + consenso | Replicação e finalidade | Rede permissionada BFT |
| Armazenamento | IPFS | Guarda o conteúdo cifrado | Nó(s) IPFS privado(s) |
| Transversal | Serviço de chaves | Gera, guarda e destrói as chaves de conteúdo | Cofre de segredos (ver §10) |

---

## 5. Pilha tecnológica proposta

🛠️ **Proposta.** A tese exige apenas "tecnologias de código aberto" e uma plataforma "entre as que predominam nos estudos analisados" com consenso da família do PBFT.

| Elemento | Proposta | Alternativa | Justificativa |
|---|---|---|---|
| Blockchain | **Hyperledger Besu** com consenso **QBFT** | Hyperledger Fabric 3.x com **SmartBFT** | O Besu aparece entre os estudos da revisão (Phuyal et al., 2026); o QBFT é BFT com finalidade imediata, tolera *f* falhas em 3*f*+1 nós e usa contratos em Solidity. O Fabric também aparece na revisão. Ver ⚠️ P-01. |
| Contratos | Solidity + **Hardhat** ou Foundry | Chaincode em Go (se for Fabric) | Ferramentas maduras de teste e implantação. |
| Servidor FHIR | **HAPI FHIR** (R4) | — | Implementação de referência em código aberto. |
| Validação FHIR | Validador oficial HL7 (`validator_cli`) ou `$validate` do HAPI | — | Mede a conformidade no experimento QP03. |
| Armazenamento | **IPFS Kubo** em rede privada (*swarm key*) | — | A rede privada evita expor CIDs na rede pública. |
| Gateway | **TypeScript/Node.js** (NestJS ou Fastify) + `ethers.js` | Python (FastAPI) + `web3.py` | Ecossistema forte para Ethereum/Besu. |
| Autenticação | **Keycloak** (OAuth2/OIDC) | DID (`did:ethr`) com VC | Satisfaz a DA6 com o menor esforço; a tese deixa DID/OAuth2 a cargo da instanciação. |
| Chaves | **HashiCorp Vault** (modo dev na PoC) | Chaves em arquivo cifrado | Permite destruir chaves (RF6). |
| Dados sintéticos | **Synthea** (saída FHIR R4) | — | Gera pacientes realistas sem dados reais. |
| Carga/benchmark | **Hyperledger Caliper** (camada blockchain) + **k6** (ponta a ponta via gateway) | JMeter | O Caliper suporta Besu e Fabric. |
| Métricas | **Prometheus** + **Grafana** + **cAdvisor** | `docker stats` em script | CPU e memória por nó (QP04). |
| Orquestração | **Docker Compose** | Kubernetes (kind) | Reprodutível em uma máquina. |

---

## 6. Modelo de dados

### 6.1 Recursos FHIR mínimos

📘 **Tese.** A camada de interoperabilidade trata recursos como Patient, Observation, Condition e Encounter.

| Recurso FHIR R4 | Uso na PoC |
|---|---|
| `Patient` | Identidade clínica do titular |
| `Practitioner` | Identidade clínica do médico |
| `RelatedPerson` | Cuidador |
| `Observation` | Recurso principal dos fluxos e experimentos (sinais vitais, exames) |
| `Condition` | Diagnósticos |
| `Encounter` | Atendimentos |
| `Consent` 🛠️ | **Representação FHIR, opcional e espelhada, da política**; a fonte de verdade continua sendo o contrato (ver P-04) |
| `AuditEvent` 🛠️ | Exposição FHIR, opcional, dos eventos do `AuditContract` |

### 6.2 Dados na cadeia

📘 **Tese.** Na cadeia: estado do consentimento, registro de acessos, CIDs e compromissos criptográficos; nunca conteúdo clínico.

```text
Policy {
  policyId        bytes32      // hash(patient, grantee, nonce)
  patient         address      // titular
  grantee         address      // destinatário (médico/cuidador/sistema)
  resourceTypes   bytes32[]    // ex.: keccak256("Observation")
  validFrom       uint64       // timestamp
  validUntil      uint64       // timestamp (0 = sem expiração; ver P-05)
  status          enum { ACTIVE, REVOKED }
  createdAt       uint64
  revokedAt       uint64
}

ResourceRecord {
  resourceId      bytes32      // hash do id lógico FHIR
  patient         address
  resourceType    bytes32
  cid             string       // CID do conteúdo cifrado no IPFS
  commitment      bytes32      // HMAC-SHA256(kc, conteúdo cifrado); ver §10
  version         uint32       // correções geram nova versão (RF6)
  status          enum { ACTIVE, ERASED }
}

AuditEvent (event + armazenamento) {
  requester       address
  patient         address
  resourceId      bytes32
  action          enum { READ, GRANT, REVOKE, WRITE, ERASE }
  decision        enum { PERMIT, DENY }
  timestamp       uint64
}
```

> ⚠️ **Privacidade dos metadados.** Endereços e tipos de recurso na cadeia são metadados pessoais. Na PoC eles ficam em rede permissionada (DA2). Nenhum identificador clínico em claro (nome, CPF, id FHIR legível) vai para a cadeia; usar apenas *hashes* ou pseudônimos.

### 6.3 Dados fora da cadeia (IPFS)

- Conteúdo: o recurso FHIR serializado em JSON, **cifrado** (AES-256-GCM), com envelope `{alg, iv, ciphertext, tag, keyId}`.
- Nunca enviar ao IPFS um JSON FHIR em claro.

---

## 7. Contratos inteligentes

📘 **Tese.** Dois contratos: consentimento (política) e auditoria. 🛠️ Interfaces propostas em Solidity.

### 7.1 `ConsentContract`

```solidity
interface IConsentContract {
    event ConsentGranted(bytes32 indexed policyId, address indexed patient, address indexed grantee);
    event ConsentRevoked(bytes32 indexed policyId, address indexed patient);

    function grantConsent(address grantee, bytes32[] calldata resourceTypes,
                          uint64 validFrom, uint64 validUntil) external returns (bytes32 policyId);
    function revokeConsent(bytes32 policyId) external;            // apenas o titular
    function checkAccess(address patient, address grantee,
                         bytes32 resourceType) external view returns (bool);
    function getPolicies(address patient) external view returns (bytes32[] memory);
}
```

Regras obrigatórias:

- [ ] Somente o **titular** (`msg.sender == patient`) concede e revoga.
- [ ] `checkAccess` retorna `true` somente se existir política `ACTIVE`, com `grantee` igual, `resourceType` contido e `validFrom ≤ now ≤ validUntil`.
- [ ] A revogação é imediata para toda verificação feita após a finalidade do bloco que a contém.
- [ ] Revogar não apaga a política (fica `REVOKED`) nem os registros de auditoria (📘 tese).

### 7.2 `AuditContract`

```solidity
interface IAuditContract {
    event AccessLogged(address indexed requester, address indexed patient, bytes32 resourceId,
                       uint8 action, uint8 decision, uint64 timestamp);

    function logAccess(address requester, address patient, bytes32 resourceId,
                       uint8 action, uint8 decision) external;   // apenas gateways autorizados
    function getEvents(address patient, uint256 offset, uint256 limit)
        external view returns (/* AuditEvent[] */);
}
```

- [ ] Somente contas autorizadas (gateways do consórcio) chamam `logAccess`.
- [ ] Registrar **também os acessos negados**: a auditoria de tentativas é importante para o paciente.
- [ ] O paciente consulta os próprios eventos (RF3).

### 7.3 `ResourceRegistry` 🛠️

```solidity
interface IResourceRegistry {
    function registerResource(bytes32 resourceId, bytes32 resourceType,
                              string calldata cid, bytes32 commitment) external; // titular ou gateway em nome dele
    function updateResource(bytes32 resourceId, string calldata cid, bytes32 commitment) external; // correção (RF6)
    function eraseResource(bytes32 resourceId) external;      // eliminação (RF6)
    function getResource(bytes32 resourceId) external view returns (/* ResourceRecord */);
}
```

### 7.4 Requisitos de qualidade dos contratos

- [ ] Cobertura de testes unitários ≥ 90% das funções públicas.
- [ ] Testes de controle de acesso (não titular não concede nem revoga; conta não autorizada não registra auditoria).
- [ ] Análise estática (ex.: Slither) sem achados de severidade alta.
- [ ] Contratos sem *upgrade* na PoC (imutáveis), para simplificar a análise.

---

## 8. API do gateway

🛠️ **Proposta.** REST, JSON, TLS, autenticação *Bearer* (OIDC). As rotas `/fhir/*` seguem a especificação FHIR REST.

| Método | Rota | Ator | Fluxo | RF |
|---|---|---|---|---|
| `POST` | `/consents` | Paciente | Concessão | RF1 |
| `GET` | `/consents` | Paciente | Listar políticas | RF1 |
| `DELETE` | `/consents/{policyId}` | Paciente | Revogação | RF2 |
| `POST` | `/fhir/{type}` | Paciente / sistema externo | Envio de dado clínico | RF4 |
| `PUT` | `/fhir/{type}/{id}` | Paciente | Correção | RF6 |
| `GET` | `/fhir/{type}/{id}` | Médico / cuidador | Acesso | RF4, RF5 |
| `GET` | `/fhir/{type}?patient={id}` | Médico / cuidador | Busca | RF4, RF5 |
| `DELETE` | `/fhir/{type}/{id}` | Paciente | Eliminação | RF6 |
| `GET` | `/audit` | Paciente | Auditoria | RF3 |
| `GET` | `/health`, `/metrics` | Operação | Observabilidade | — |

Exemplo de concessão:

```json
POST /consents
{
  "grantee": "practitioner/123",
  "resourceTypes": ["Observation", "Condition"],
  "validFrom": "2027-02-01T00:00:00Z",
  "validUntil": "2027-03-01T00:00:00Z"
}
→ 201 { "policyId": "0x…", "txHash": "0x…", "blockNumber": 1234 }
```

Códigos de resposta:

- `403` quando o contrato nega o acesso (e o evento `DENY` é registrado);
- `409` em divergência de integridade (compromisso inválido);
- `410` para um recurso eliminado.

---

## 9. Fluxos funcionais

📘 **Tese (Figura 8 e texto da Seção de Mecanismo de Compartilhamento).** Os passos numerados correspondem aos da tese.

### 9.0 Envio de dado clínico (pré-condição dos fluxos; 🛠️ detalhado aqui)

1. O paciente ou um sistema externo envia o recurso FHIR ao gateway.
2. O gateway valida o recurso (camada de interoperabilidade). Se inválido: `422` com o `OperationOutcome`.
3. O gateway gera a chave de conteúdo `kc` (Vault), cifra o recurso e grava o envelope no IPFS, obtendo o CID.
4. O gateway calcula `commitment = HMAC-SHA256(kc_mac, ciphertext)`.
5. O gateway registra `(resourceId, type, CID, commitment)` no `ResourceRegistry`.

### 9.1 Concessão (passos 1–2)

```mermaid
sequenceDiagram
    actor P as Paciente
    participant G as Gateway
    participant C as ConsentContract
    P->>G: POST /consents (destinatário, tipos FHIR, validade)
    G->>C: grantConsent(...) [tx assinada pelo paciente]
    C-->>C: grava política no livro-razão (passo 2)
    G-->>P: 201 policyId
```

### 9.2 Acesso (passos 3–9) e auditoria (passo 10)

```mermaid
sequenceDiagram
    actor M as Médico
    participant G as Gateway
    participant C as ConsentContract
    participant A as AuditContract
    participant I as IPFS
    M->>G: GET /fhir/Observation/{id} (passo 3)
    G->>G: autentica (DA6)
    G->>C: checkAccess(paciente, médico, "Observation") (passo 4)
    C-->>G: permitido / negado (passo 5)
    alt negado
        G->>A: logAccess(..., DENY)
        G-->>M: 403
    else permitido
        G->>I: busca o conteúdo cifrado pelo CID (passo 6)
        I-->>G: conteúdo cifrado (passo 7)
        G->>G: verifica o compromisso e descriptografa (passo 8)
        G-->>M: recurso FHIR (passo 9)
        G->>A: logAccess(..., PERMIT) (passo 10)
    end
```

> 📘 **Integridade.** Uma divergência entre o compromisso calculado e o gravado indica adulteração e **interrompe a entrega**.

### 9.3 Revogação (passo 11)

1. O paciente chama `DELETE /consents/{policyId}`, que gera a transação `revokeConsent`.
2. Toda requisição posterior é negada no passo 4.
3. Os registros de auditoria anteriores **permanecem** (📘 tese).

### 9.4 Eliminação e correção (RF6)

📘 **Tese.** O conteúdo é removido do armazenamento fora da cadeia, e o valor na cadeia deixa de apontar para conteúdo recuperável. Recomenda-se o uso de compromissos com chave, cuja chave é descartada junto com o conteúdo.

- **Eliminação:**
  1. *unpin* e *garbage collection* no IPFS;
  2. destruição de `kc` e `kc_mac` no Vault;
  3. `eraseResource()` marca o recurso como `ERASED`;
  4. `GET` passa a responder `410`.
- **Correção:** nova versão cifrada → novo CID e novo compromisso → `updateResource()`; a versão anterior é eliminada como acima.

---

## 10. Segurança e criptografia

📘 **Tese (Tabela 11 do Cap. 4).** Mapeamento das propriedades de segurança aos mecanismos da PoC.

| Propriedade | Mecanismo na PoC | Verificação |
|---|---|---|
| Confidencialidade (RNF1) | AES-256-GCM por recurso; chave única por recurso; TLS 1.3 | Teste: o conteúdo do IPFS não é legível sem `kc` |
| Integridade (RNF2) | HMAC-SHA256 com chave na cadeia; verificação a cada leitura | Teste: adulterar o conteúdo no IPFS gera `409` |
| Controle pelo paciente (RF1, RF2, RF5) | `ConsentContract` avaliado a cada requisição | Testes RF1, RF2, RF5 (§12) |
| Autenticação (DA6) | OIDC (Keycloak); *token* mapeado para o endereço | Teste: sem *token* → `401` |
| Auditabilidade e não repúdio (RF3) | `AuditContract`; transações assinadas | Teste: todo acesso gera evento |
| Disponibilidade | 4 validadores QBFT (tolera *f* = 1) | Teste: derrubar 1 validador mantém a operação |
| Direito à eliminação (RF6) | Destruição de chave + remoção no IPFS | Teste RF6 (§12) |

### 10.1 Gestão de chaves

- 🛠️ Na PoC, o gateway descriptografa e entrega o recurso, como no passo 8 da tese; logo, **o gateway é um componente confiável** com acesso ao serviço de chaves. Isso deve ser declarado como premissa (ver ⚠️ P-06).
- Chaves dos pacientes (assinatura das transações): na PoC, contas gerenciadas pelo gateway em nome do usuário autenticado (*custodial*), ou carteira no cliente. Ver ⚠️ P-03.

### 10.2 Limitações declaradas na tese (não tentar resolver na PoC)

- Um destinatário autorizado pode copiar o que recebeu; a revogação vale só para acessos futuros.
- A segurança das chaves privadas depende do dispositivo e da instanciação.

---

## 11. Dados sintéticos

📘 **Tese.** Apenas dados sintéticos.

- [ ] Gerar pacientes com o **Synthea** (saída FHIR R4), com volume parametrizável (ex.: 100, 1.000 e 10.000 pacientes).
- [ ] Extrair os recursos `Patient`, `Observation`, `Condition` e `Encounter` dos *bundles*.
- [ ] Criar `Practitioner`/`RelatedPerson` sintéticos e associá-los a contas da rede.
- [ ] Versionar a semente (*seed*) e os parâmetros do Synthea para reprodutibilidade.
- [ ] Não versionar no Git os dados gerados (apenas o script de geração).

---

## 12. Casos de teste de aceitação (RF1–RF6)

📘 **Tese.** A PoC deve permitir verificar RF1 a RF6 por casos de teste. 🛠️ Casos propostos (formato *Dado / Quando / Então*).

| ID | Requisito | Cenário | Resultado esperado |
|---|---|---|---|
| CT-01 | RF1 | Paciente concede `Observation` ao Médico A; Médico A lê uma `Observation` | `200` + recurso FHIR válido |
| CT-02 | RF1 | Mesma política; Médico A lê uma `Condition` | `403` (tipo fora do escopo) |
| CT-03 | RF1 | Médico B (sem política) lê uma `Observation` | `403` |
| CT-04 | RF1 | Política expirada (`validUntil` no passado) | `403` |
| CT-05 | RF2 | Paciente revoga; Médico A tenta ler após a finalidade do bloco | `403` |
| CT-06 | RF2 | Terceiro (não titular) tenta revogar | transação revertida |
| CT-07 | RF3 | Após CT-01 e CT-03, paciente consulta `/audit` | eventos `PERMIT` e `DENY` presentes, com solicitante, recurso e instante |
| CT-08 | RF3 | Conta não autorizada chama `logAccess` | transação revertida |
| CT-09 | RF4 | Envio de `Observation` válida | `201`; recurso validado |
| CT-10 | RF4 | Envio de recurso inválido | `422` + `OperationOutcome` |
| CT-11 | RF4 | Sistema externo lê um recurso autorizado e o valida | conforme ao FHIR R4 |
| CT-12 | RF5 | Gateway com cache/política local alterada para "permitir tudo" | acesso continua negado se o contrato negar (decisão só no contrato) |
| CT-13 | RF6 | Paciente elimina um recurso; médico com política tenta ler | `410`; conteúdo ausente no IPFS; chave destruída |
| CT-14 | RF6 | Paciente corrige um recurso | nova versão legível; versão antiga irrecuperável |
| CT-15 | RNF2 | Conteúdo no IPFS adulterado | `409`; entrega interrompida |
| CT-16 | RNF1 | Leitura direta do CID no IPFS sem chave | conteúdo ilegível |
| CT-17 | Disponib. | 1 de 4 validadores desligado | fluxos CT-01 e CT-05 continuam |

Critério de aceite da PoC: **todos os CT-01 a CT-17 passam em execução automatizada** (CI ou script único).

---

## 13. Instrumentação para os experimentos (QP03 e QP04)

### 13.1 Experimento de interoperabilidade (QP03)

📘 **Tese.** Compara a troca de dados entre sistemas heterogêneos em duas configurações: com a camada FHIR da REHAB e com uma linha de base que usa um modelo de dados não padronizado.

| Métrica (tese) | Como medir na PoC 🛠️ |
|---|---|
| Proporção de registros trocados **sem perda de informação** | Ida e volta (sistema A → REHAB → sistema B); comparação campo a campo com o original |
| Proporção de recursos **aprovados na validação** de conformidade | Validador HL7 sobre os recursos recebidos |
| **Esforço de integração** de um novo sistema | Número de mapeamentos (campos ou regras) necessários para conectar um 3º sistema |

Requisitos de implementação:

- [ ] Implementar **dois sistemas de eHealth simulados** com modelos internos diferentes (ex.: um em formato relacional próprio e outro em JSON próprio).
- [ ] **Configuração FHIR:** cada sistema tem um adaptador próprio ↔ FHIR.
- [ ] **Linha de base:** modelo de dados proprietário (JSON não padronizado), com mapeamentos ponto a ponto entre os sistemas.
- [ ] Descrever a linha de base em detalhe para permitir a replicação (📘 ameaça à validade citada na tese). Ver ⚠️ P-07.

### 13.2 Experimento de desempenho (QP04)

📘 **Tese.** Mede o custo introduzido pela camada de confiança.

| Item | Definição (tese) |
|---|---|
| Métricas | Latência das transações de **concessão**, **verificação** e **revogação**; **vazão** (TPS); **CPU** e **memória** dos nós |
| Métrica especial | **Latência da revogação**: tempo até um acesso revogado passar a ser negado |
| Variáveis independentes | Número de **requisições concorrentes**; número de **nós validadores** |

🛠️ Desenho proposto:

| Fator | Níveis sugeridos |
|---|---|
| Requisições concorrentes | 10, 50, 100, 200, 500 |
| Nós validadores | 4, 7, 10 (3*f*+1 com *f* = 1, 2, 3) |
| **Latência de rede entre validadores** 🆕 | atraso `netem` **por nó** de 0 ms (linha de base), 20 ms, 50 ms e 100 ms (com *jitter* de ±10%); RTT ≈ 2 × atraso |
| Operações | grant, checkAccess (leitura ponta a ponta), revoke, logAccess |
| Repetições | ≥ 5 por combinação, com média, desvio padrão, p50, p95 e p99 |

**Por que a latência de rede é um fator.** Com todos os validadores em uma única máquina, a latência entre eles é praticamente zero, o que não representa um consórcio real, em que cada instituição está em um local diferente. O consenso BFT troca várias rodadas de mensagens por bloco, então a latência de rede afeta diretamente o tempo de finalidade e, com ele, a latência de concessão e de revogação. Injetar latência artificial aproxima o experimento de uma implantação geograficamente distribuída e transforma uma ameaça à validade em uma variável controlada.

> **Atenção à semântica do `netem`.** O atraso é aplicado na saída de **cada** contêiner validador; entre dois validadores, o tempo de ida e volta (RTT) é, portanto, cerca de **2 × o valor configurado**. No Cap. 5, sempre informar "atraso por nó" e o RTT resultante.

| `netem` por nó | RTT entre validadores | Cenário real equivalente | Âncora |
|---|---|---|---|
| 0 ms | ~0 ms | Todos os nós no mesmo *data center* (linha de base de laboratório) | — |
| 20 ms | ~40 ms | Consórcio interestadual no Brasil | RTT medido Fortaleza–São Paulo: 49 ms (Bragion et al., 2023) |
| 50 ms | ~100 ms | Enlaces longos (ex.: Brasil–EUA) | RTT medido Fortaleza–Miami: 79 ms (Bragion et al., 2023); atraso de 50 ms aplicado com `tc` ao Fabric (Guggenberger et al., 2022) |
| 100 ms | ~200 ms | Cenário pessimista / estresse (ex.: Brasil–Europa) | RTT Fortaleza–Europa: 164–191 ms (Bragion et al., 2023); atraso de 100 ± 10 ms aplicado ao Fabric (Chacko et al., 2021) |

Referências (somente trabalhos publicados e revisados por pares): Bragion et al. (*Internet of Things and Cyber-Physical Systems*, 2023), Guggenberger et al. (*Computers & Industrial Engineering*, 2022), Chacko et al. (SIGMOD 2021) e Zhang et al. (PrestigeBFT, ICDE 2024; emula atraso com `netem` em protocolo BFT, com 10 ± 5 ms).

> ⚠️ **Risco de medição.** Guggenberger et al. (2022) relatam que os resultados com atraso artificial via `tc` ficaram pouco confiáveis sob vazão alta. Por isso, no bloco B2, verificar o desvio padrão entre repetições e, se for alto, reduzir a concorrência fixa (100) antes de coletar os dados definitivos.

**Desenho para controlar o número de execuções.** O fatorial completo (5 níveis de concorrência × 3 de validadores × 4 de latência × 4 operações × 5 repetições = 1.200 execuções) é caro. Proposta em dois blocos:

| Bloco | Varia | Fixa | Execuções (× 4 operações × 5 rep.) |
|---|---|---|---|
| B1. Escalabilidade | Concorrência (5) × validadores (3) | Latência = 0 ms | 15 combinações |
| B2. Efeito da rede | Latência (4) × validadores (3) | Concorrência = 100 | 12 combinações |

As combinações com concorrência = 100 e latência = 0 ms (uma para cada número de validadores) aparecem nos dois blocos e servem de ponto de ligação entre eles; podem ser executadas uma única vez e reaproveitadas.

Requisitos de instrumentação:

- [ ] O Caliper mede latência e TPS das transações diretamente na rede.
- [ ] O k6 mede latência ponta a ponta via gateway (inclui IPFS, cifragem e validação).
- [ ] cAdvisor + Prometheus coletam CPU e memória por contêiner de nó.
- [ ] **Latência de revogação:** cliente dispara `revoke` em t0 e consulta `checkAccess` em laço; registra t1 da primeira negação; latência = t1 − t0.
- [ ] **Injeção de latência com `tc netem`** (Linux) na interface de rede de cada contêiner validador:
  - aplicar com `tc qdisc add dev eth0 root netem delay <D>ms <J>ms distribution normal`, em que *D* é o atraso e *J* o *jitter*;
  - os contêineres dos validadores precisam da *capability* `NET_ADMIN` e da ferramenta `iproute2` (ou aplicar o `tc` a partir de um contêiner auxiliar que compartilhe a rede do validador);
  - aplicar o atraso **apenas no tráfego entre validadores** (rede `besu-p2p`), não no tráfego cliente → gateway, para isolar o efeito sobre o consenso;
  - script `experiments/qp04-desempenho/netem.sh {apply|clear} <atraso> <jitter>`, chamado automaticamente pelo orquestrador de cada combinação;
  - **verificar** o atraso aplicado antes de cada bateria (ex.: `ping` entre dois validadores) e registrar o valor medido no CSV;
  - remover o `netem` (`clear`) ao fim de cada combinação, para que uma bateria não contamine a seguinte.
- [ ] Linha de comparação (🛠️ opcional, mas recomendada): mesmo fluxo de leitura **sem** a camada de confiança (controle de acesso local), para isolar o custo da blockchain.
- [ ] Exportar os resultados em CSV, com especificação de hardware e versões de software registradas em cada execução.

---

## 14. Implantação, infraestrutura e ambientes

🛠️ **Proposta.** A visão de implantação resultante deve ir para a tese (RA-3).

```text
docker-compose
├── besu-validator-1..N      (QBFT, rede privada)
├── ipfs-node-1..2           (Kubo, swarm privado)
├── hapi-fhir                (R4, validação)
├── keycloak                 (OIDC)
├── vault                    (chaves; modo dev)
├── gateway                  (API REST)
├── prometheus, grafana, cadvisor
└── (perfis) caliper, k6, synthea
```

Requisitos de implantação:

- [ ] `docker compose up` sobe o ambiente completo em uma máquina.
- [ ] Script de *bootstrap*: gera a gênese QBFT, implanta os contratos, cria usuários no Keycloak e carrega os dados sintéticos.
- [ ] Número de validadores parametrizável (necessário para a QP04).
- [ ] Versões de todas as imagens fixadas (*pinning*) para reprodutibilidade.
- [ ] Gerar o diagrama de implantação final para a tese.
- [ ] Os validadores ficam em uma rede Docker dedicada (`besu-p2p`), separada da rede de aplicação, para permitir a injeção de latência apenas no consenso (§13.2).

### 14.1 Ambientes

🛠️ **Decisão do autor (25/12/2026):** o código é desenvolvido no **MacBook Air** e os testes e experimentos são executados no **Dell G15 com Linux**.

| | Desenvolvimento | Experimentos |
|---|---|---|
| **Máquina** | MacBook Air (Apple Silicon, ARM64) | Dell G15 com Linux (x86-64) |
| **Docker** | Docker Desktop / OrbStack (com VM) | Docker Engine nativo |
| **Uso** | Escrever código, testes unitários dos contratos, testes de aceitação CT-01 a CT-17 com 4 validadores | QP03, QP04 e uma rodada final dos CT-01 a CT-17 |
| **Latência (`tc netem`)** | Não usar (o Docker no Mac roda em VM) | Sim |
| **Medições de desempenho** | **Nunca** usar como resultado | Fonte oficial dos resultados |

Requisitos para que o mesmo código rode nos dois ambientes:

- [ ] Imagens **multiarquitetura** (ARM64 e x86-64) ou, quando não houver, `platform:` explícito no Compose apenas no perfil de desenvolvimento.
- [ ] Dois perfis no Compose: `dev` (4 validadores, sem monitoramento pesado) e `experiment` (validadores parametrizáveis, Prometheus/cAdvisor, `NET_ADMIN` nos validadores).
- [ ] Nenhum caminho de arquivo ou comando específico de macOS nos scripts; scripts em `bash` compatível com Linux.
- [ ] O G15 recebe o código **apenas via Git** (`git clone`/`git pull` de uma *tag*), para que cada experimento esteja ligado a uma versão exata do código.
- [ ] Script `scripts/check-env.sh` que verifica as versões de Docker, Node, Java e k6 e a disponibilidade do `tc`, e falha se algo estiver ausente.

### 14.2 Protocolo de execução no Dell G15

Antes de cada sessão de experimentos:

- [ ] Ligado na **tomada** (nunca na bateria).
- [ ] Governador de CPU em `performance` (`cpupower frequency-set -g performance` ou equivalente) e suspensão/economia de energia desativadas.
- [ ] Sem aplicativos pesados abertos; de preferência, sessão sem interface gráfica.
- [ ] `docker compose down -v` e subida limpa do ambiente entre blocos (B1, B2).
- [ ] Execução de **aquecimento** descartada antes de cada bateria.
- [ ] Registro automático, em `experiments/results/<data>/env.json`, de: modelo da CPU, núcleos, RAM, distribuição, *kernel*, versões do Docker e das imagens (*digest*), *commit*/*tag* do repositório e níveis de latência medidos.
- [ ] Resultados exportados em CSV e copiados para fora da máquina (repositório ou armazenamento) ao fim de cada sessão.

---

## 15. Estrutura do repositório

🛠️ **Proposta.**

```text
rehab-poc/
├── README.md
├── docs/
│   ├── REQUISITOS-POC-REHAB.md      (este documento)
│   ├── decisoes/                     (ADRs; uma por decisão pendente resolvida)
│   └── implantacao.drawio
├── contracts/                        (Solidity + testes Hardhat/Foundry)
├── gateway/                          (API REST, adaptadores)
│   └── src/adapters/{ledger,storage,fhir,auth,keys}/
├── fhir/                             (perfis, configuração do HAPI)
├── synthetic-data/                   (scripts Synthea)
├── experiments/
│   ├── qp03-interoperabilidade/      (sistemas simulados, linha de base, scripts)
│   └── qp04-desempenho/              (Caliper, k6, coleta de métricas)
├── infra/                            (docker-compose, gênese, bootstrap)
└── tests/acceptance/                 (CT-01..CT-17)
```

> **RNF5 (reusabilidade):** o gateway depende de **interfaces** (`LedgerPort`, `StoragePort`, `FhirPort`, `AuthPort`, `KeyPort`), e não de implementações. Trocar Besu por Fabric deve exigir apenas um novo adaptador. Isso é evidência concreta para a reusabilidade defendida na tese.

---

## 16. Fora de escopo e limitações declaradas

- Avaliação de usabilidade com usuários (a RQ05/SUS foi retirada da tese).
- Acesso de emergência (*break-the-glass*): não definido na tese.
- Integração com sistemas hospitalares reais ou dados reais.
- Implantação multi-institucional real (o consórcio é simulado em uma máquina ou poucas VMs).
- Provas de conhecimento zero, credenciais verificáveis e recriptografia por procuração (citadas na revisão, mas não adotadas pela REHAB).
- Proteção contra cópia de dados por destinatários autorizados (limitação declarada na tese).
- Distribuição física dos validadores em máquinas ou instituições diferentes: a distância geográfica é **simulada** por latência artificial (§13.2), não reproduzida. Declarar como ameaça à validade no Cap. 5.

---

## 17. Decisões pendentes

| ID | Questão | Opções | Recomendação | Impacto na tese |
|---|---|---|---|---|
| **P-01** | Plataforma blockchain/consenso | Besu+QBFT · Fabric+SmartBFT | **Besu+QBFT** | Cap. 5 deve nomear a plataforma e justificar QBFT como "da família do PBFT" (coerente com DA3). |
| **P-02** | Papel do servidor FHIR vs. IPFS: o Cap. 4 diz que o "servidor de recursos FHIR **armazena** e fornece recursos", mas a DA4 coloca o conteúdo cifrado no IPFS | (a) gateway como **fachada FHIR**, com HAPI só para validação; (b) HAPI guarda só um índice não sensível; (c) HAPI guarda tudo e o IPFS guarda cópia cifrada | **(a)** | ⚠️ Ajustar o texto da Camada de Interoperabilidade para "expõe e valida", evitando contradição com a DA4. |
| **P-03** | Identidade e chaves dos usuários | OIDC + contas custodiadas · DID + carteira no cliente | **OIDC + custodiadas** na PoC | Declarar no Cap. 5; DID fica como trabalho futuro. |
| **P-04** | Espelhar o consentimento como recurso FHIR `Consent`? | Sim (interop.) · Não | **Sim, apenas leitura** | Reforça a QP03; a fonte de verdade continua sendo o contrato. |
| **P-05** | Política sem data de expiração é permitida? | Sim · Não | Permitir, com aviso | — |
| **P-06** | Confiança no gateway (ele descriptografa) | Gateway confiável · Descriptografia no cliente | **Gateway confiável** (fiel ao passo 8) | Declarar como premissa/limitação no Cap. 5. |
| **P-07** | Definição exata da linha de base da QP03 | JSON proprietário · CSV · HL7 v2 | **JSON proprietário** (fiel a "não padronizado") | Descrever no Cap. 5. |
| **P-08** | Critério do que é "aceitável para uso clínico" (RNF4) | Limiar fixo · Comparação com a literatura | **Comparar com os estudos da revisão** (George; Ferreira; Prayitno) | Definir antes de rodar a QP04, para evitar viés. |
| **P-09** | Valores de latência de rede da QP04 | 0/20/50/100 ms por nó | ✅ **Decidido (25/12/2026):** manter 0/20/50/100 ms por nó, ancorados em Bragion et al. (2023), Guggenberger et al. (2022) e Chacko et al. (2021). Não usar referências disponíveis apenas no arXiv. | Citar as âncoras no Cap. 5 e mencionar a latência simulada no plano de avaliação do Cap. 4 (texto a ser revisado pelo autor antes de entrar na tese). |

---

## 18. Plano de implementação em marcos

🛠️ **Proposta**, alinhada ao cronograma da tese (A3: implementação da PoC em fev–mar/2027; A4–A5: experimentos em mar–abr/2027).

| Marco | Entregas | Critério de pronto |
|---|---|---|
| **M0. Fundação** (Mac) | Repositório, decisões P-01 a P-09, `docker-compose` com Besu (4 nós) + IPFS + HAPI | `compose up` saudável |
| **M1. Contratos** | `ConsentContract`, `AuditContract`, `ResourceRegistry` + testes | Cobertura ≥ 90%; Slither limpo |
| **M2. Gateway** | Autenticação, envio, acesso, concessão, revogação, auditoria | CT-01 a CT-12 passam |
| **M3. Segurança e RF6** | Cifragem, compromissos, Vault, eliminação e correção | CT-13 a CT-17 passam |
| **M4. Dados e implantação** | Synthea, *bootstrap*, diagrama de implantação | Ambiente reprodutível do zero |
| **M5. QP03** (G15) | Sistemas simulados, linha de base, métricas | CSV de resultados |
| **M6. QP04** (G15) | Caliper, k6, coleta de CPU e memória, latência de revogação, injeção de latência (`tc netem`), protocolo do G15 | CSV dos blocos B1 e B2 + `env.json` + gráficos |

---

## 19. Rastreabilidade

| Requisito | Decisões | Componentes | Casos de teste | Experimento |
|---|---|---|---|---|
| RF1 | DA5 | ConsentContract, gateway | CT-01–04 | — |
| RF2 | DA5 | ConsentContract | CT-05, CT-06 | QP04 (latência de revogação) |
| RF3 | DA2 | AuditContract | CT-07, CT-08 | QP04 (logAccess) |
| RF4 | DA1 | Fachada/validação FHIR | CT-09–11 | QP03 |
| RF5 | DA5 | ConsentContract, gateway | CT-12 | — |
| RF6 | DA4 | ResourceRegistry, IPFS, Vault | CT-13, CT-14 | — |
| RNF1 | DA2, DA4, DA6 | Cifragem, autenticação | CT-16 | — |
| RNF2 | DA3, DA4 | Compromissos, livro-razão | CT-15 | — |
| RNF3 | DA1 | FHIR | CT-09–11 | QP03 |
| RNF4 | DA3 | Rede BFT | CT-17 | QP04 |
| RNF5 | DA6 | Portas e adaptadores | revisão de código | — |

---

*Documento derivado do Capítulo 4 da tese. Ao resolver uma decisão pendente, registre-a como ADR em `docs/decisoes/` e, quando indicado na coluna "Impacto na tese", atualize o texto correspondente.*
