import type {
  LlmVendorId,
  VendorConfig,
  VendorId,
  VendorVault,
} from '../core/types';
import { createDefaultVault } from './vault';

export const CREDENTIALS_FILE_FORMAT = 'ftc-scout-credentials-v1' as const;
export const DEFAULT_PBKDF2_ITERATIONS = 250_000;

export interface EncryptedCredentialsFile {
  format: typeof CREDENTIALS_FILE_FORMAT;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: string;
  hint?: {
    configuredCount: number;
  };
}

export interface CredentialsPayload {
  version: 1;
  activeLlmVendor: LlmVendorId;
  globalProxyUrl?: string;
  vendors: Record<VendorId, VendorConfig>;
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      'Web Crypto API is unavailable in this context. Serve over HTTPS or http://localhost to encrypt/decrypt credentials.',
    );
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function countConfiguredCredentials(vault: VendorVault): {
  totalWithSecrets: number;
  vendors: VendorId[];
} {
  const vendors: VendorId[] = [];
  for (const id of Object.keys(vault.vendors) as VendorId[]) {
    const cfg = vault.vendors[id];
    if (!cfg) continue;
    if (cfg.apiKey?.trim() || cfg.username?.trim()) {
      vendors.push(id);
    }
  }
  return { totalWithSecrets: vendors.length, vendors };
}

export function evaluatePasswordStrength(password: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
} {
  if (!password) return { score: 0, label: 'Enter passphrase' };
  if (password.length < 6) return { score: 1, label: 'Too short (min 6)' };

  let points = 1;
  if (password.length >= 10) points += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) points += 1;
  if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) points += 1;
  else if (password.length >= 14) points += 1;

  const clamped = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Strong',
    4: 'Very strong',
  };
  return { score: clamped, label: labels[clamped] };
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(password)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      iterations,
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

/**
 * Encrypts all VendorVault credentials and routing settings with PBKDF2-SHA256 + AES-256-GCM.
 */
export async function encryptCredentials(
  vault: VendorVault,
  password: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<string> {
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const subtle = getSubtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(password, salt, iterations, ['encrypt']);

  const payload: CredentialsPayload = {
    version: 1,
    activeLlmVendor: vault.activeLlmVendor,
    globalProxyUrl: vault.globalProxyUrl,
    vendors: vault.vendors,
  };

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(plaintext),
  );

  const summary = countConfiguredCredentials(vault);
  const envelope: EncryptedCredentialsFile = {
    format: CREDENTIALS_FILE_FORMAT,
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-256-GCM',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
    exportedAt: new Date().toISOString(),
    hint: { configuredCount: summary.totalWithSecrets },
  };

  return JSON.stringify(envelope, null, 2);
}

/**
 * Validates and parses an uploaded `.ftccreds.json` envelope before password entry.
 */
export function parseEncryptedCredentialsEnvelope(
  rawJson: string,
): EncryptedCredentialsFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid credentials file structure.');
  }
  const obj = parsed as Partial<EncryptedCredentialsFile>;
  if (obj.format !== CREDENTIALS_FILE_FORMAT) {
    throw new Error(
      'Unrecognized file format. Expected an FTC//SCOUT encrypted credentials file.',
    );
  }
  if (obj.kdf !== 'PBKDF2-SHA256' || obj.cipher !== 'AES-256-GCM') {
    throw new Error('Unsupported encryption parameters in credentials file.');
  }
  if (
    typeof obj.iterations !== 'number' ||
    obj.iterations < 1000 ||
    typeof obj.salt !== 'string' ||
    typeof obj.iv !== 'string' ||
    typeof obj.ciphertext !== 'string'
  ) {
    throw new Error('Credentials file is missing required cryptographic fields.');
  }

  return obj as EncryptedCredentialsFile;
}

/**
 * Decrypts an encrypted credentials file using the user's passphrase.
 */
export async function decryptCredentials(
  rawJson: string,
  password: string,
): Promise<CredentialsPayload> {
  if (!password) {
    throw new Error('Enter the password used to encrypt this file.');
  }

  const envelope = parseEncryptedCredentialsEnvelope(rawJson);
  const subtle = getSubtleCrypto();

  let decryptedBuf: ArrayBuffer;
  try {
    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);
    const aesKey = await deriveAesKey(password, salt, envelope.iterations, [
      'decrypt',
    ]);
    decryptedBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(ciphertext),
    );
  } catch {
    throw new Error('Incorrect password or corrupted credentials file.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(decryptedBuf));
  } catch {
    throw new Error('Incorrect password or corrupted credentials file.');
  }

  if (
    !payload ||
    typeof payload !== 'object' ||
    (payload as Partial<CredentialsPayload>).version !== 1 ||
    !(payload as Partial<CredentialsPayload>).vendors
  ) {
    throw new Error('Incorrect password or corrupted credentials file.');
  }

  return payload as CredentialsPayload;
}

/**
 * Applies decrypted vendor credentials and proxy/LLM settings onto the local
 * vault while preserving the current machine's target event, season, and team #.
 */
export function applyDecryptedCredentials(
  currentVault: VendorVault,
  payload: CredentialsPayload,
): VendorVault {
  const defaultVendors = createDefaultVault().vendors;
  const mergedVendors: Record<VendorId, VendorConfig> = {
    ...defaultVendors,
  };

  for (const id of Object.keys(defaultVendors) as VendorId[]) {
    const incoming = payload.vendors?.[id];
    if (incoming && typeof incoming === 'object') {
      mergedVendors[id] = {
        ...defaultVendors[id],
        ...currentVault.vendors[id],
        ...incoming,
        id,
      };
    } else if (currentVault.vendors[id]) {
      mergedVendors[id] = { ...currentVault.vendors[id], id };
    }
  }

  return {
    ...currentVault,
    activeLlmVendor: payload.activeLlmVendor ?? currentVault.activeLlmVendor,
    globalProxyUrl:
      payload.globalProxyUrl !== undefined
        ? payload.globalProxyUrl
        : currentVault.globalProxyUrl,
    vendors: mergedVendors,
  };
}
