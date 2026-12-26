# ADR 005: política sem data de expiração

- **Status:** aceita em 26/12/2026 (resolve a P-05)
- **Relaciona-se a:** RF1, RF2

## Decisão

`validUntil = 0` significa política sem expiração, válida até ser revogada.

## Consequências

- O contrato trata o zero como caso especial.
- O gateway deve avisar o paciente quando ele criar uma política assim (M2).
