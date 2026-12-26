import { Activation, publicActivation, type ActivationRow } from "../db";
import { randomCode } from "../utils";
import { providerForServer, resolveProvider } from "../providers/registry";
import { ProviderError, type NumberProvider } from "../providers/types";
import { notifyCodeReceived } from "./notifications";

/**
 * Activation lifecycle, refreshed lazily whenever an activation is read
 * (no background job is needed).
 *
 * Simulated activations (provider "simulated"):
 * - a "listening" activation older than 7s gets its (simulated) code delivered
 * - a "listening" activation past its 20-minute expiry becomes "expired"
 *
 * Real-provider activations (provider "icksms"/"apicc"):
 * - the 7s simulated timer does NOT apply — the code arrives when the
 *   provider says it arrived. On every read we poll the provider's getSms();
 *   a returned code marks the activation "received", a provider-side
 *   expired/cancelled status marks it so here too.
 * - expires_at is the provider's own rental end time when it gave one
 *   (days, for long-term rentals), so polling continues for the whole
 *   validity the customer paid for; the 20-minute window is only the
 *   fallback when the provider returned no (future) end time.
 * - the provider that rented the number is resolved from the STORED
 *   provider id, so legacy-server activations (real-sim/api/area-code)
 *   and later provider-mapping changes keep polling the right provider.
 *   A real activation whose provider is no longer resolvable is left
 *   listening — a code is never invented for a real number.
 * - provider errors are swallowed here (the activation stays "listening" and
 *   the next read retries) — a flaky provider must never break reading
 *   the user's numbers list. Only a provider 404 ("unknown activation")
 *   marks the activation expired.
 */

export const FALLBACK_EXPIRY_MS = 20 * 60 * 1000;

/** Customer-facing expiry: provider end time when future, else +20 minutes. */
export function activationExpiryMs(providerExpiresAt: number | null, now: number): number {
  return providerExpiresAt && providerExpiresAt > now ? providerExpiresAt : now + FALLBACK_EXPIRY_MS;
}

/** Provider that rented this activation (stored id first, then server mapping). */
export function providerForActivation(row: ActivationRow): NumberProvider {
  if (row.provider) return resolveProvider(row.provider);
  return providerForServer(row.server);
}

export async function markReceived(row: ActivationRow, code: string): Promise<ActivationRow> {
  const updated = await Activation.findOneAndUpdate(
    { id: row.id, status: "listening" },
    { $set: { status: "received", code } },
    { returnDocument: "after" },
  ).lean();
  const fresh = updated ? { ...row, status: "received" as const, code } : row;
  if (updated) await notifyCodeReceived(fresh);
  return fresh;
}

async function markStatus(row: ActivationRow, status: "expired" | "cancelled"): Promise<ActivationRow> {
  await Activation.updateOne({ id: row.id }, { $set: { status } });
  return { ...row, status };
}

async function refreshSimulated(row: ActivationRow): Promise<ActivationRow> {
  const now = Date.now();
  if (now > row.expires_at) return markStatus(row, "expired");
  if (now - row.created_at > 7000) return markReceived(row, randomCode());
  return row;
}

async function refreshReal(row: ActivationRow): Promise<ActivationRow> {
  const now = Date.now();
  if (now > row.expires_at) return markStatus(row, "expired");
  if (!row.provider_activation_id) return row;
  const provider = providerForActivation(row);
  if (!provider.isReal) return row; // never invent a code for a real number
  try {
    const sms = await provider.getSms(row.provider_activation_id);
    if (sms.status === "received" && sms.code) return markReceived(row, sms.code);
    if (sms.status === "expired" || sms.status === "cancelled") return markStatus(row, sms.status);
    return row; // still waiting — the next read polls again
  } catch (e) {
    if (e instanceof ProviderError && e.kind === "not_found") return markStatus(row, "expired");
    console.warn(`[backend] provider poll failed for activation ${row.id} (${provider.id}): ${e instanceof Error ? e.message : e}`);
    return row;
  }
}

export async function refreshActivation(row: ActivationRow): Promise<ActivationRow> {
  if (row.status !== "listening") return row;
  if (row.provider && row.provider !== "simulated") return refreshReal(row);
  return refreshSimulated(row);
}

export async function refreshAndPublic(row: ActivationRow) {
  return publicActivation(await refreshActivation(row));
}

/**
 * Force one provider poll for a real activation (used by POST /:id/simulate-sms:
 * for real numbers this does NOT invent a code — it asks the provider now and
 * applies whatever it reports).
 */
export async function pollProviderSms(row: ActivationRow): Promise<ActivationRow> {
  if (row.status !== "listening") return row;
  if (!row.provider || row.provider === "simulated" || !row.provider_activation_id) return row;
  return refreshReal(row);
}
