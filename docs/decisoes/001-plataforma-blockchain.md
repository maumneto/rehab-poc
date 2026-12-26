# ADR 001: Hyperledger Besu com QBFT

- **Status:** aceita em 26/12/2026 (resolve a P-01)
- **Relaciona-se a:** DA2, DA3

## Decisão

A rede permissionada usa Hyperledger Besu com consenso QBFT e contratos em Solidity.

## Motivo

O QBFT é um protocolo BFT com finalidade imediata que tolera *f* falhas em 3*f*+1 validadores, como pede a DA3. A alternativa era Hyperledger Fabric 3.x com SmartBFT.

## Consequências

- O mínimo é de 4 validadores.
- O Capítulo 5 deve nomear a plataforma e justificar o QBFT como protocolo da família do PBFT.
- O gateway acessa a rede por `LedgerPort`, para que a troca de plataforma exija só outro adaptador (RNF5).
- O Hyperledger Caliper não suporta mais o Besu a partir da versão 0.7.0 (ver P-10).
