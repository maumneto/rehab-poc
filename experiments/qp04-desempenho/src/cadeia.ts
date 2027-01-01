// Contas, contratos e transações assinadas do experimento.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AbiCoder, HDNodeWallet, Interface, Mnemonic, concat, id, keccak256, randomBytes, hexlify, type BaseWallet } from "ethers";
import type { Confirmador } from "./confirmador.ts";
import { CLIENTES } from "./plano.ts";
import type { Rpc } from "./rpc.ts";

const CHAIN_ID = 2027;
const GAS = 500_000n;
export const TIPO = id("Observation");

const consentimento = new Interface([
  "function grantConsent(address grantee, bytes32[] resourceTypes, uint64 validFrom, uint64 validUntil)",
  "function revokeConsent(bytes32 policyId)",
  "function checkAccess(address patient, address grantee, bytes32 resourceType) view returns (bool)",
  "function getPolicies(address patient) view returns (bytes32[])",
]);
const auditoria = new Interface([
  "constructor(address[] gateways)",
  "function logAccess(address requester, address patient, bytes32 resourceId, uint8 action, uint8 decision)",
]);

const codificador = AbiCoder.defaultAbiCoder();
const enderecoAleatorio = () => hexlify(randomBytes(20));

/** Id que o ConsentContract dá à n-ésima política do paciente (a partir de 0). */
export const idDaPolitica = (paciente: string, destinatario: string, n: number) =>
  keccak256(codificador.encode(["address", "address", "uint256"], [paciente, destinatario, n]));

export type Lotes = string[][]; // transações assinadas, por cliente

export class Cadeia {
  private constructor(
    private readonly rpc: Rpc,
    private readonly confirmador: Confirmador,
    private readonly contas: BaseWallet[],
    readonly contratos: { consentimento: string; auditoria: string },
  ) {}

  /** Usa as contas e os contratos do experimento nesta rede ou, na primeira vez, os cria. */
  static async abrir(rpc: Rpc, confirmador: Confirmador, pasta: string, artefatos: string): Promise<Cadeia> {
    mkdirSync(pasta, { recursive: true });
    const arquivo = path.join(pasta, "cadeia.json");
    const existente = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : null;
    const frase: string = existente?.frase ?? Mnemonic.entropyToPhrase(randomBytes(16));
    const raiz = HDNodeWallet.fromPhrase(frase);
    const contas = Array.from({ length: Math.max(...CLIENTES) }, (_, i) => raiz.deriveChild(i));
    if (existente) return new Cadeia(rpc, confirmador, contas, existente.contratos);

    const codigo = (nome: string): string =>
      JSON.parse(readFileSync(path.join(artefatos, `${nome}.sol/${nome}.json`), "utf8")).bytecode;
    const cadeia = new Cadeia(rpc, confirmador, contas, { consentimento: "", auditoria: "" });
    // Toda conta de carga é também um gateway autorizado, para auditar com uma conta por cliente.
    const contratos = {
      consentimento: await cadeia.implantar(codigo("ConsentContract")),
      auditoria: await cadeia.implantar(
        concat([codigo("AuditContract"), auditoria.encodeDeploy([contas.map((c) => c.address)])]),
      ),
    };
    writeFileSync(arquivo, `${JSON.stringify({ frase, contratos }, null, 2)}\n`, { mode: 0o600 });
    return new Cadeia(rpc, confirmador, contas, contratos);
  }

  private async implantar(data: string): Promise<string> {
    const conta = this.contas[0]!;
    const [nonce] = await this.nonces(1);
    const bruta = await conta.signTransaction({
      type: 0, chainId: CHAIN_ID, nonce, gasPrice: 0n, gasLimit: 100_000_000n, data,
    });
    const hash = await this.rpc.chamar("eth_sendRawTransaction", bruta);
    if (!(await this.confirmador.esperar(hash))) throw new Error("a implantação dos contratos falhou");
    return (await this.rpc.chamar("eth_getTransactionReceipt", hash)).contractAddress;
  }

  private async nonces(clientes: number): Promise<number[]> {
    const contas = this.contas.slice(0, clientes);
    return (await this.rpc.todos(contas.map((c) => ["eth_getTransactionCount", [c.address, "pending"]]))).map(Number);
  }

