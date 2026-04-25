const PBKDF2_ITERATIONS = 250_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export type EncryptionEnvelope = {
  wrappedKey: string;
  salt: string;
  keyIv: string;
  contentIv: string;
};

function randomBytes(n: number): Uint8Array {
  const buf = new Uint8Array(n);
  crypto.getRandomValues(buf);
  return buf;
}

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromB64(s: string): Uint8Array {
  const binary = atob(s);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveWrapKey(accessKey: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(accessKey),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

async function generateContentKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

export async function encryptForKey(
  plaintext: ArrayBuffer | Uint8Array,
  accessKey: string,
): Promise<{ ciphertext: Uint8Array; envelope: EncryptionEnvelope }> {
  const salt = randomBytes(SALT_BYTES);
  const keyIv = randomBytes(IV_BYTES);
  const contentIv = randomBytes(IV_BYTES);

  const contentKey = await generateContentKey();
  const wrapKey = await deriveWrapKey(accessKey, salt);

  const dataView = plaintext instanceof Uint8Array ? plaintext : new Uint8Array(plaintext);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: contentIv as BufferSource },
      contentKey,
      dataView as BufferSource,
    ),
  );

  const wrappedKey = new Uint8Array(
    await crypto.subtle.wrapKey("raw", contentKey, wrapKey, {
      name: "AES-GCM",
      iv: keyIv as BufferSource,
    }),
  );

  return {
    ciphertext,
    envelope: {
      wrappedKey: toB64(wrappedKey),
      salt: toB64(salt),
      keyIv: toB64(keyIv),
      contentIv: toB64(contentIv),
    },
  };
}

export async function encryptTextForKey(
  text: string,
  accessKey: string,
): Promise<{ encText: string; envelope: EncryptionEnvelope }> {
  const bytes = new TextEncoder().encode(text);
  const { ciphertext, envelope } = await encryptForKey(bytes, accessKey);
  return { encText: toB64(ciphertext), envelope };
}

export async function decryptForKey(
  ciphertext: Uint8Array,
  envelope: EncryptionEnvelope,
  accessKey: string,
): Promise<Uint8Array> {
  const salt = fromB64(envelope.salt);
  const keyIv = fromB64(envelope.keyIv);
  const contentIv = fromB64(envelope.contentIv);
  const wrappedKey = fromB64(envelope.wrappedKey);

  const wrapKey = await deriveWrapKey(accessKey, salt);
  const contentKey = await crypto.subtle.unwrapKey(
    "raw",
    wrappedKey as BufferSource,
    wrapKey,
    { name: "AES-GCM", iv: keyIv as BufferSource },
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );

  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: contentIv as BufferSource },
      contentKey,
      ciphertext as BufferSource,
    ),
  );
}

export async function decryptTextForKey(
  encText: string,
  envelope: EncryptionEnvelope,
  accessKey: string,
): Promise<string> {
  const plain = await decryptForKey(fromB64(encText), envelope, accessKey);
  return new TextDecoder().decode(plain);
}

export function generateAccessKey(): string {
  const buf = randomBytes(4);
  const n =
    ((buf[0]! << 24) >>> 0) +
    ((buf[1]! << 16) >>> 0) +
    ((buf[2]! << 8) >>> 0) +
    (buf[3]! >>> 0);
  return (n % 1_000_000).toString().padStart(6, "0");
}
