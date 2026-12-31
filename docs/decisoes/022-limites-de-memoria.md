# ADR 022: limites de memória e formato Forest no Besu

- **Status:** aceita em 30/12/2026
- **Relaciona-se a:** ADR 001, QP03, QP04

## Contexto

Em 30/12/2026, a PoC travou a máquina de experimentos (15 GiB). Os contêineres não tinham limite de memória e rodavam no Docker Desktop, cuja máquina virtual reservava 9,7 GiB.

Medições sob a carga da QP03 mostraram que o maior consumo vinha do Besu. No formato de armazenamento padrão, Bonsai, os caches do estado crescem com o uso: após cerca de 2.800 blocos, um nó mantinha 361 MB vivos no heap e ocupava 1,1 GB, ainda em alta. No formato Forest, com a mesma rede e a mesma carga, eram 61 MB vivos.

## Decisão

1. Todo contêiner tem um limite de memória, sem swap. Com 4 validadores, somam 7 GiB, que são um teto e não o uso esperado.
2. Os validadores usam `--data-storage-format=FOREST`, heap de 256 MB e cache de 32 MB no RocksDB.
3. `poc:subir`, `rede:subir` e `qp03` conferem a memória livre antes de começar.
4. Os contêineres só reiniciam depois de uma falha, e não ao ligar o computador.
5. A QP03 troca 4 pacientes por vez, em vez de 8.
6. A máquina de experimentos usa o Docker Engine nativo.

## Consequências

- Em uma medição completa da QP03 (100 pacientes, 61 minutos), cada nó Besu chegou a 73 MB vivos no heap e 660 MB no total, contra um limite de 800 MB. O total ainda subia cerca de 2 MB por minuto no fim: em execuções bem mais longas, convém acompanhar com `docker stats`.
- O Forest ocupa mais disco, porque guarda o estado de todos os blocos. Não muda o consenso, os contratos nem o resultado da QP03.
- **Na QP04, os limites e o formato fazem parte da configuração e devem ser declarados no Capítulo 5.** Com 7 e 10 validadores, a soma sobe para 9,4 e 11,7 GiB: será preciso conferir se a máquina comporta.
- Uma rede criada antes desta decisão precisa ser recriada.