  /** Assina `quantidade` transações por cliente, com nonces seguidos. */
  private async assinar(clientes: number, quantidade: number, para: string, dados: (cliente: number, i: number) => string) {
    const nonces = await this.nonces(clientes);
    const lotes: Lotes = [];
    for (let c = 0; c < clientes; c++) {
      const lote: string[] = [];
      for (let i = 0; i < quantidade; i++) {
        lote.push(
          await this.contas[c]!.signTransaction({
            type: 0, chainId: CHAIN_ID, nonce: nonces[c]! + i, gasPrice: 0n, gasLimit: GAS, to: para, data: dados(c, i),
          }),
        );
      }
      lotes.push(lote);
    }
    return lotes;
  }

  /** Concessões e, para depois delas, as revogações das mesmas políticas. */
  async concessoes(clientes: number, quantidade: number) {
    const contas = this.contas.slice(0, clientes);
    const totais = (
      await this.rpc.todos(
        contas.map((c) => [
          "eth_call",
          [{ to: this.contratos.consentimento, data: consentimento.encodeFunctionData("getPolicies", [c.address]) }, "latest"],
        ]),
      )
    ).map((r) => consentimento.decodeFunctionResult("getPolicies", r)[0].length as number);
    const destinatarios = contas.map(() => Array.from({ length: quantidade }, enderecoAleatorio));
    const conceder = await this.assinar(clientes, quantidade, this.contratos.consentimento, (c, i) =>
      consentimento.encodeFunctionData("grantConsent", [destinatarios[c]![i]!, [TIPO], 0, 0]),
    );
    const revogar = () =>
      this.assinar(clientes, quantidade, this.contratos.consentimento, (c, i) =>
        consentimento.encodeFunctionData("revokeConsent", [
          idDaPolitica(contas[c]!.address, destinatarios[c]![i]!, totais[c]! + i),
        ]),
      );
    return { conceder, revogar, destinatarios };
  }

  auditorias(clientes: number, quantidade: number) {
    return this.assinar(clientes, quantidade, this.contratos.auditoria, (c) =>
      auditoria.encodeFunctionData("logAccess", [
        enderecoAleatorio(), this.contas[c]!.address, id(`Observation/${Math.random()}`), 0, 0,
      ]),
    );
  }

  /** Consulta checkAccess para uma política ativa de cada cliente, criada aqui. */
  async verificacoes(clientes: number): Promise<object[]> {
    const { conceder, destinatarios } = await this.concessoes(clientes, 1);
    await this.enviarTodas(conceder.flat());
    return this.contas.slice(0, clientes).map((c, i) => this.consulta(c.address, destinatarios[i]![0]!));
  }

  private consulta(paciente: string, destinatario: string) {
    return {
      to: this.contratos.consentimento,
      data: consentimento.encodeFunctionData("checkAccess", [paciente, destinatario, TIPO]),
    };
  }

  private async enviarTodas(brutas: string[]) {
    const hashes: string[] = await this.rpc.todos(brutas.map((bruta) => ["eth_sendRawTransaction", [bruta]]));
    const resultados = await Promise.all(hashes.map((hash) => this.confirmador.esperar(hash)));
    if (resultados.some((sucesso) => !sucesso)) throw new Error("uma transação de preparação falhou");
  }

  /** Tempo do envio da revogação até checkAccess responder que não, em milissegundos. */
  async efeitoDaRevogacao(amostras: number): Promise<number[]> {
    const { conceder, revogar, destinatarios } = await this.concessoes(1, amostras);
    await this.enviarTodas(conceder.flat());
    const [revogacoes] = await revogar();
    const tempos: number[] = [];
    for (let i = 0; i < amostras; i++) {
      const consulta = this.consulta(this.contas[0]!.address, destinatarios[0]![i]!);
      const permitido = async () => BigInt(await this.rpc.chamar("eth_call", consulta, "latest")) === 1n;
      if (!(await permitido())) throw new Error("a política deveria estar ativa antes da revogação");
      // Espera sorteada, para o envio cair em pontos diferentes do intervalo entre blocos.
      await new Promise((resolver) => setTimeout(resolver, Math.random() * 1000));
      const inicio = performance.now();
      await this.rpc.chamar("eth_sendRawTransaction", revogacoes![i]!);
      while (await permitido()) {
        if (performance.now() - inicio > 120_000) throw new Error("a revogação não teve efeito em 120 s");
      }
      tempos.push(performance.now() - inicio);
    }
    return tempos;
  }

  /** Espera a fila de transações do nó esvaziar. */
  async esvaziar() {
    for (let i = 0; i < 240; i++) {
      const { localCount, remoteCount } = await this.rpc.chamar("txpool_besuStatistics");
      if (localCount + remoteCount === 0) return;
      await new Promise((resolver) => setTimeout(resolver, 500));
    }
    throw new Error("a fila de transações não esvaziou em 2 minutos");
  }
}

