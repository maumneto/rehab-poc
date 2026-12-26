import { unavailable } from "../../domain.ts";
import type { ContentKeys, KeyPort } from "../../ports.ts";

/** Chaves de conteúdo no OpenBao, em uma área KV versão 1, que não guarda histórico (ADR 014). */
export class OpenBaoKeys implements KeyPort {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  async save(keyId: string, keys: ContentKeys) {
    await this.call("POST", keyId, {
      encryption: Buffer.from(keys.encryption).toString("hex"),
      mac: Buffer.from(keys.mac).toString("hex"),
    });
  }

  async get(keyId: string): Promise<ContentKeys | null> {
    const response = await this.call("GET", keyId);
    if (response.status === 404) return null;
    const { data } = (await response.json()) as { data: { encryption: string; mac: string } };
    return { encryption: Buffer.from(data.encryption, "hex"), mac: Buffer.from(data.mac, "hex") };
  }

  async destroy(keyId: string) {
    await this.call("DELETE", keyId);
  }

  async ping() {
    // Também confirma que a credencial do gateway é válida: sem ela, a resposta é 403.
    await this.call("GET", "ping");
  }

  private async call(method: string, keyId: string, body?: unknown): Promise<Response> {
    try {
      const response = await fetch(`${this.url}/v1/rehab/conteudo/${encodeURIComponent(keyId)}`, {
        method,
        headers: { "x-vault-token": this.token },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok && response.status !== 404) {
        throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      }
      return response;
    } catch (error) {
      throw unavailable("cofre de chaves", error);
    }
  }
}
