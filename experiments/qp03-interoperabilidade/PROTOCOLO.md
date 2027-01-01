# Protocolo do experimento de interoperabilidade (QP03)

Este protocolo foi registrado no Git **antes** da primeira medição. Mudanças posteriores ficam no fim, com data e motivo.

## Pergunta

Que ganhos de interoperabilidade o HL7 FHIR traz como camada de troca de dados da REHAB, em comparação com uma linha de base sem modelo padronizado?

## Configurações

| | Com FHIR | Linha de base |
|---|---|---|
| Caminho | sistema → adaptador → REHAB → adaptador → sistema | sistema → mapeamento direto → sistema |
| Formato trocado | HL7 FHIR R4 | JSON próprio de cada sistema |
| Mapeamentos | 2 por sistema (para e do FHIR) | 1 por par ordenado de sistemas |

Os dados da linha de base não passam pela REHAB, que só aceita FHIR (DA1). O experimento não compara tempo.

## Sistemas simulados

| | A: hospital | B: clínica | C: telemonitoramento (o que entra depois) |
|---|---|---|---|
| Modelo | linhas de tabelas relacionais | documentos JSON aninhados | eventos com chave e campos curtos |
| Datas | `DD/MM/AAAA HH:MM:SS`, hora de Fortaleza | segundos desde 1970 | ISO 8601 em UTC, com milésimos |
| Conceitos clínicos | código numérico próprio | código mnemônico próprio | código sequencial próprio |
| Valores numéricos | duas casas decimais | sem limite | texto |

Os três têm em comum só o identificador do paciente. A identificação do paciente entre sistemas não faz parte do experimento.

### O que cada sistema guarda

✔ guarda; ◐ guarda com outra precisão; vazio: não tem o campo.

| Item | A | B | C |
|---|:-:|:-:|:-:|
| **Paciente:** identificador, nome, sobrenome, sexo, nascimento, cidade, estado | ✔ | ✔ | ✔ |
| Paciente: telefone, logradouro, CEP | ✔ | ✔ | |
| Paciente: estado civil | ✔ | | |
| Paciente: idioma | | ✔ | |
| **Atendimento:** identificador, paciente, classe, tipo, descrição, início, profissional | ✔ | ✔ | ✔ |
| Atendimento: situação, fim, motivo, descrição do motivo, instituição | ✔ | ✔ | |
| Atendimento: registro do profissional | ✔ | | ✔ |
| **Exame:** identificador, paciente, atendimento, situação, código, descrição, data | ✔ | ✔ | ✔ |
| Exame: resultado e componentes | ◐ duas casas | ✔ | ✔ |
| Exame: categoria | ✔ | | ✔ |
| Exame: liberação | ◐ segundos | | ✔ |
| **Diagnóstico:** identificador, paciente, atendimento, situação, código, descrição | ✔ | ✔ | ✔ |
| Diagnóstico: início | ✔ | ◐ sempre com hora (00:00 UTC se só o dia é conhecido) | ◐ só o dia |
| Diagnóstico: fim | ✔ | ✔ | |
| Diagnóstico: confirmação | | ✔ | |
| Diagnóstico: registro | ✔ | | |

## Dados

Os 100 pacientes sintéticos do Synthea (ADR 017), 5.084 registros. Cada sistema recebe todos eles, no próprio modelo, e é a origem uma vez: as mesmas informações são trocadas nas seis direções e nas duas configurações. A referência da comparação é **o que o sistema de origem guarda**, e não o arquivo do Synthea.

Ficam de fora os itens que o Synthea cria só para simular um paciente dos Estados Unidos ou para uso interno: documentos civis, nome de solteira da mãe, coordenadas, indicadores de anos de vida, nascimento múltiplo, tratamento (Mr., Ms.) e narrativa. Quando um conceito tem dois códigos, usa-se o primeiro.

## Regras para os mapeamentos

Valem para as duas configurações:

