import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";
import { config } from "./config";

/**
 * MongoDB data layer (Mongoose). Replaces the old SQLite (node:sqlite) layer.
 *
 * Field names and value shapes are kept identical to the old SQLite rows so
 * every route/service behaves exactly as before: ids are UUID strings,
 * balances are USD numbers, codes are 6-digit strings, timestamps are ms
 * epoch numbers in `created_at` / `expires_at` / `confirmed_at`.
 *
 * The Mongo `_id` (ObjectId) exists on every document but is never exposed
 * by the API — publicUser/publicActivation only return the `id` field.
 */

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  balance: number;
  referral_code: string;
  referred_by: string | null;
  api_key: string | null;
  token_version: number;
  two_factor_enabled: boolean;
  two_factor_secret_enc: string | null;
  two_factor_pending_secret_enc: string | null;
  deleted_at: number | null;
  notifications: { email: boolean; sms: boolean; lowBalance: boolean };
  created_at: number;
}

export interface TxRow {
  id: string;
  user_id: string;
  type: "topup" | "purchase" | "refund" | "referral" | "transfer";
  amount: number;
  description: string;
  created_at: number;
}

export interface ActivationRow {
  id: string;
  user_id: string;
  service: string;
  country: string;
  country_code: string;
  server: string;
  server_name: string;
  number: string;
  price: number;
  status: "listening" | "received" | "expired" | "cancelled";
  code: string | null;
  created_at: number;
  expires_at: number;
  api_link: string;
  api_token: string;
  refundable: number; // 0 | 1
  refunded: boolean;
  /** Provider that rented this number: "simulated" | "icksms" | ... (see providers/registry.ts). */
  provider: string;
  /** The provider's own activation id (for getSms / cancel). Null for simulated. */
  provider_activation_id: string | null;
  /** What the provider charged, in USDT. Null when unknown / simulated. */
  provider_price: number | null;
  /** Provider rental expiry (ms epoch). Null when the provider gives none. */
  provider_expires_at: number | null;
}

export interface TopupRow {
  id: string;
  user_id: string;
  amount: number;
  method: string;
  address: string;
  /** pending = waiting for payment/verification;
   *  detected = matching on-chain payment seen, awaiting confirmations;
   *  confirmed = credited (auto-detected or operator approved);
   *  expired = unique-amount window passed unpaid (manual queue);
   *  rejected = operator rejected (no credit). */
  status: "pending" | "detected" | "confirmed" | "expired" | "rejected";
  /** Transaction hash/reference the user pasted when submitting "I have paid". */
  tx_ref: string | null;
  created_at: number;
  confirmed_at: number | null;
  /** Unique exact crypto amount to send, 4dp string ("10.0037"). Null for
   *  manual-only methods. The suffix identifies this invoice on-chain. */
  exact_amount: string | null;
  /** True when the blockchain watcher may auto-credit this top-up. */
  auto_detect: boolean;
  /** Auto-credit window end (ms epoch). Payment tx time must be <= this. */
  expires_at: number | null;
  /** On-chain tx hash matched by the watcher / verified manual submit.
   *  ALWAYS stored normalized (trimmed, lower-case, no 0x prefix) and
   *  unique across top-ups — one tx can credit at most one top-up, ever. */
  tx_hash: string | null;
  detected_at: number | null;
  confirmations: number | null;
  /** On-chain verification of the submitted tx hash (manual submit path).
   *  unverified = no hash checked yet (or a non-hash reference);
   *  verified-match = real USDT payment to our wallet matching this
   *  invoice; verified-mismatch = real payment to our wallet but amount /
   *  timing differs (admin decides, never auto-credited);
   *  already-used = this tx already belongs to another top-up. */
  verification_status: "unverified" | "verified-match" | "verified-mismatch" | "already-used";
  /** Verified on-chain amount in USDT (decimal string), when checked. */
  verified_amount: string | null;
  /** Verified on-chain recipient (our wallet), when checked. */
  verified_recipient: string | null;
  /** Verified on-chain tx timestamp (ms epoch), when checked. */
  verified_tx_at: number | null;
  verified_confirmations: number | null;
  verification_note: string | null;
}

/**
 * Forever registry of claimed transaction hashes/references. A row is
 * created atomically (unique normalized_hash) the first time a tx is
 * auto-detected, manually submitted+verified, or approved by the admin.
 * Rows are never deleted — not on rejection, not on expiry — so the
 * same tx can never credit a second top-up on any account, ever.
 */
