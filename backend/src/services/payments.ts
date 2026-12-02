/**
 * Crypto payments — DEMO ONLY.
 *
 * Top-ups are simulated: the backend shows a demo deposit address and the
 * "I have paid" confirm step credits the wallet without any on-chain check.
 * Do NOT send real crypto to these addresses.
 *
 * To connect a real gateway later (e.g. NOWPayments, CoinPayments, or a
 * direct wallet watcher):
 *   1. Generate a fresh deposit address per top-up from the gateway API.
 *   2. Verify the incoming transaction on-chain (or via the gateway webhook)
 *      in verifyTopupPayment() before crediting — never trust the client's
 *      "I have paid" click alone.
 *   3. Only then mark the top-up confirmed and credit the balance.
 */

export type TopupMethod = "USDT_TRC20" | "BTC" | "ETH";

export const TOPUP_METHODS: Record<TopupMethod, { label: string; address: string; note: string }> = {
  USDT_TRC20: { label: "USDT (TRC20)", address: "TQa1xDemoAddress9f8K2mP7vL4wX6yZ3bN8cR1tU", note: "Tron network — fastest" },
  BTC: { label: "BTC", address: "bc1qdemoaddress7x9k2m4p6w8y3z5v1n0qrstuvwx", note: "Bitcoin network" },
  ETH: { label: "ETH", address: "0xDemoAddress9f8K2mP7vL4wX6yZ3bN8cR1tU5sW2q", note: "Ethereum network" },
};

export const isTopupMethod = (m: unknown): m is TopupMethod =>
  m === "USDT_TRC20" || m === "BTC" || m === "ETH";

/** Normalise the frontend's display labels ("USDT (TRC20)", "BTC", "ETH") to the API enum. */
export function normaliseMethod(m: string): TopupMethod | null {
  if (m === "USDT_TRC20" || m.toUpperCase().includes("USDT")) return "USDT_TRC20";
  if (m === "BTC") return "BTC";
  if (m === "ETH") return "ETH";
  return null;
}

// TODO(real payments): verify an on-chain transaction / gateway webhook here.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function verifyTopupPayment(_topupId: string): Promise<boolean> {
  // Demo: always "verified" — the confirm endpoint is the simulation.
  return true;
}
