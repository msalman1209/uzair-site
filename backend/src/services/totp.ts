import crypto from "node:crypto";
import { config } from "../config";

/**
 * TOTP two-factor auth (RFC 6238, SHA-1, 6 digits, 30s period — the
 * authenticator-app standard) + AES-256-GCM encryption of the shared
 * secret at rest.
 *
 * Encryption key: TWO_FACTOR_ENCRYPTION_KEY when set (64-char hex or
 * base64 32-byte key used as-is; any other value SHA-256-derived as a
 * passphrase), otherwise derived from JWT_SECRET. Rotating the key source
 * makes stored secrets undecryptable (2FA then fails closed at login), so
 * set TWO_FACTOR_ENCRYPTION_KEY in production and keep it stable.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function totpCode(secret: string, atMs: number = Date.now()): string {
  const counter = Math.floor(atMs / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Verify a 6-digit code, allowing ±1 period of clock drift. */
export function verifyTotp(secret: string, code: unknown, atMs: number = Date.now()): boolean {
  if (typeof code !== "string" && typeof code !== "number") return false;
  const clean = String(code).replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  for (const drift of [-30_000, 0, 30_000]) {
    const expected = totpCode(secret, atMs + drift);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) return true;
  }
  return false;
}

export function otpauthUrl(secret: string, accountEmail: string): string {
  const label = encodeURIComponent(`NEXTPVA:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=NEXTPVA&algorithm=SHA1&digits=6&period=30`;
}

function encryptionKey(): Buffer {
  const raw = (config.twoFactorEncryptionKey || "").trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
    try {
      const decoded = Buffer.from(raw, "base64");
      if (decoded.length === 32) return decoded;
    } catch {
      /* fall through to passphrase derivation */
    }
    return crypto.createHash("sha256").update(`nextpva-2fa:${raw}`).digest();
  }
  return crypto.createHash("sha256").update(`nextpva-2fa:${config.jwtSecret}`).digest();
}

/** Encrypt a TOTP secret for storage: "v1:<iv>:<tag>:<ciphertext>" (base64url). */
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(":");
}

/** Decrypt a stored TOTP secret; null when undecryptable (key rotated/corrupt). */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  try {
    const [version, ivB64, tagB64, dataB64] = stored.split(":");
    if (version !== "v1" || !ivB64 || !tagB64 || !dataB64) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
