# ADR 022: limites de memória e formato Forest no Besu

- **Status:** aceita em 30/12/2026; limites revistos em 01/01/2027
- **Relaciona-se a:** ADR 001, QP03, QP04

## Contexto

Em 30/12/2026, a PoC travou a máquina de experimentos (15 GiB). Os contêineres não tinham limite de memória e rodavam no Docker Desktop, cuja máquina virtual reservava 9,7 GiB.

Medições sob a carga da QP03 mostraram que o maior consumo vinha do Besu. No formato de armazenamento padrão, Bonsai, os caches do estado crescem com o uso: após cerca de 2.800 blocos, um nó mantinha 361 MB vivos no heap e ocupava 1,1 GB, ainda em alta. No formato Forest, com a mesma rede e a mesma carga, eram 61 MB vivos.

## Decisão

1. Todo contêiner tem um limite de memória, sem swap. Com 4 validadores, somam 8,5 GiB, que são um teto e não o uso esperado. O validador 1 pode usar 1.400 MB, e os demais, 1.100 MB.
2. Os validadores usam `--data-storage-format=FOREST`, heap de 256 MB e cache de 32 MB no RocksDB.
3. `poc:subir`, `rede:subir` e `qp03` conferem a memória livre antes de começar.
4. Os contêineres só reiniciam depois de uma falha, e não ao ligar o computador.
5. A QP03 troca 4 pacientes por vez, em vez de 8.
6. A máquina de experimentos usa o Docker Engine nativo.

## Consequências

- Em uma medição completa da QP03 (100 pacientes, 61 minutos), cada nó Besu chegou a 73 MB vivos no heap e 660 MB no total, contra o limite de então, de 800 MB. O total ainda subia cerca de 2 MB por minuto no fim.
- O Forest ocupa mais disco, porque guarda o estado de todos os blocos. Não muda o consenso, os contratos nem o resultado da QP03.
- **Na QP04, os limites e o formato fazem parte da configuração e devem ser declarados no Capítulo 5.** Nela, o HAPI FHIR é parado antes da carga, e a soma sem ele é de 9,6 GiB com 7 validadores. Com 10, seria de 12,8 GiB, acima do que a máquina tem livre.
- Uma rede criada antes desta decisão precisa ser recriada.

## Revisão de 01/01/2027

O limite de 800 MB por validador vinha da carga da QP03 e não serviu à QP04. Em um ensaio, o validador 1 foi encerrado por falta de memória nas redes de 4 e de 7 validadores. Ao reiniciar, perdeu as transações pendentes, e as seguintes de cada conta ficaram presas, à espera das perdidas.

Repetindo a carga de 500 clientes no ambiente de desenvolvimento, com mais de 200 mil transações, cada nó chegou a cerca de 870 MB e quase deixou de crescer. Cerca de 450 MB são da máquina virtual Java. Do restante, a maior parte é de buffers de escrita do RocksDB, de até 64 MB por tabela, que o Besu não permite configurar. Os novos limites deixam folga sobre esse valor, maior no validador 1, que também atende os clientes.