1. Todo item que existe na origem e no destino deve ser mapeado. O adaptador FHIR cobre tudo o que o seu sistema guarda, mesmo o que nenhum dos outros dois tem hoje (estado civil, idioma, confirmação e registro do diagnóstico), porque é escrito sem saber quem vai receber. Isso aumenta a contagem do lado do FHIR.
2. Nenhum mapeamento inventa informação. O único caso permitido é um campo que o formato de destino obriga a preencher, e ele é contado como **acrescentado**.
3. Os adaptadores FHIR usam só elementos do padrão R4, sem extensões.
4. Uma regra preenche um campo de destino. A mesma máquina aplica e conta as regras dos dois lados.
5. As tabelas de códigos são completas nos dois lados e contadas à parte.

## Métricas

**1. Perda de informação.** Cada item da origem é comparado com o que chegou ao destino:

| Resultado | Significado |
|---|---|
| Preservado | chegou igual |
| Sem campo no destino | o destino não tem onde guardar; nenhum formato de troca evitaria |
| Precisão diferente | o destino guarda com outra precisão; idem |
| **Perdido no caminho** | o destino poderia guardar, mas o item não chegou ou chegou diferente |

São relatadas duas proporções de registros: **sem nenhuma perda** e **sem perda no caminho**. Só a segunda depende do formato de troca.

O instrumento que lê os itens é separado dos mapeamentos, e um teste confirma que ele acusa um mapeamento defeituoso.

**2. Conformidade.** Proporção dos recursos aprovados pelo validador HAPI, no envio e no recebimento. **Não se aplica à linha de base**, que não tem um padrão contra o qual validar.

**3. Esforço de integração.** Mapeamentos, regras e tabelas de códigos necessários para ligar A e B e, depois, para acrescentar C. O número de mapeamentos para N sistemas é 2N com FHIR e N(N−1) sem ele.

## O que esperar

- A **perda no caminho** deve ser próxima de zero nos dois lados, porque os mapeamentos seguem as mesmas regras e são completos. Se for assim, o ganho do FHIR não está em perder menos informação.
- O **esforço** com dois sistemas deve ser maior com FHIR. O ganho deve aparecer ao acrescentar sistemas.

## Ameaças à validade

- **Os mapeamentos dos dois lados têm o mesmo autor.** Atenuação: regras fixadas antes, mesma máquina de execução e contagem, e teste do instrumento.
- **Os sistemas são simulados.** A tabela do que cada um guarda determina as perdas por falta de campo.
- **Os dados nascem em FHIR**, no Synthea. Atenuação: a referência é o registro já no modelo do sistema de origem.
- **Os valores são pouco variados:** todos os atendimentos estão encerrados e todos os exames são finais.
- **O número de regras não mede tempo de trabalho.** Conhecer o FHIR também tem um custo, que não é medido.

## Alterações

29/12/2026, depois de um ensaio com três pacientes e antes da medição completa:

- Regra 1 e tabela dos sistemas detalhadas: campos que só um sistema guarda e início do diagnóstico quando só o dia é conhecido.
- Limites da métrica 2 declarados, depois de testar o validador com defeitos propositais. Ele barra situação, data, número e unidade inválidos e campos obrigatórios ausentes, mas:
  - não conhece os códigos LOINC e SNOMED CT, e por isso **aceita um código inexistente** (só avisa);
  - valida contra o padrão R4 base. O R4 também define um perfil de sinais vitais, que exige a categoria. **Os sinais vitais enviados por B não atendem a esse perfil**, porque B não guarda a categoria.

31/12/2026, depois da medição oficial na máquina de experimentos (100 pacientes, commit `d4c4f2d`). Nada mudou no método nem nos resultados:

- Os limites da métrica 2, antes testados só no ambiente de desenvolvimento, foram conferidos no HAPI FHIR usado na medição. Confirmados: recusa situação, data e unidade inválidas e aceita um código LOINC inexistente.
- Limite novo: **aceita também um código de idioma inexistente**. O validador do ambiente de desenvolvimento, uma versão reduzida, recusava até idiomas válidos fora de uma lista curta, como o vietnamita (`vi`), e por isso acusava um cadastro perdido que a medição oficial não tem.
- Os 100% de conformidade significam, portanto, estrutura e valores obrigatórios corretos, e não que todo código exista na terminologia. Nesta medição os códigos vêm do Synthea.
