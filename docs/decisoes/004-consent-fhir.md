# ADR 004: `Consent` FHIR como espelho de leitura

- **Status:** aceita em 26/12/2026 (resolve a P-04)
- **Relaciona-se a:** DA1, DA5

## Decisão

As políticas são expostas também como recurso FHIR `Consent`, apenas para leitura. A fonte de verdade é o `ConsentContract`.

## Consequências

- O `Consent` é montado a partir do contrato a cada leitura; não é gravado em outro lugar.
- Criar ou alterar uma política só é possível por `/consents`.
- Implementado no M5 em `GET /fhir/Consent` e `GET /fhir/Consent/{id}`. Só o próprio paciente vê as suas políticas, e o prazo aparece em `provision.period`.
