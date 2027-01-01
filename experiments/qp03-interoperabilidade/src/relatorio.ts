// Arquivos de resultado: CSV para análise e um resumo em Markdown.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SISTEMAS } from "./codigos.ts";
import { TIPOS } from "./fatos.ts";
import type { Conformidade, Configuracao, Etapa, Troca } from "./medir.ts";
import type { Comparacao } from "./medida.ts";

const RESULTADOS: Comparacao["resultado"][] = [
  "preservado",
  "sem campo no destino",
  "precisão diferente",
  "perdido no caminho",
  "acrescentado",
];
const CONFIGURACOES: Configuracao[] = ["FHIR", "ponto a ponto"];

const csv = (cabecalho: string[], linhas: (string | number)[][]) =>
  [cabecalho, ...linhas]
    .map((linha) => linha.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v)).join(","))
    .join("\n") + "\n";
const tabela = (cabecalho: string[], linhas: (string | number)[][]) =>
  [cabecalho, cabecalho.map(() => "---"), ...linhas].map((linha) => `| ${linha.join(" | ")} |`).join("\n");
const parte = (n: number, total: number) => {
  if (total === 0) return "—";
  const p = (100 * n) / total;
  // 99,96% não pode aparecer como 100%.
  const casas = n !== total && p > 99.9 ? 3 : 1;
  return `${n} de ${total} (${p.toFixed(casas).replace(".", ",")}%)`;
};
const quantos = (t: Troca, resultado: Comparacao["resultado"]) =>
  t.comparacoes.filter((c) => c.resultado === resultado).length;

const semPerdaNoCaminho = (t: Troca) => quantos(t, "perdido no caminho") === 0;
const semNenhumaPerda = (t: Troca) =>
  t.comparacoes.every(({ resultado }) => resultado === "preservado" || resultado === "acrescentado");
const totalDeRegras = (e: Etapa) => Object.values(e.regras).reduce((a, b) => a + b, 0);

export interface Execucao {
  trocas: Troca[];
  conformidade: Conformidade[];
  esforco: Etapa[];
  ambiente: Record<string, string | number>;
  comRehab: boolean;
  /** Com a REHAB e todos os pacientes. */
  valido: boolean;
}

function agrupar<T>(itens: T[], chave: (item: T) => string): Map<string, number> {
  const contagem = new Map<string, number>();
  for (const item of itens) contagem.set(chave(item), (contagem.get(chave(item)) ?? 0) + 1);
  return contagem;
}

