# ADR 023: experimento de desempenho

- **Status:** aceita em 31/12/2026 (resolve a P-08 e a P-10)
- **Relaciona-se a:** requisitos, seção 13.2; ADRs 010, 020 e 022

## Contexto

O documento prevê o Caliper na blockchain e o k6 no gateway, mas o Caliper não suporta o Besu desde a versão 0.7.0. Prevê também Prometheus, Grafana e cAdvisor, que consumiriam memória necessária aos validadores, e deixa em aberto o critério de uso clínico.

## Decisão

1. O **k6** gera toda a carga. Como ele não assina transações nem recebe avisos de blocos, dois auxiliares em Node fazem isso: as transações são assinadas antes, e um **confirmador** acompanha os blocos e avisa cada cliente quando a sua transação é incluída. Assim, centenas de clientes não consultam o Besu sem parar.
2. CPU e memória vêm de `docker stats`, a alternativa que o documento já lista.
3. "Aceitável para uso clínico" é definido por comparação com os estudos da revisão, com regra fixada antes de medir.
4. A leitura é comparada com a mesma leitura **sem blockchain**, em que um banco SQLite local guarda políticas, registros e auditoria. O gateway ganha para isso outro adaptador da mesma porta (`LedgerPort`).
5. Cada número de validadores usa uma rede nova, com contratos próprios do experimento.
6. Dois limites padrão do Besu foram ampliados, porque recusariam carga antes de a rede saturar: conexões RPC (de 80 para 2.000) e transações pendentes por conta (de 200 para 5.000).
7. A medição usa 4 e 7 validadores, porque 10 não cabem na memória da máquina. O HAPI FHIR é parado durante a carga, e a medição para se um contêiner reiniciar (revisão de 01/01/2027).
8. As regras ficam no [protocolo](../../experiments/qp04-desempenho/PROTOCOLO.md), registrado antes das medições.

## Consequências

- A bateria apaga a rede da PoC a cada número de validadores. É preciso guardar antes o que interessar.
- Não há painel ao vivo.
- O adaptador SQLite existe só para o experimento: nele, quem decide o acesso é o próprio gateway, o que contraria a DA5.
