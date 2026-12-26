import crypto from "node:crypto";
import { PasswordReset } from "../db";
import { newId } from "../utils";

/**
 * Password-reset tokens: the raw token goes only into the emailed link;
 * the DB stores its SHA-256 hash. Single-use, 1-hour expiry. Creating a
 * new token invalidates the user's previous unused ones. Tokens and
 * passwords are never logged.
 */

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export async function createPasswordResetToken(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  await PasswordReset.updateMany({ user_id: userId, used_at: null }, { $set: { used_at: now } });
  await PasswordReset.create({
    id: newId(),
    user_id: userId,
    token_hash: hashToken(token),
    expires_at: now + RESET_TOKEN_TTL_MS,
    used_at: null,
    created_at: now,
  });
  return token;
}

/** Atomically consume a token; returns the user id, or null if invalid/expired/used. */
export async function consumePasswordResetToken(token: unknown): Promise<string | null> {
  if (typeof token !== "string" || !token) return null;
  const now = Date.now();
  const row = await PasswordReset.findOneAndUpdate(
    { token_hash: hashToken(token), used_at: null, expires_at: { $gt: now } },
    { $set: { used_at: now } },
    { returnDocument: "after" },
  ).lean();
  return row ? row.user_id : null;
}
