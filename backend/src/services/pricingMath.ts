import { round2 } from "../utils";

/**
 * Pure customer-pricing math (no config/env access, so scripts can reuse
 * it). services/pricing.ts supplies the configured markup/rate defaults.
 */

export const MIN_CUSTOMER_PRICE_USD = 0.1;

/** Convert a provider cost to USD. USDT is treated as 1:1 with USD. */
export function providerPriceToUsd(
  providerPrice: number,
  currency: "USDT" | "CNY" | "USD",
  apiccCnyUsdRate: number,
): number {
  return currency === "CNY" ? providerPrice * apiccCnyUsdRate : providerPrice;
}

/** Customer price from a USD provider cost: markup added, cents, $0.10 floor. */
export function customerPriceFromUsd(providerPriceUsd: number, markupPercent: number): number {
  return Math.max(MIN_CUSTOMER_PRICE_USD, round2(providerPriceUsd * (1 + markupPercent / 100)));
}

/** Customer price directly from a provider price + currency. */
export function customerPriceForProviderPrice(
  entry: { providerPrice: number; currency: "USDT" | "CNY" | "USD" },
  markupPercent: number,
  apiccCnyUsdRate: number,
): number {
  return customerPriceFromUsd(
    providerPriceToUsd(entry.providerPrice, entry.currency, apiccCnyUsdRate),
    markupPercent,
  );
}