export interface TxClaimRow {
  id: string;
  /** Normalized hash/reference: trimmed, lower-case, 0x stripped. */
  normalized_hash: string;
  topup_id: string;
  user_id: string;
  source: "auto" | "manual" | "admin";
  created_at: number;
}

export interface ReferralRow {
  id: string;
  referrer_id: string;
  referred_user_id: string;
  earned: number;
  created_at: number;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  dedupe_key: string | null;
  created_at: number;
}

export interface ReferralEarningRow {
  id: string;
  referrer_id: string;
  referred_user_id: string;
  purchase_amount: number;
  earned: number;
  service: string | null;
  created_at: number;
}

export interface PasswordResetRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: number;
  used_at: number | null;
  created_at: number;
}

const notificationsSchema = new Schema(
  {
    email: { type: Boolean, default: true },
    sms: { type: Boolean, default: true },
    lowBalance: { type: Boolean, default: false },
  },
  { _id: false },
);

const userSchema = new Schema<UserRow>({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password_hash: { type: String, required: true },
  balance: { type: Number, required: true, default: 0 },
  referral_code: { type: String, required: true, unique: true },
  referred_by: { type: String, default: null },
  // Partial unique: many users have no key yet (null), string keys are unique.
  // (A sparse index would still index explicit nulls and collide.)
  api_key: {
    type: String,
    default: null,
    index: { unique: true, partialFilterExpression: { api_key: { $type: "string" } } },
  },
  token_version: { type: Number, required: true, default: 0 },
  two_factor_enabled: { type: Boolean, required: true, default: false },
  two_factor_secret_enc: { type: String, default: null },
  two_factor_pending_secret_enc: { type: String, default: null },
  deleted_at: { type: Number, default: null },
  notifications: { type: notificationsSchema, default: () => ({}) },
  created_at: { type: Number, required: true },
});

const txSchema = new Schema<TxRow>({
  id: { type: String, required: true, unique: true },
  user_id: { type: String, required: true, index: true },
  type: { type: String, required: true, enum: ["topup", "purchase", "refund", "referral", "transfer"] },
  amount: { type: Number, required: true },
  description: { type: String, required: true },
  created_at: { type: Number, required: true },
});

const activationSchema = new Schema<ActivationRow>({
  id: { type: String, required: true, unique: true },
  user_id: { type: String, required: true, index: true },
  service: { type: String, required: true },
  country: { type: String, required: true },
  country_code: { type: String, required: true },
  server: { type: String, required: true },
  server_name: { type: String, required: true },
  number: { type: String, required: true },
  price: { type: Number, required: true },
  status: { type: String, required: true, default: "listening", enum: ["listening", "received", "expired", "cancelled"] },
  code: { type: String, default: null },
  created_at: { type: Number, required: true },
  expires_at: { type: Number, required: true },
  api_link: { type: String, required: true },
  api_token: { type: String, required: true, unique: true },
  refundable: { type: Number, required: true, default: 1 },
  refunded: { type: Boolean, required: true, default: false },
  provider: { type: String, required: true, default: "simulated" },
  provider_activation_id: { type: String, default: null },
  provider_price: { type: Number, default: null },
  provider_expires_at: { type: Number, default: null },
});

const topupSchema = new Schema<TopupRow>({
  id: { type: String, required: true, unique: true },
  user_id: { type: String, required: true, index: true },
  amount: { type: Number, required: true },
  method: { type: String, required: true },
  address: { type: String, required: true },
  status: { type: String, required: true, default: "pending", enum: ["pending", "detected", "confirmed", "expired", "rejected"] },
  tx_ref: { type: String, default: null, index: true },
  created_at: { type: Number, required: true },
  confirmed_at: { type: Number, default: null },
  exact_amount: { type: String, default: null },
  auto_detect: { type: Boolean, required: true, default: false },
  expires_at: { type: Number, default: null },
  // One on-chain tx can credit at most one top-up, ever.
  tx_hash: {
    type: String,
    default: null,
    index: { unique: true, partialFilterExpression: { tx_hash: { $type: "string" } } },
  },
  detected_at: { type: Number, default: null },
  confirmations: { type: Number, default: null },
  verification_status: {
    type: String, required: true, default: "unverified",
    enum: ["unverified", "verified-match", "verified-mismatch", "already-used"],
  },
  verified_amount: { type: String, default: null },
  verified_recipient: { type: String, default: null },
  verified_tx_at: { type: Number, default: null },
  verified_confirmations: { type: Number, default: null },
  verification_note: { type: String, default: null },
});

