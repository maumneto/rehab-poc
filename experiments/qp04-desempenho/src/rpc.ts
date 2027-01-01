/** Cliente JSON-RPC mínimo, com lotes. */
export class Rpc {
  private id = 0;
  constructor(readonly url: string) {}

  async lote(pedidos: [metodo: string, params: unknown[]][]): Promise<any[]> {
    const corpo = pedidos.map(([method, params]) => ({ jsonrpc: "2.0", id: ++this.id, method, params }));
    const resposta = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(60_000),
    });
    const porId = new Map(((await resposta.json()) as any[]).map((r) => [r.id, r]));
    return corpo.map(({ id, method }) => {
      const r = porId.get(id);
      if (!r || r.error) throw new Error(`${method}: ${r?.error?.message ?? "sem resposta"}`);
      return r.result;
    });
  }

  async chamar(metodo: string, ...params: unknown[]): Promise<any> {
    return (await this.lote([[metodo, params]]))[0];
  }

  /** Divide uma lista grande em lotes. */
  async todos(pedidos: [string, unknown[]][], tamanho = 500): Promise<any[]> {
    const partes = [];
    for (let i = 0; i < pedidos.length; i += tamanho) partes.push(...(await this.lote(pedidos.slice(i, i + tamanho))));
    return partes;
  }
}
