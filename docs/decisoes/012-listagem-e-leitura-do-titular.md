# ADR 012: listagem de recursos e leitura pelo titular

- **Status:** aceita em 26/12/2026
- **Relaciona-se a:** RF4, RF5
- **Altera:** seção 7 do documento de requisitos (só acrescenta)

## Decisão

1. **`ResourceRegistry.getResources(patient)`** lista os recursos do paciente. A busca `GET /fhir/{type}?patient={id}` precisa disso, e a alternativa era um índice próprio em cada gateway.
2. **`checkAccess` devolve `true` quando o solicitante é o titular.** A regra fica no contrato, e não no gateway, para que a decisão continue em um só lugar. A leitura do titular também é auditada.

## Consequências

- A busca consulta o registro de cada recurso do paciente. O custo cresce com o total de recursos dele, o que deve ser observado com os dados do Synthea (M4).
