# ADR 018: página web e diretório de profissionais

- **Status:** aceita em 28/12/2026 (resolve a P-13)
- **Relaciona-se a:** RF1, RF2, RF3, RF6, DA6; seções 4.1 e 6.1 do documento de requisitos

## Decisão

1. **Página web servida pelo gateway**, em `/app/`. O paciente concede, revoga, vê o histórico e elimina dados. O médico e o cuidador consultam. A correção de um recurso fica só na API.
2. **Diretório só de leitura** em `GET /fhir/Practitioner` e `GET /fhir/RelatedPerson`, a partir do cadastro de contas, para o paciente escolher a quem conceder acesso. Exige login, mas não depende de consentimento, porque não contém dado clínico. O `RelatedPerson` não diz de qual paciente a pessoa cuida.

## Detalhes

- O login usa o Keycloak com código de autorização e PKCE. Os tokens ficam só na memória da página.
- A página não tem privilégio próprio: usa a mesma API e está sujeita às mesmas decisões do contrato.
- Acréscimos à API: `GET /me`, com os dados de quem está conectado, e o campo `resourceType` nos eventos de `/audit`.
- O médico precisa do código do paciente, que o próprio paciente informa. Uma lista de pacientes revelaria quem está na rede.
- As cores são as dos atores na figura de sequência do Capítulo 4.
