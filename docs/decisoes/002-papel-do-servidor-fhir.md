# ADR 002: gateway como fachada FHIR

- **Status:** aceita em 26/12/2026 (resolve a P-02)
- **Relaciona-se a:** DA1, DA4

## Decisão

O gateway expõe a API FHIR REST. O HAPI FHIR é usado só para validar recursos (`$validate`) e não armazena conteúdo clínico.

## Motivo

A DA4 determina que o conteúdo clínico fique cifrado no IPFS. Se o HAPI também o armazenasse, haveria uma cópia em claro fora do controle do contrato de consentimento.

## Consequências

- O contêiner do HAPI não tem volume persistente.
- O texto da Camada de Interoperabilidade (Cap. 4) precisa mudar de "armazena e fornece" para "expõe e valida".
