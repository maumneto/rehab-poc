// Transporte da configuração FHIR: os recursos passam pela REHAB em execução, com autenticação,
// validação, consentimento, cifragem e auditoria reais.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Sistema } from "./codigos.ts";
import { SISTEMAS } from "./codigos.ts";
import type { Fhir } from "./fhir/comum.ts";

const { env } = process;
const GATEWAY = env.GATEWAY_URL ?? "https://127.0.0.1:3000";
const EMISSOR = env.OIDC_ISSUER ?? "https://127.0.0.1:8443/realms/rehab";
const VALIDADOR = env.FHIR_VALIDATOR_URL ?? "https://127.0.0.1:8081/fhir";
const GERADOS = env.REHAB_GENERATED_DIR ?? path.join(import.meta.dirname, "../../../infra/generated");
const TENTATIVAS = 4;

export interface Entrega {
  /** Motivo da recusa na validação; ausente se o recurso foi aceito. */
  recusa?: string;
  /** O que cada sistema destinatário leu. */
  recebido: Partial<Record<Sistema, Fhir>>;
}
export interface Transporte {
  /** Entrega os recursos de um paciente aos destinos. O primeiro recurso é o Patient. */
  trocar(paciente: string, recursos: Fhir[], destinos: Sistema[]): Promise<Entrega[]>;
  errosDeConformidade(recurso: Fhir): Promise<string[]>;
}

/** Sem serviços, para conferir os mapeamentos. Não serve como resultado do experimento. */
export const semRede: Transporte = {
  trocar: async (_paciente, recursos, destinos) =>
    recursos.map((recurso) => ({
      recebido: Object.fromEntries(destinos.map((d) => [d, JSON.parse(JSON.stringify(recurso))])),
    })),
  errosDeConformidade: async () => [],
};

const conta = (sistema: Sistema) => `qp03-sistema-${sistema.toLowerCase()}`;

/** Executa `tarefa` sobre os itens com no máximo `simultaneas` ao mesmo tempo, mantendo a ordem. */
export async function emParalelo<I, R>(itens: I[], simultaneas: number, tarefa: (item: I) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(itens.length);
  let proximo = 0;
  const trabalhar = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      resultados[i] = await tarefa(itens[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(simultaneas, itens.length) }, trabalhar));
  return resultados;
}

const motivos = (outcome: any): string[] =>
  (outcome?.issue ?? [])
    .filter((i: any) => i.severity === "error" || i.severity === "fatal")
    .map((i: any) => String(i.diagnostics));

export class Rehab implements Transporte {
  private readonly contas: Record<string, { senha: string; referencia: string }>;
  private readonly tokens = new Map<string, { valor: Promise<string>; renovarEm: number }>();

  constructor() {
    const arquivo = path.join(GERADOS, "pacientes.json");
    this.contas = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {};
  }

  /** Falha cedo, com a causa, se o ambiente não estiver pronto. */
  async conferir(pacientes: string[]) {
    if ([...pacientes, ...SISTEMAS.map(conta)].some((nome) => !this.contas[nome])) {
      throw new Error("faltam contas; rode npm run poc:subir (cria as contas e reinicia o gateway)");
    }
    const saude = await fetch(`${GATEWAY}/health`).catch(() => null);
    if (saude?.status !== 200) throw new Error(`o gateway não está pronto em ${GATEWAY}; rode npm run diagnostico`);
    for (const sistema of SISTEMAS) {
      const { status } = await this.chamar(conta(sistema), "GET", "/me");
      if (status !== 200) throw new Error("o gateway não conhece as contas dos sistemas; reinicie-o");
    }
  }

