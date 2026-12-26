import { unavailable } from "../../domain.ts";
import type { StoragePort } from "../../ports.ts";

export class IpfsStorage implements StoragePort {
  constructor(private readonly url: string) {}

  async put(content: Uint8Array): Promise<string> {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from(content)]));
    const response = await this.call("add?cid-version=1&pin=true", form);
    return ((await response.json()) as { Hash: string }).Hash;
  }

  async get(cid: string): Promise<Uint8Array> {
    const response = await this.call(`cat?arg=${encodeURIComponent(cid)}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async remove(cid: string) {
    try {
      await this.call(`pin/rm?arg=${encodeURIComponent(cid)}`);
    } catch (error) {
      // Já removido antes: segue para a coleta, que pode ter falhado da outra vez.
      if (!/not pinned/.test(String((error as Error).cause))) throw error;
    }
    const response = await this.call("repo/gc?quiet=true");
    await response.text(); // a coleta só termina quando a resposta acaba
  }

  async ping() {
    await this.call("version");
  }

  private async call(path: string, body?: FormData): Promise<Response> {
    try {
      const response = await fetch(`${this.url}/api/v0/${path}`, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      return response;
    } catch (error) {
      throw unavailable("armazenamento IPFS", error);
    }
  }
}
