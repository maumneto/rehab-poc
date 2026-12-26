// Cifragem e compromisso do conteúdo clínico (requisitos, seções 6.3 e 10).
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "./domain.ts";
import type { KeyPort } from "./ports.ts";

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

const tampered = () =>
  new AppError(409, "conflict", "o conteúdo armazenado não confere com o compromisso gravado na cadeia");

/** Cifra com uma chave nova e devolve o envelope e o compromisso HMAC-SHA256(kc_mac, ciphertext). */
export async function seal(plaintext: Uint8Array, keys: KeyPort) {
  const { keyId, encryption, mac } = await keys.create();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALG, encryption, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const envelope: Envelope = {
    alg: ALG,
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    keyId,
  };
  return {
    content: Buffer.from(JSON.stringify(envelope)),
    commitment: `0x${commit(mac, ciphertext).toString("hex")}`,
  };
}

/** Verifica o compromisso e só então decifra. Qualquer divergência interrompe a entrega com 409. */
export async function open(content: Uint8Array, commitment: string, keys: KeyPort): Promise<Buffer> {
  let envelope: Envelope;
  try {
    envelope = JSON.parse(Buffer.from(content).toString("utf8")) as Envelope;
    if (envelope.alg !== ALG) throw tampered();
  } catch {
    throw tampered();
  }
  const key = await keys.get(String(envelope.keyId));
  if (!key) throw tampered();

  try {
    const ciphertext = Buffer.from(envelope.ciphertext, "base64");
    const expected = Buffer.from(commitment.slice(2), "hex");
    if (!timingSafeEqual(commit(key.mac, ciphertext), expected)) throw tampered();

    const decipher = createDecipheriv(ALG, key.encryption, Buffer.from(envelope.iv, "base64"), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw tampered();
  }
}
