/**
 * Wallet top-ups — automatic detection where supported, manual otherwise.
 * USDT TRC20 / USDT+USDC BEP20 (address configured, TOPUP_AUTO_DETECT on):
 * the user is shown a UNIQUE exact amount (e.g. 10.0037 USDT), sends it to
 * the operator's own wallet, and the blockchain watcher
 * (services/topupWatcher.ts) credits the requested USD amount automatically
 * once the transfer confirms. Wrong amount / expired / other methods stay
 * on manual operator verification — approval is then the credit step.
 *
 * All 8 methods are always listed (nextpva parity) with honest
 * availability: crypto is available only when its address env var is set;
 * CARD is listed but unavailable (no gateway — coming soon) and card
 * top-ups are rejected honestly.
 */
import { config } from "../config";

export type TopupMethod =
  | "USDT_TRC20" | "USDT_BEP20" | "USDC_BEP20" | "BTC"
  | "ETH" | "LTC" | "SOL" | "CARD";

export interface TopupMethodInfo {
  id: TopupMethod;
  label: string;
  asset: string;
  network: string;
  note: string;
  minAmount: number;
  eta: string;
  address: string | null;
  configured: boolean;
  available: boolean;
  unavailableReason: string | null;
  /** True when payments to this method are auto-detected on-chain and
   *  credited without operator approval (unique exact amount flow). */
  autoDetect: boolean;
}

interface MethodMeta {
  label: string; asset: string; network: string; note: string;
  minAmount: number; eta: string; address: () => string;
}

const VERIFY_ETA = "Credited after operator verification";

const METHOD_META: Record<TopupMethod, MethodMeta> = {
  USDT_TRC20: { label: "USDT (TRC20)", asset: "USDT", network: "Tron (TRC20)", note: "Tron network — fastest. Send only USDT on TRC20 to this address.", minAmount: 1, eta: VERIFY_ETA, address: () => config.walletUsdtTrc20Address.trim() },
  USDT_BEP20: { label: "USDT (BEP20)", asset: "USDT", network: "BNB Smart Chain (BEP20)", note: "BNB Smart Chain. Send only USDT on BEP20 to this address.", minAmount: 1, eta: VERIFY_ETA, address: () => config.walletUsdtBep20Address.trim() },
  USDC_BEP20: { label: "USDC (BEP20)", asset: "USDC", network: "BNB Smart Chain (BEP20)", note: "BNB Smart Chain. Send only USDC on BEP20 to this address.", minAmount: 1, eta: VERIFY_ETA, address: () => config.walletUsdcBep20Address.trim() },
  BTC: { label: "BTC", asset: "BTC", network: "Bitcoin", note: "Bitcoin network. Send only BTC to this address.", minAmount: 5, eta: "Credited after operator verification (Bitcoin confirmations can take a while)", address: () => config.walletBtcAddress.trim() },
  ETH: { label: "ETH", asset: "ETH", network: "Ethereum (ERC20)", note: "Ethereum network. Send only ETH to this address.", minAmount: 5, eta: VERIFY_ETA, address: () => config.walletEthAddress.trim() },
  LTC: { label: "LTC", asset: "LTC", network: "Litecoin", note: "Litecoin network. Send only LTC to this address.", minAmount: 2, eta: VERIFY_ETA, address: () => config.walletLtcAddress.trim() },
  SOL: { label: "SOL", asset: "SOL", network: "Solana", note: "Solana network. Send only SOL to this address.", minAmount: 2, eta: VERIFY_ETA, address: () => config.walletSolAddress.trim() },
  CARD: { label: "Card", asset: "USD", network: "Card", note: "Card payments are not set up yet — coming soon.", minAmount: 5, eta: "Coming soon", address: () => "" },
};

export const TOPUP_METHODS = Object.keys(METHOD_META) as TopupMethod[];
export const CARD_UNAVAILABLE_REASON = "Card payments are not set up yet — coming soon.";

/** Methods the blockchain watcher can auto-detect (phase 1). */
export const AUTO_DETECT_METHODS: TopupMethod[] = ["USDT_TRC20", "USDT_BEP20", "USDC_BEP20"];

/** Address shape check — auto-detection only runs for plausible real
 *  addresses, so a malformed/fake env address never triggers chain calls. */
export function isPlausibleAddress(m: TopupMethod, address: string): boolean {
  if (m === "USDT_TRC20") return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
  if (m === "USDT_BEP20" || m === "USDC_BEP20") return /^0x[0-9a-fA-F]{40}$/.test(address);
  return address.length > 0;
}

/** Auto-credit active for this method right now? */
export function autoDetectEnabled(m: TopupMethod, address: string | null): boolean {
  return (
    config.topupAutoDetect &&
    AUTO_DETECT_METHODS.includes(m) &&
    !!address &&
    isPlausibleAddress(m, address)
  );
}

/** Deposit address for a method, from env. Empty = not configured. */
export function methodAddress(m: TopupMethod): string {
  return METHOD_META[m].address();
}

export function methodLabel(m: string): string {
  return isTopupMethod(m) ? METHOD_META[m].label : m;
}

export function getMethod(m: TopupMethod): TopupMethodInfo {
  const meta = METHOD_META[m];
  const address = meta.address() || null;
  const configured = m !== "CARD" && address !== null;
  const autoDetect = configured && autoDetectEnabled(m, address);
  return {
    id: m, label: meta.label, asset: meta.asset, network: meta.network,
    note: meta.note,
    minAmount: meta.minAmount,
    eta: autoDetect
      ? "Automatic — credited ~1 min after the payment confirms"
      : meta.eta,
    address: configured ? address : null,
    configured, available: configured,
    unavailableReason: configured
      ? null
      : m === "CARD"
        ? CARD_UNAVAILABLE_REASON
        : `${meta.label} top-ups are not set up yet — the operator has not added a receiving address for it.`,
    autoDetect,
  };
}

/** All 8 methods with honest availability (GET /api/wallet/methods). */
export function getAllMethods(): TopupMethodInfo[] {
  return TOPUP_METHODS.map(getMethod);
}

/** Only methods with a real receiving address configured. */
export function getConfiguredMethods(): TopupMethodInfo[] {
  return getAllMethods().filter((m) => m.available);
}

/** Method info only when usable for a top-up (configured crypto), else null. */
export function getMethodInfo(m: TopupMethod): (TopupMethodInfo & { address: string }) | null {
  const info = getMethod(m);
  if (!info.available || !info.address) return null;
  return { ...info, address: info.address };
}

export const isTopupMethod = (m: unknown): m is TopupMethod =>
  typeof m === "string" && (TOPUP_METHODS as string[]).includes(m);

/** Normalise display labels ("USDT (BEP20)", "USDC", "Card", ...) to the API enum. */
export function normaliseMethod(m: string): TopupMethod | null {
  const v = m.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (isTopupMethod(v)) return v;
  if (v.includes("USDC")) return "USDC_BEP20";
  if (v.includes("USDT")) return v.includes("BEP20") || v.includes("BSC") ? "USDT_BEP20" : "USDT_TRC20";
  if (v.includes("BTC") || v.includes("BITCOIN")) return "BTC";
  if (v.includes("ETH")) return "ETH";
  if (v.includes("LTC") || v.includes("LITECOIN")) return "LTC";
  if (v.includes("SOL")) return "SOL";
  if (v.includes("CARD")) return "CARD";
  return null;
}
