// PROVISÓRIO (ADR 011): guarda cada par de chaves em um arquivo em claro, só para desenvolvimento.
// Será substituído pelo OpenBao no M3.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ContentKeys, KeyPort } from "../../ports.ts";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export class FileKeyStore implements KeyPort {
  constructor(private readonly directory: string) {}

  async create(): Promise<ContentKeys & { keyId: string }> {
    const keyId = randomUUID();
    const encryption = randomBytes(32);
    const mac = randomBytes(32);
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeFile(
      this.file(keyId),
      JSON.stringify({ encryption: encryption.toString("hex"), mac: mac.toString("hex") }),
      { mode: 0o600, flag: "wx" },
    );
    return { keyId, encryption, mac };
  }

  async get(keyId: string): Promise<ContentKeys | null> {
    // O keyId vem do IPFS: sem esta verificação, poderia apontar para outro arquivo.
    if (!UUID.test(keyId)) return null;
    try {
      const { encryption, mac } = JSON.parse(await readFile(this.file(keyId), "utf8"));
      return { encryption: Buffer.from(encryption, "hex"), mac: Buffer.from(mac, "hex") };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  private file(keyId: string) {
    return path.join(this.directory, `${keyId}.json`);
  }
}
