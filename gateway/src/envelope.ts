// Cifragem e compromisso do conteúdo clínico (requisitos, seções 6.3 e 10).
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "./domain.ts";
import type { ContentKeys } from "./ports.ts";

const ALG = "aes-256-gcm";

interface Envelope {
  alg: string;
  iv: string;
  ciphertext: string;
  tag: string;
  keyId: string;
}

const commit = (mac: Uint8Array, ciphertext: Uint8Array) =>
  createHmac("sha256", mac).update(ciphertext).digest();

export const tampered = () =>
  new AppError(409, "conflict", "o conteúdo armazenado não confere com o compromisso gravado na cadeia");

/**
 * Cifra com chaves novas e calcula o compromisso HMAC-SHA256(kc_mac, ciphertext).
 *
 * O compromisso também identifica as chaves no cofre. Como ele está na cadeia, o gateway encontra
 * as chaves certas, inclusive para destruí-las, sem confiar no que veio do IPFS.
 */
export function seal(plaintext: Uint8Array) {
  const keys: ContentKeys = { encryption: randomBytes(32), mac: randomBytes(32) };
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALG, keys.encryption, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const commitment = `0x${commit(keys.mac, ciphertext).toString("hex")}`;
  const envelope: Envelope = {
    alg: ALG,
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    keyId: commitment,
  };
  return { content: Buffer.from(JSON.stringify(envelope)), commitment, keys };
}

/** Verifica o compromisso e só então decifra. Qualquer divergência interrompe a entrega com 409. */
export function open(content: Uint8Array, commitment: string, keys: ContentKeys): Buffer {
  try {
    const envelope = JSON.parse(Buffer.from(content).toString("utf8")) as Envelope;
    if (envelope.alg !== ALG || envelope.keyId !== commitment) throw tampered();

    const ciphertext = Buffer.from(envelope.ciphertext, "base64");
    const expected = Buffer.from(commitment.slice(2), "hex");
    if (!timingSafeEqual(commit(keys.mac, ciphertext), expected)) throw tampered();

    const decipher = createDecipheriv(ALG, keys.encryption, Buffer.from(envelope.iv, "base64"), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw tampered();
  }
}
