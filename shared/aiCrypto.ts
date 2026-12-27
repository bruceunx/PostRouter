const ENC_PREFIX = 'enc:v1:';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(secret: string, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const material = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`postrouter-ai-settings-v1:${secret}`)
  );
  return globalThis.crypto.subtle.importKey(
    'raw',
    material,
    { name: 'AES-GCM' },
    false,
    [usage]
  );
}

export async function encryptAiSecret(plaintext: string, secret: string): Promise<string> {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new Error('Cannot encrypt an empty API key.');
  }
  if (!secret || secret.length < 8) {
    throw new Error('Server signing secret is required to encrypt AI credentials.');
  }
  const key = await deriveAesKey(secret, 'encrypt');
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(trimmed);
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
  );
  return `${ENC_PREFIX}${toBase64(iv)}:${toBase64(ciphertext)}`;
}

export async function decryptAiSecret(stored: string | null | undefined, secret: string): Promise<string | null> {
  if (!stored || typeof stored !== 'string') return null;
  if (!stored.startsWith(ENC_PREFIX)) return null;
  if (!secret || secret.length < 8) return null;
  const rest = stored.slice(ENC_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0) return null;
  const ivB64 = rest.slice(0, colonIdx);
  const cipherB64 = rest.slice(colonIdx + 1);
  if (!ivB64 || !cipherB64) return null;
  try {
    const iv = fromBase64(ivB64);
    const cipherBytes = fromBase64(cipherB64);
    const key = await deriveAesKey(secret, 'decrypt');
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherBytes
    );
    const decoded = new TextDecoder().decode(plainBuf).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

export function maskAiApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return '••••••••';
  }
  return `${trimmed.slice(0, 3)}••••••${trimmed.slice(-4)}`;
}
