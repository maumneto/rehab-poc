# ADR 011: cifragem antecipada para o M2, com chaves em arquivo

- **Status:** aceita em 26/12/2026; a guarda em arquivo foi substituída no M3 pelo [ADR 014](014-openbao-persistente.md)
- **Relaciona-se a:** DA4, RNF1, RNF2
- **Altera:** ordem dos marcos (seção 18), que deixava a cifragem para o M3

## Contexto

O M2 já envia dados ao IPFS, e a seção 6.3 proíbe gravar FHIR em claro.

## Decisão

O gateway cifra cada recurso com AES-256-GCM e grava na cadeia o compromisso HMAC-SHA256 desde o M2. Cada conteúdo tem um par próprio de chaves. Até o OpenBao entrar, as chaves ficam em claro em `infra/generated/chaves/`, fora do Git.

## Consequências

- Trocar para o OpenBao exige só outro adaptador de `KeyPort`.
- Os dados gravados no M2 não serão migrados: a rede é recriada no M3.
- TLS, eliminação, correção e os casos CT-13 a CT-17 continuam no M3.