const txClaimSchema = new Schema<TxClaimRow>({
  id: { type: String, required: true, unique: true },
  normalized_hash: { type: String, required: true, unique: true },
  topup_id: { type: String, required: true, index: true },
  user_id: { type: String, required: true },
  source: { type: String, required: true, enum: ["auto", "manual", "admin"] },
  created_at: { type: Number, required: true },
});
// A unique exact amount may be held by only one ACTIVE invoice per
// method+address; expiry/confirmation releases the suffix for reuse.
topupSchema.index(
  { method: 1, address: 1, exact_amount: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["pending", "detected"] }, exact_amount: { $type: "string" } } },
);

const referralSchema = new Schema<ReferralRow>({
  id: { type: String, required: true, unique: true },
  referrer_id: { type: String, required: true, index: true },
  referred_user_id: { type: String, required: true, unique: true },
  earned: { type: Number, required: true, default: 0 },
  created_at: { type: Number, required: true },
});

const notificationSchema = new Schema<NotificationRow>({
  id: { type: String, required: true, unique: true },
  user_id: { type: String, required: true, index: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  href: { type: String, default: null },
  read: { type: Boolean, required: true, default: false },
  // Partial unique: dedupes e.g. code-received per activation; nulls repeat.
  dedupe_key: {
    type: String,
    default: null,
    index: { unique: true, partialFilterExpression: { dedupe_key: { $type: "string" } } },
  },
  created_at: { type: Number, required: true },
});

const referralEarningSchema = new Schema<ReferralEarningRow>({
  id: { type: String, required: true, unique: true },
  referrer_id: { type: String, required: true, index: true },
  referred_user_id: { type: String, required: true, index: true },
  purchase_amount: { type: Number, required: true },
  earned: { type: Number, required: true },
  service: { type: String, default: null },
  created_at: { type: Number, required: true },
});

const passwordResetSchema = new Schema<PasswordResetRow>({
  id: { type: String, required: true, unique: true },
  user_id: { type: String, required: true, index: true },
  token_hash: { type: String, required: true, unique: true },
  expires_at: { type: Number, required: true },
  used_at: { type: Number, default: null },
  created_at: { type: Number, required: true },
});

export const User: Model<UserRow> = mongoose.models.User || mongoose.model<UserRow>("User", userSchema);
export const Transaction: Model<TxRow> = mongoose.models.Transaction || mongoose.model<TxRow>("Transaction", txSchema);
export const Activation: Model<ActivationRow> =
  mongoose.models.Activation || mongoose.model<ActivationRow>("Activation", activationSchema);
export const TopUp: Model<TopupRow> = mongoose.models.TopUp || mongoose.model<TopupRow>("TopUp", topupSchema);
export const TxClaim: Model<TxClaimRow> =
  mongoose.models.TxClaim || mongoose.model<TxClaimRow>("TxClaim", txClaimSchema);
export const Referral: Model<ReferralRow> =
  mongoose.models.Referral || mongoose.model<ReferralRow>("Referral", referralSchema);
export const Notification: Model<NotificationRow> =
  mongoose.models.Notification || mongoose.model<NotificationRow>("Notification", notificationSchema);
export const ReferralEarning: Model<ReferralEarningRow> =
  mongoose.models.ReferralEarning || mongoose.model<ReferralEarningRow>("ReferralEarning", referralEarningSchema);
export const PasswordReset: Model<PasswordResetRow> =
  mongoose.models.PasswordReset || mongoose.model<PasswordResetRow>("PasswordReset", passwordResetSchema);

/** Strip Mongoose internals (_id, __v) from a lean document. */
export function cleanRow<T extends object>(doc: (T & { _id?: unknown; __v?: unknown }) | null): T | undefined {
  if (!doc) return undefined;
  const { _id: _ignoredId, __v: _ignoredV, ...rest } = doc as T & { _id?: unknown; __v?: unknown };
  return rest as T;
}

/**
 * Legacy rows may hold a non-normalized tx_hash ("0xABC…", padded spaces)
 * from before tx-reuse hardening. Normalize them in place so the unique
 * index and claim checks compare like with like. A row whose normalized
 * hash collides with another top-up is a pre-existing duplicate: it is
 * flagged already-used for the admin and left otherwise untouched (its
 * credit, if any, already happened — we never silently un-credit).
 * Best-effort: failures here must not block startup.
 */
async function normalizeLegacyTxHashes(): Promise<void> {
  try {
    const rows = await TopUp.find({ tx_hash: { $type: "string" } }).select("id tx_hash").lean();
    for (const row of rows) {
      const raw = row.tx_hash as string;
      const normalized = raw.trim().toLowerCase().replace(/^0x/, "");
      if (!normalized || normalized === raw) continue;
      try {
        await TopUp.updateOne({ id: row.id }, { $set: { tx_hash: normalized } });
      } catch (e) {
        if ((e as { code?: number }).code === 11000) {
          await TopUp.updateOne(
            { id: row.id },
            { $set: { verification_status: "already-used", verification_note: "Legacy duplicate tx hash found during normalization." } },
          ).catch(() => {});
        }
      }
    }
  } catch { /* never block startup on the backfill */ }
}

/** Module-level cached connect promise: connectDb() is safe to call on every
 *  request (e.g. from a serverless handler) — the first call connects, later
 *  calls just await the same promise, and no reconnect happens per request. */
let connectPromise: Promise<void> | null = null;

/** Connect to MongoDB (once). Call before serving requests. */
export async function connectDb(uri: string = config.mongodbUri): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  if (!connectPromise) {
    connectPromise = (async () => {
      // Serverless-safe timeouts: Mongoose's 30s default server selection
      // would outlive a Vercel function invocation (Hobby cap) and surface
      // as a platform 504 instead of our JSON "Database unavailable".
      // maxPoolSize stays small: many warm instances x big pools can exhaust
      // Atlas connection limits.
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5 });
      await normalizeLegacyTxHashes();
      // Build the unique indexes (email, referral_code, api_key, api_token, ...).
      await Promise.all([User.syncIndexes(), Transaction.syncIndexes(), Activation.syncIndexes(), TopUp.syncIndexes(), TxClaim.syncIndexes(), Referral.syncIndexes(), Notification.syncIndexes(), ReferralEarning.syncIndexes(), PasswordReset.syncIndexes()]);
    })().catch((e) => {
      connectPromise = null; // let a later call retry
      throw e;
    });
  }
  await connectPromise;
}

