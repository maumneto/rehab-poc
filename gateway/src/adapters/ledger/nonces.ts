/**
 * Enfileira os envios de cada conta e escolhe o nonce de cada transação.
 *
 * Só perguntar ao nó não basta: logo depois de um bloco, ele pode devolver um nonce já usado. Com
 * gás gratuito, a segunda transação substituiria a primeira em silêncio, e um evento de auditoria
 * se perderia. Por isso vale o maior entre o que o nó informa e o próximo que esta fila conhece.
 * Com a fila em movimento, a consulta ao nó é dispensada: só atrasaria os envios seguintes.
 */
export class NonceQueue {
  private readonly tails = new Map<string, Promise<unknown>>();
  private readonly next = new Map<string, number>();
  private readonly waiting = new Map<string, number>();

  constructor(private readonly pendingNonce: (address: string) => Promise<number>) {}

  send<T>(address: string, submit: (nonce: number) => Promise<T>): Promise<T> {
    const busy = (this.waiting.get(address) ?? 0) > 0;
    this.waiting.set(address, (this.waiting.get(address) ?? 0) + 1);
    const task = async () => {
      try {
        const known = this.next.get(address);
        const nonce = busy && known !== undefined ? known : Math.max(await this.pendingNonce(address), known ?? 0);
        const result = await submit(nonce);
        this.next.set(address, nonce + 1);
        return result;
      } catch (error) {
        this.forget(address);
        throw error;
      } finally {
        this.waiting.set(address, this.waiting.get(address)! - 1);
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
