# ADR 019: gateway em contêiner e preparação com um comando

- **Status:** aceita em 28/12/2026
- **Relaciona-se a:** seção 14 do documento de requisitos

## Decisão

`npm run poc:subir` prepara tudo do zero: rede, contratos, pacientes, contas, gateway e carga. Cada etapa concluída é reaproveitada se o comando for repetido.

O gateway roda em contêiner, no perfil `completo` do Compose, e só sobe depois dos contratos, porque lê os endereços deles ao iniciar. Por isso `docker compose up` sozinho não basta para o ambiente completo, como previa o documento: a implantação dos contratos precisa acontecer no meio.

## Consequências

- Para desenvolver, `npm run gateway` continua rodando o gateway fora do Docker. Os dois usam a porta 3000, então só um pode estar no ar.
- A imagem não contém chaves nem senhas. Elas são montadas em modo de leitura, só as que o gateway usa.
- O monitoramento (Prometheus, Grafana e cAdvisor) entra no M6, com as medições.
