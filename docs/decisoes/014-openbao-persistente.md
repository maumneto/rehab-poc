# ADR 014: OpenBao com armazenamento persistente

- **Status:** aceita em 26/12/2026
- **Relaciona-se a:** RNF1, RF6; complementa o [ADR 007](007-cofre-openbao.md) e encerra a guarda provisória do [ADR 011](011-cifragem-antecipada.md)
- **Altera:** seções 5 e 14 do documento de requisitos, que propunham o modo dev

## Contexto

O modo dev guarda tudo na memória. Um reinício do contêiner apagaria as chaves e tornaria todos os dados ilegíveis.

## Decisão

- O OpenBao usa o armazenamento integrado (Raft) em um volume.
- `rede:subir` inicializa o cofre na primeira vez e emite uma credencial só para o gateway, que pode criar, ler e destruir chaves, mas não trocar uma já gravada.
- O selo do tipo `static` abre o cofre sozinho a cada início.
- As chaves ficam em uma área KV versão 1, que não guarda histórico.
- Cada par de chaves é identificado pelo compromisso gravado na cadeia. Assim o gateway encontra e destrói as chaves certas sem depender do que está no IPFS.

## Limitações a declarar

- A chave do selo e a credencial de administração ficam em claro em `infra/generated/`. Em produção, o selo viria de um KMS ou HSM.
- Destruir uma chave a remove do cofre, mas o armazenamento Raft pode manter resíduos até compactar seus registros. Esses resíduos ficam cifrados pelo próprio cofre. Cópias de segurança do volume também precisariam de política de descarte.
- As chaves das contas blockchain continuam em `infra/generated/contas.json`, porque os scripts de implantação também as usam.