/** Backwards-compatible name for the old initDb() — now just connects. */
export async function initDb(): Promise<void> {
  await connectDb();
}

export async function disconnectDb(): Promise<void> {
  connectPromise = null;
  await mongoose.disconnect();
}

export async function getUserById(id: string): Promise<UserRow | undefined> {
  return cleanRow<UserRow>(await User.findOne({ id }).lean());
}

export async function getUserByEmail(email: string): Promise<UserRow | undefined> {
  return cleanRow<UserRow>(await User.findOne({ email: email.toLowerCase() }).lean());
}

export async function getUserByApiKey(key: string): Promise<UserRow | undefined> {
  if (!key) return undefined;
  const user = cleanRow<UserRow>(await User.findOne({ api_key: key }).lean());
  if (!user || user.deleted_at) return undefined;
  return user;
}

export async function getUserByReferralCode(code: string): Promise<UserRow | undefined> {
  return cleanRow<UserRow>(await User.findOne({ referral_code: code.toUpperCase() }).lean());
}

export async function addTransaction(userId: string, type: TxRow["type"], amount: number, description: string): Promise<string> {
  const id = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await Transaction.create({ id, user_id: userId, type, amount, description, created_at: Date.now() });
  return id;
}

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    balance: u.balance,
    referralCode: u.referral_code,
    notifications: u.notifications || { email: true, sms: true, lowBalance: false },
    twoFactorEnabled: Boolean(u.two_factor_enabled),
    createdAt: u.created_at,
  };
}

export function publicActivation(a: ActivationRow) {
  return {
    id: a.id,
    service: a.service,
    country: a.country,
    countryCode: a.country_code,
    server: a.server,
    serverName: a.server_name,
    number: a.number,
    price: a.price,
    status: a.status,
    code: a.code,
    createdAt: a.created_at,
    expiresAt: a.expires_at,
    apiLink: a.api_link,
    refundable: a.refundable === 1,
    refunded: Boolean(a.refunded),
  };
}

// Re-export the document type for call sites that need it.
export type { HydratedDocument };
