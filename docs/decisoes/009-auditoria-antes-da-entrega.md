# ADR 009: auditoria confirmada antes da entrega

- **Status:** aceita em 26/12/2026 (resolve a P-12)
- **Relaciona-se a:** RF3
- **Altera:** seção 9.2 do documento de requisitos, que registrava a leitura permitida depois de entregar o recurso

## Contexto

Na ordem original, uma falha no registro deixaria um acesso sem evento de auditoria, o que contraria o RF3.

## Decisão

Numa leitura permitida, o gateway verifica o compromisso e decifra (passo 8), registra o acesso e espera a finalidade do bloco (passo 9) e só então entrega o recurso (passo 10). Se o registro falhar, o recurso não é entregue.

## Consequências

- Os passos 9 e 10 trocaram de posição na figura e no texto da Seção "Mecanismo de Compartilhamento Controlado pelo Paciente" (Cap. 4).
- Cada leitura passa a incluir a espera por um bloco, cerca de 1 s com o intervalo do ADR 010. Isso entra na latência ponta a ponta da QP04.
- Pode existir um registro de acesso cuja entrega falhou depois. A trilha pode ter um evento a mais, nunca um a menos.
- **Limite conhecido (29/12/2026):** nas gravações, o recurso e o evento de auditoria são duas transações. Se o gateway morrer entre as duas, ou se a rede ficar mais de 30 s sem confirmar a segunda, o recurso pode ficar registrado sem o evento; no segundo caso, a API responde 503 e avisa. Nas leituras isso não ocorre, porque a entrega vem depois do evento. `npm run dados:conferir` encontra esses casos.
