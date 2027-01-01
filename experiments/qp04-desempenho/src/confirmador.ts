// Avisa cada cliente do k6 quando a sua transação entra em um bloco. Só ele acompanha a blockchain:
// uma consulta por bloco, em vez de centenas de clientes perguntando pelo próprio recibo.
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Rpc } from "./rpc.ts";

const INTERVALO_MS = 10;
const PRAZO_MS = 120_000;

export class Confirmador {
  private readonly incluidas = new Map<string, boolean>();
  private readonly esperando = new Map<string, (sucesso: boolean) => void>();
  private servidor!: Server;
  private ativo = true;
  private bloco = -1;
  private laco!: Promise<void>;

  constructor(private readonly rpc: Rpc) {}

  async iniciar(): Promise<string> {
    this.bloco = Number(await this.rpc.chamar("eth_blockNumber"));
    this.servidor = createServer((pedido, resposta) => void this.atender(pedido.url ?? "", resposta));
    this.servidor.keepAliveTimeout = 120_000;
    await new Promise<void>((pronto) => this.servidor.listen(0, "127.0.0.1", 4096, pronto));
    this.laco = this.acompanhar();
    return `http://127.0.0.1:${(this.servidor.address() as AddressInfo).port}`;
  }

  /** Espera a inclusão. Devolve se a transação teve sucesso, ou null se o prazo acabou. */
  esperar(hash: string, prazo = PRAZO_MS): Promise<boolean | null> {
    const conhecida = this.incluidas.get(hash);
    if (conhecida !== undefined) return Promise.resolve(conhecida);
    return new Promise((resolver) => {
      const limite = setTimeout(() => {
        this.esperando.delete(hash);
        resolver(null);
      }, prazo);
      this.esperando.set(hash, (sucesso) => {
        clearTimeout(limite);
        resolver(sucesso);
      });
    });
  }

  private async atender(url: string, resposta: ServerResponse) {
    const sucesso = await this.esperar(url.slice(1));
    resposta.writeHead(sucesso === null ? 504 : 200).end(sucesso ? "ok" : "falhou");
  }

  private async acompanhar() {
    while (this.ativo) {
      try {
        const atual = Number(await this.rpc.chamar("eth_blockNumber"));
        while (this.bloco < atual) {
          const recibos = await this.rpc.chamar("eth_getBlockReceipts", `0x${(this.bloco + 1).toString(16)}`);
          this.bloco++;
          for (const { transactionHash, status } of recibos ?? []) {
            this.incluidas.set(transactionHash, status === "0x1");
            this.esperando.get(transactionHash)?.(status === "0x1");
            this.esperando.delete(transactionHash);
          }
        }
      } catch {
        // Falha passageira do nó: tenta de novo. Se persistir, os prazos dos clientes acusam.
      }
      await new Promise((resolver) => setTimeout(resolver, INTERVALO_MS));
    }
  }

  /** Entre execuções, para não acumular as transações já confirmadas. */
  esquecer() {
    this.incluidas.clear();
  }

  async parar() {
    this.ativo = false;
    await this.laco;
    this.servidor.closeAllConnections();
    this.servidor.close();
  }
}
