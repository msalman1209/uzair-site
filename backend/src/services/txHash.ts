/**
 * Transaction-hash reuse protection — the single gate every credit path
 * (auto-detection watcher, manual "I have paid" submit, admin approval)
 * must pass before a tx can credit a top-up.
 *
 * Rule: one tx hash = one credit, forever, across ALL accounts,
 * invoices and methods. Enforced three ways, so no single bug reopens it:
 *  1. TxClaim registry: unique index on the NORMALIZED hash; claiming is
 *     an atomic insert — in a race exactly one top-up wins.
 *  2. TopUp.tx_hash: always stored normalized, unique partial index.
 *  3. Owner scan for legacy rows that predate the registry (a credited
 *     top-up whose tx_ref/tx_hash matches, in any case/0x variant).
 *
 * Normalization: trim whitespace, lower-case, strip a leading 0x. So
 * " 0xAB…CD ", "ab…cd" and "AB…CD" are the same transaction everywhere.
 * Claims are never released (not on rejection/expiry): a claimed tx can
 * only ever credit the top-up that claimed it.
 */
import { TopUp, TxClaim } from "../db";

export const TX_ALREADY_USED_MESSAGE =
  "This transaction has already been used. Each transaction can be credited only once — " +
  "if you made a new payment, please submit that payment's transaction hash instead.";

export function normalizeTxHash(raw: string): string {
  return raw.trim().toLowerCase().replace(/^0x/, "");
}

/** True for a real chain tx hash (BEP20 and TRC20 hashes are 64 hex chars). */
export function isTxHashShape(raw: string): boolean {
  return /^[0-9a-f]{64}$/.test(normalizeTxHash(raw));
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Which top-up (if any) already owns this normalized hash — via the claim
 * registry, a stored tx_hash, or a legacy credited tx_ref. Returns the
 * owning top-up id, or null. Never exposes owner details to callers that
 * surface errors to users.
 */
export async function findTxOwner(normalized: string, excludeTopupId?: string): Promise<string | null> {
  if (!normalized) return null;
  const claim = await TxClaim.findOne({ normalized_hash: normalized }).lean();
  if (claim && claim.topup_id !== excludeTopupId) return claim.topup_id;
  // Claim owned by the excluded top-up: still check for a legacy
  // duplicate recorded on another top-up before declaring it free.
  const byHash = await TopUp.findOne({
    tx_hash: normalized,
    ...(excludeTopupId ? { id: { $ne: excludeTopupId } } : {}),
  })
    .select("id")
    .lean();
  if (byHash) return byHash.id;
  // Legacy: credited before tx_hash/claims existed, hash only in tx_ref
  // (any case, optional 0x, optional padding).
  const legacy = await TopUp.findOne({
    status: "confirmed",
    tx_ref: { $regex: `^\\s*(0[xX])?${escapeRegExp(normalized)}\\s*$`, $options: "i" },
    ...(excludeTopupId ? { id: { $ne: excludeTopupId } } : {}),
  })
    .select("id")
    .lean();
  return legacy ? legacy.id : null;
}

export type ClaimResult =
  | { ok: true; alreadyMine: boolean }
  | { ok: false; ownerTopupId: string | null };

/**
 * Atomically claim a normalized hash for a top-up. Idempotent for the
 * owning top-up (resubmitting the same tx on the SAME invoice is safe);
 * any other top-up — same account or different — is refused. The unique
 * index settles simultaneous claims: exactly one insert wins.
 */
export async function claimTxHash(
  normalized: string,
  topup: { id: string; user_id: string },
  source: "auto" | "manual" | "admin",
): Promise<ClaimResult> {
  const owner = await findTxOwner(normalized, topup.id);
  if (owner) return { ok: false, ownerTopupId: owner };
  try {
    await TxClaim.create({
      id: `claim-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      normalized_hash: normalized,
      topup_id: topup.id,
      user_id: topup.user_id,
      source,
      created_at: Date.now(),
    });
    return { ok: true, alreadyMine: false };
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    // Lost the insert race (or we already owned it). Re-read the owner.
    const existing = await TxClaim.findOne({ normalized_hash: normalized }).lean();
    if (existing && existing.topup_id === topup.id) return { ok: true, alreadyMine: true };
    return { ok: false, ownerTopupId: existing ? existing.topup_id : null };
  }
}