  private token(usuario: string): Promise<string> {
    const atual = this.tokens.get(usuario);
    if (atual && Date.now() < atual.renovarEm) return atual.valor;
    const pedir = async () => {
      const resposta = await fetch(`${EMISSOR}/protocol/openid-connect/token`, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "rehab-cli",
          username: usuario,
          password: this.contas[usuario]!.senha,
        }),
      });
      const corpo = (await resposta.json()) as { access_token?: string; expires_in: number };
      if (!corpo.access_token) throw new Error(`login de ${usuario} falhou: HTTP ${resposta.status}`);
      this.tokens.set(usuario, { valor, renovarEm: Date.now() + corpo.expires_in * 500 });
      return corpo.access_token;
    };
    const valor = pedir();
    // Enquanto o pedido está em curso, os demais aguardam o mesmo.
    this.tokens.set(usuario, { valor, renovarEm: Date.now() + 30_000 });
    valor.catch(() => this.tokens.delete(usuario));
    return valor;
  }

  /**
   * Uma falha de serviço (5xx ou rede) é repetida e, se persistir, interrompe o experimento: contá-la
   * como perda de informação misturaria indisponibilidade com interoperabilidade.
   */
  private async chamar(usuario: string, metodo: string, rota: string, corpo?: unknown) {
    for (let tentativa = 1; ; tentativa++) {
      try {
        const resposta = await fetch(`${GATEWAY}${rota}`, {
          method: metodo,
          headers: {
            authorization: `Bearer ${await this.token(usuario)}`,
            ...(corpo ? { "content-type": "application/json" } : {}),
          },
          body: corpo ? JSON.stringify(corpo) : undefined,
          signal: AbortSignal.timeout(180_000),
        });
        const texto = await resposta.text();
        if (resposta.status >= 500) throw new Error(`HTTP ${resposta.status} ${texto.slice(0, 300)}`);
        return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
      } catch (erro) {
        if (tentativa === TENTATIVAS) throw new Error(`${metodo} ${rota} falhou ${TENTATIVAS} vezes`, { cause: erro });
        await new Promise((resolver) => setTimeout(resolver, 2000 * tentativa));
      }
    }
  }

  private async exigir(status: number, chamada: ReturnType<Rehab["chamar"]>, oque: string) {
    const resposta = await chamada;
    if (resposta.status !== status) {
      throw new Error(`${oque}: HTTP ${resposta.status} ${JSON.stringify(resposta.corpo).slice(0, 300)}`);
    }
    return resposta.corpo;
  }

  /** O paciente autoriza os três sistemas, executa-se a troca e as políticas são revogadas. */
  async comConsentimento<R>(paciente: string, tarefa: () => Promise<R>): Promise<R> {
    const politicas: string[] = [];
    try {
      for (const sistema of SISTEMAS) {
        const pedido = this.chamar(paciente, "POST", "/consents", {
          grantee: this.contas[conta(sistema)]!.referencia,
          resourceTypes: ["Patient", "Encounter", "Observation", "Condition"],
          validUntil: new Date(Date.now() + 24 * 3600_000).toISOString(),
        });
        politicas.push((await this.exigir(201, pedido, "concessão")).policyId);
      }
      const resultado = await tarefa();
      for (const id of politicas) {
        const { status } = await this.chamar(paciente, "DELETE", `/consents/${id}`);
        // 409: já revogada por uma tentativa anterior, cuja resposta se perdeu.
        if (status !== 200 && status !== 409) throw new Error(`revogação: HTTP ${status}`);
      }
      return resultado;
    } catch (erro) {
      // Não tenta revogar: a causa costuma ser um serviço fora do ar, e as políticas vencem em um dia.
      throw new Error(`paciente ${paciente}`, { cause: erro });
    }
  }

  async trocar(paciente: string, recursos: Fhir[], destinos: Sistema[]): Promise<Entrega[]> {
    const [cadastro, ...clinicos] = recursos;
    const origem = SISTEMAS.find((s) => !destinos.includes(s))!;
    return [
      await this.entregar(cadastro, destinos, () => this.enviarCadastro(paciente, cadastro)),
      ...(await emParalelo(clinicos, 5, (recurso) =>
        this.entregar(recurso, destinos, () =>
          this.chamar(conta(origem), "POST", `/fhir/${recurso.resourceType}`, recurso),
        ),
      )),
    ];
  }

  private async entregar(recurso: Fhir, destinos: Sistema[], enviar: () => ReturnType<Rehab["chamar"]>) {
    const { status, corpo } = await enviar();
    if (status === 422) return { recusa: motivos(corpo).join("; ") || "sem motivo", recebido: {} };
    if (status !== 201 && status !== 200) {
      throw new Error(`envio de ${recurso.resourceType}: HTTP ${status} ${JSON.stringify(corpo).slice(0, 300)}`);
    }
    const lidos = await Promise.all(
      destinos.map(async (destino) => [
        destino,
        await this.exigir(200, this.chamar(conta(destino), "GET", `/fhir/${recurso.resourceType}/${corpo.id}`), "leitura"),
      ]),
    );
    return { recebido: Object.fromEntries(lidos) as Entrega["recebido"] };
  }

  /** Só o paciente envia o próprio cadastro. Se já houver um, a versão nova o substitui. */
  private async enviarCadastro(paciente: string, cadastro: Fhir) {
    const resposta = await this.chamar(paciente, "POST", "/fhir/Patient", cadastro);
    if (resposta.status !== 409) return resposta;
    return this.chamar(paciente, "PUT", `/fhir/Patient/${paciente}`, { ...cadastro, id: paciente });
  }

  /** Valida o que foi recebido direto no HAPI, sem passar pelo gateway. */
  async errosDeConformidade(recurso: Fhir): Promise<string[]> {
    const resposta = await fetch(`${VALIDADOR}/${recurso.resourceType}/$validate`, {
      method: "POST",
      headers: { "content-type": "application/fhir+json", accept: "application/fhir+json" },
      body: JSON.stringify(recurso),
      signal: AbortSignal.timeout(120_000),
    });
    const outcome = (await resposta.json()) as any;
    if (outcome.resourceType !== "OperationOutcome") throw new Error(`validador: HTTP ${resposta.status}`);
    return motivos(outcome);
  }
}
