import { Activation, publicActivation, type ActivationRow } from "../db";
import { randomCode } from "../utils";
import { providerForServer } from "../providers/registry";
import { ProviderError } from "../providers/types";

/**
 * Activation lifecycle, refreshed lazily whenever an activation is read
 * (no background job is needed).
 *
 * Simulated activations (provider "simulated"):
 * - a "listening" activation older than 7s gets its (simulated) code delivered
 * - a "listening" activation past its 20-minute expiry becomes "expired"
 *
 * Real-provider activations (provider "icksms", ...):
 * - the 7s simulated timer does NOT apply — the code arrives when the
 *   provider says it arrived. On every read we poll the provider's getSms();
 *   a returned code marks the activation "received", a provider-side
 *   expired/cancelled status marks it so here too.
 * - the 20-minute expiry still bounds how long we wait for a code (the
 *   provider's own rental expiry, when given, is stored separately as
 *   provider_expires_at and may be days — the rental can outlive our code
 *   window; re-use of a rented number is a future step).
 * - provider errors are swallowed here (the activation stays "listening" and
 *   the next read retries) — a flaky provider must never break reading
 *   the user's numbers list. Only a provider 404 ("unknown activation")
 *   marks the activation expired.
 */

async function markReceived(row: ActivationRow, code: string): Promise<ActivationRow> {
  await Activation.updateOne({ id: row.id }, { $set: { status: "received", code } });
  return { ...row, status: "received", code };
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
  const provider = providerForServer(row.server);
  if (!provider.isReal) return refreshSimulated(row);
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
