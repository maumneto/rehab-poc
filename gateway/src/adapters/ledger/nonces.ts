/**
 * Enfileira os envios de cada conta e escolhe o nonce de cada transação.
 *
 * Só perguntar ao nó não basta: logo depois de um bloco, ele pode devolver um nonce já usado. Com
 * gás gratuito, a segunda transação substituiria a primeira em silêncio, e um evento de auditoria
 * se perderia. Por isso vale o maior entre o que o nó informa e o próximo que esta fila conhece.
 */
export class NonceQueue {
  private readonly tails = new Map<string, Promise<unknown>>();
  private readonly next = new Map<string, number>();

  constructor(private readonly pendingNonce: (address: string) => Promise<number>) {}

  send<T>(address: string, submit: (nonce: number) => Promise<T>): Promise<T> {
    const task = async () => {
      const nonce = Math.max(await this.pendingNonce(address), this.next.get(address) ?? 0);
      try {
        const result = await submit(nonce);
        this.next.set(address, nonce + 1);
        return result;
      } catch (error) {
        this.forget(address);
        throw error;
      }
    };
    const current = (this.tails.get(address) ?? Promise.resolve()).then(task, task);
    this.tails.set(address, current);
    return current;
  }

  /** Volta a confiar no nó. Necessário se uma transação foi descartada, para não deixar lacuna. */
  forget(address: string) {
    this.next.delete(address);
  }
}
