# ADR 017: volume e seleção dos dados sintéticos

- **Status:** aceita em 28/12/2026
- **Relaciona-se a:** RF4; seção 11 do documento de requisitos

## Contexto

100 pacientes do Synthea geram cerca de 42 mil recursos dos quatro tipos usados na PoC. Cada envio usa duas transações, então carregar tudo levaria mais de uma hora. Os 10 mil pacientes citados no documento dariam cerca de 4 milhões de recursos.

## Decisão

O padrão é de **100 pacientes com até 50 recursos clínicos cada**, dos atendimentos mais recentes para os mais antigos, além do cadastro do paciente. São 5.084 recursos. Os dois números são configuráveis.

## Detalhes

- **Reprodutível:** a versão do Synthea (com SHA-256), a semente, a data de referência, a data final, o fuso e o idioma são fixos. O `manifesto.json` traz o SHA-256 dos dados, que deve ser igual em qualquer máquina e data. Com os valores padrão, começa com `ba9c28940ce7`, e o comando falha se der outro valor. A data final foi incluída em 29/12/2026: sem ela, o Synthea simula até o instante da execução, e 3 dos 100 pacientes mudavam a cada dia.
- **Referências:** as que apontam para recursos carregados são mantidas. As de médicos e instituições do Synthea viram identificador e nome, porque esses recursos não existem na PoC.
- **Envio:** cada paciente envia os próprios dados, autenticado, pela mesma API usada por qualquer cliente. O gateway atribui novos identificadores aos recursos clínicos, e a carga ajusta as referências.
- **Recusa esperada:** um dos 100 cadastros usa o idioma `vi`, que não está no conjunto recomendado pelo FHIR, e o validador HAPI o recusa. Os dados clínicos desse paciente são carregados normalmente.
- **Conferência:** `npm run dados:conferir` lê a blockchain e confirma que todo recurso registrado tem o seu evento de auditoria.