export function resumir({ trocas, conformidade, esforco, ambiente, comRehab, valido }: Execucao): string {
  const de = (c: Configuracao) => trocas.filter((t) => t.configuracao === c);
  const geral = CONFIGURACOES.map((c) => {
    const lista = de(c);
    return [
      c,
      parte(lista.filter(semPerdaNoCaminho).length, lista.length),
      parte(lista.filter(semNenhumaPerda).length, lista.length),
    ];
  });

  const somas = new Map<string, number>();
  for (const t of trocas) {
    for (const { resultado } of t.comparacoes) {
      const chave = `${t.configuracao}|${resultado}`;
      somas.set(chave, (somas.get(chave) ?? 0) + 1);
    }
  }
  const direcoes = SISTEMAS.flatMap((o) => SISTEMAS.filter((d) => d !== o).map((d) => [o, d] as const));
  const porDirecao = direcoes.map(([o, d]) => [
    `${o} → ${d}`,
    ...CONFIGURACOES.flatMap((c) => {
      const lista = de(c).filter((t) => t.origem === o && t.destino === d);
      return [parte(lista.filter(semPerdaNoCaminho).length, lista.length), parte(lista.filter(semNenhumaPerda).length, lista.length)];
    }),
  ]);
  const perdidos = agrupar(
    trocas.flatMap((t) =>
      t.comparacoes
        .filter((c) => c.resultado === "perdido no caminho")
        .map((c) => `${t.configuracao}, ${t.origem} → ${t.destino}: ${t.tipo}, ${c.item}`),
    ),
    (x) => x,
  );
  const recusas = agrupar(conformidade.filter((c) => c.recusa), (c) => `${c.origem}, ${c.tipo}: ${c.recusa}`);
  const erros = agrupar(conformidade.filter((c) => c.erros?.length), (c) => `${c.origem}, ${c.tipo}: ${c.erros!.join("; ")}`);
  const topicos = (titulo: string, contagem: Map<string, number>) =>
    contagem.size === 0
      ? ""
      : `\n${titulo}:\n\n${[...contagem].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([m, n]) => `- ${n}× ${m}`).join("\n")}\n`;

  const total = (c: Configuracao, campo: (e: Etapa) => number) =>
    esforco.filter((e) => e.configuracao === c).reduce((soma, e) => soma + campo(e), 0);

  return `# Resultado do experimento de interoperabilidade (QP03)

${valido ? "" : "> **Ensaio, não usar como resultado:** sem a REHAB ou com parte dos pacientes.\n\n"}Definições em [PROTOCOLO.md](../../PROTOCOLO.md).

## 1. Perda de informação

${tabela(["Configuração", "Registros sem perda no caminho", "Registros sem nenhuma perda"], geral)}

Itens de informação comparados:

${tabela(
  ["Configuração", ...RESULTADOS],
  CONFIGURACOES.map((c) => [c, ...RESULTADOS.map((r) => somas.get(`${c}|${r}`) ?? 0)]),
)}

Por direção:

${tabela(["Direção", "FHIR: sem perda no caminho", "FHIR: sem nenhuma perda", "Ponto a ponto: sem perda no caminho", "Ponto a ponto: sem nenhuma perda"], porDirecao)}
${topicos("Itens perdidos no caminho", perdidos)}
## 2. Conformidade com o FHIR R4

${
  comRehab
    ? tabela(
        ["Origem", "Aprovados no envio", "Aprovados no recebimento"],
        SISTEMAS.map((s) => {
          const doSistema = conformidade.filter((c) => c.origem === s);
          const entregues = doSistema.filter((c) => c.erros);
          return [
            s,
            parte(doSistema.filter((c) => !c.recusa).length, doSistema.length),
            parte(entregues.filter((c) => c.erros!.length === 0).length, entregues.length),
          ];
        }),
      )
    : "Só é medida com a REHAB em execução."
}

Não se aplica à linha de base, que não tem um padrão contra o qual validar.
${topicos("Recusas no envio", recusas)}${topicos("Erros no recebimento", erros)}
## 3. Esforço de integração

${tabela(
  ["Configuração", "Etapa", "Mapeamentos", "Regras", "Cópia", "Conversão", "Código", "Constante", "Tabelas de códigos", "Entradas"],
  [
    ...esforco.map((e) => [
      e.configuracao, e.etapa, e.mapeamentos, totalDeRegras(e),
      e.regras.cópia, e.regras.conversão, e.regras.código, e.regras.constante, e.tabelas, e.entradas,
    ]),
    ...CONFIGURACOES.map((c) => [
      `**${c}**`, "**total com A, B e C**", total(c, (e) => e.mapeamentos), total(c, totalDeRegras),
      total(c, (e) => e.regras.cópia), total(c, (e) => e.regras.conversão), total(c, (e) => e.regras.código),
      total(c, (e) => e.regras.constante), total(c, (e) => e.tabelas), total(c, (e) => e.entradas),
    ]),
  ],
)}

## Ambiente

${Object.entries(ambiente).map(([nome, valor]) => `- **${nome}:** ${valor}`).join("\n")}
`;
}

export function gravar(pasta: string, execucao: Execucao) {
  const { trocas, conformidade, esforco, ambiente } = execucao;
  mkdirSync(pasta, { recursive: true });
  const escrever = (nome: string, conteudo: string) => writeFileSync(path.join(pasta, nome), conteudo);

  escrever(
    "registros.csv",
    csv(
      ["configuracao", "origem", "destino", "tipo", "registro", "preservados", "sem_campo_no_destino", "precisao_diferente", "perdidos_no_caminho", "acrescentados"],
      trocas.map((t) => [t.configuracao, t.origem, t.destino, t.tipo, t.registro, ...RESULTADOS.map((r) => quantos(t, r))]),
    ),
  );
  const itens = agrupar(
    trocas.flatMap((t) => t.comparacoes.map((c) => [t.configuracao, t.origem, t.destino, t.tipo, c.item, c.resultado].join("\t"))),
    (x) => x,
  );
  escrever(
    "itens.csv",
    csv(["configuracao", "origem", "destino", "tipo", "item", "resultado", "quantidade"], [...itens].map(([k, n]) => [...k.split("\t"), n])),
  );
  escrever(
    "conformidade.csv",
    csv(
      ["origem", "tipo", "registro", "aprovado_no_envio", "aprovado_no_recebimento", "motivo"],
      conformidade.map((c) => [
        c.origem, c.tipo, c.registro, c.recusa ? "não" : "sim",
        c.erros ? (c.erros.length ? "não" : "sim") : "", c.recusa ?? c.erros?.join("; ") ?? "",
      ]),
    ),
  );
  escrever(
    "esforco.csv",
    csv(
      ["configuracao", "etapa", "mapeamentos", "regras", "copia", "conversao", "codigo", "constante", "tabelas_de_codigos", "entradas"],
      esforco.map((e) => [
        e.configuracao, e.etapa, e.mapeamentos, totalDeRegras(e),
        e.regras.cópia, e.regras.conversão, e.regras.código, e.regras.constante, e.tabelas, e.entradas,
      ]),
    ),
  );
  escrever("ambiente.json", `${JSON.stringify(ambiente, null, 2)}\n`);
  escrever("resumo.md", resumir(execucao));
}
