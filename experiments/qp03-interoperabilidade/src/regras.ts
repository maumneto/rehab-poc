// Máquina de regras usada pelas duas configurações. Uma regra preenche um campo de destino, de modo
// que contar as regras mede o mesmo trabalho nos dois lados.

/** O que a regra faz com o valor. */
export type Natureza =
  | "cópia" // o mesmo valor, em outro campo
  | "conversão" // outro formato ou vocabulário (datas, sexo, situação)
  | "código" // passa por uma tabela de conceitos clínicos
  | "constante"; // valor fixo, exigido pelo formato de destino

interface RegraDeCampo<O> {
  destino: string; // caminho, ex.: "period.start" ou "name[0].family"
  natureza: Natureza;
  valor: (origem: O) => unknown;
}
interface RegraDeLista<O> {
  destino: string;
  itens: (origem: O) => unknown[] | undefined;
  regras: Regra<any>[];
}
export type Regra<O> = RegraDeCampo<O> | RegraDeLista<O>;

const campo =
  (natureza: Natureza) =>
  <O>(destino: string, valor: (origem: O) => unknown): Regra<O> => ({ destino, natureza, valor });

export const copia = campo("cópia");
export const converte = campo("conversão");
export const codigo = campo("código");
export const constante = <O>(destino: string, valor: unknown): Regra<O> => ({
  destino,
  natureza: "constante",
  valor: () => valor,
});
/** Constante que só vale quando há o que acompanhar, ex.: a terminologia de um código opcional. */
export const constanteSe = <O>(destino: string, valor: unknown, condicao: (origem: O) => unknown): Regra<O> => ({
  destino,
  natureza: "constante",
  valor: (origem) => (condicao(origem) === undefined ? undefined : valor),
});
export const lista = <O, I>(destino: string, itens: (origem: O) => I[] | undefined, regras: Regra<I>[]): Regra<O> => ({
  destino,
  itens,
  regras,
});

function gravar(alvo: any, caminho: string, valor: unknown) {
  const partes = caminho.replace(/\[(\d+)\]/g, ".$1").split(".");
  let atual = alvo;
  partes.forEach((parte, i) => {
    if (i === partes.length - 1) atual[parte] = valor;
    else atual = atual[parte] ??= /^\d+$/.test(partes[i + 1]!) ? [] : {};
  });
}

/** Aplica as regras. Campo sem valor na origem não é criado no destino. */
export function aplicar<O, D>(regras: Regra<O>[], origem: O): D {
  const alvo = {};
  for (const regra of regras) {
    if ("regras" in regra) {
      const itens = regra.itens(origem);
      if (itens?.length) gravar(alvo, regra.destino, itens.map((item) => aplicar(regra.regras, item)));
    } else {
      const valor = regra.valor(origem);
      if (valor !== undefined) gravar(alvo, regra.destino, valor);
    }
  }
  return alvo as D;
}

export function contar(regras: Regra<any>[]): Record<Natureza, number> {
  const total: Record<Natureza, number> = { cópia: 0, conversão: 0, código: 0, constante: 0 };
  for (const regra of regras) {
    if ("regras" in regra) {
      for (const [natureza, n] of Object.entries(contar(regra.regras))) total[natureza as Natureza] += n;
    } else {
      total[regra.natureza]++;
    }
  }
  return total;
}
