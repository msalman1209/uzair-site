/**
 * Crypto top-ups — MANUAL VERIFICATION (no demo, no auto-credit).
 *
 * Flow (what Muhammad asked for, 2026-12-07):
 *   1. The user sends crypto to ONE of the operator's own receiving
 *      addresses below (set in backend/.env / Vercel env vars — never
 *      hardcoded, never a demo address).
 *   2. The user clicks "I have paid" and optionally pastes the transaction
 *      hash/reference. The top-up stays "pending" — nothing is credited.
 *   3. The operator (Muhammad) checks the payment himself and approves it
 *      (POST /api/wallet/topup/:id/approve with the X-Admin-Key header).
 *      Only then is the balance credited. He can also reject it.
 *   4. Purchases then deduct from that balance, as before.
 *
 * There is no on-chain check and no gateway: the operator's own check IS
 * the verification, mirroring how the provider sites handle it. Never trust
 * the client's "I have paid" click alone — that is why the old confirm
 * endpoint (which credited instantly) was removed.
 */
import { config } from "../config";

export type TopupMethod = "USDT_TRC20" | "BTC" | "ETH";

export interface TopupMethodInfo {
  id: TopupMethod;
  label: string;
  address: string;
  note: string;
}

const METHOD_META: Record<TopupMethod, { label: string; note: string }> = {
  USDT_TRC20: { label: "USDT (TRC20)", note: "Tron network — fastest" },
  BTC: { label: "BTC", note: "Bitcoin network" },
  ETH: { label: "ETH", note: "Ethereum network" },
};

/** Deposit address for a method, from env. Empty = not configured. */
export function methodAddress(m: TopupMethod): string {
  if (m === "USDT_TRC20") return config.walletUsdtTrc20Address.trim();
  if (m === "BTC") return config.walletBtcAddress.trim();
  return config.walletEthAddress.trim();
}

/** Only methods with a real receiving address configured are offered. */
export function getConfiguredMethods(): TopupMethodInfo[] {
  return (Object.keys(METHOD_META) as TopupMethod[])
    .filter((m) => methodAddress(m) !== "")
    .map((m) => ({ id: m, label: METHOD_META[m].label, address: methodAddress(m), note: METHOD_META[m].note }));
}

export function getMethodInfo(m: TopupMethod): TopupMethodInfo | null {
  const address = methodAddress(m);
  if (!address) return null;
  return { id: m, label: METHOD_META[m].label, address, note: METHOD_META[m].note };
}

export const isTopupMethod = (m: unknown): m is TopupMethod =>
  m === "USDT_TRC20" || m === "BTC" || m === "ETH";

/** Normalise the frontend's display labels ("USDT (TRC20)", "BTC", "ETH") to the API enum. */
export function normaliseMethod(m: string): TopupMethod | null {
  if (m === "USDT_TRC20" || m.toUpperCase().includes("USDT")) return "USDT_TRC20";
  if (m === "BTC") return "BTC";
  if (m === "ETH") return "ETH";
  return null;
}
