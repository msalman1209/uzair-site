/**
 * Wallet top-ups — automatic detection where supported, manual otherwise.
 * USDT TRC20 / USDT+USDC BEP20 (address configured, TOPUP_AUTO_DETECT on):
 * the user is shown a UNIQUE exact amount (e.g. 10.0037 USDT), sends it to
 * the operator's own wallet, and the blockchain watcher
 * (services/topupWatcher.ts) credits the requested USD amount automatically
 * once the transfer confirms. Wrong amount / expired / other methods stay
 * on manual operator verification — approval is then the credit step.
 *
 * ONLY USDT is offered (Muhammad, 2026-12-28: "sirf USDT laga do, baqi
 * remove kar do" — the receiving addresses came from his client, all
 * BEP20). USDT BEP20 is the primary method; USDT TRC20 appears only
 * when its address is configured. USDC/BTC/ETH/LTC/SOL/Card are NOT
 * listed and cannot be selected, even if their env addresses exist.
 * The generic per-network format validation below stays for safety.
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

/** Methods actually offered to users: USDT only (BEP20 primary). */
export const OFFERED_METHODS: TopupMethod[] = ["USDT_BEP20", "USDT_TRC20"];
export const isOfferedMethod = (m: TopupMethod): boolean => OFFERED_METHODS.includes(m);
export const CARD_UNAVAILABLE_REASON = "Card payments are not set up yet — coming soon.";

/** Methods the blockchain watcher can auto-detect (phase 1). */
export const AUTO_DETECT_METHODS: TopupMethod[] = ["USDT_TRC20", "USDT_BEP20"];

/**
 * Address FORMAT validation per network (shape only — not a checksum or
 * ownership proof). A configured address that fails its network's format
 * is treated as misconfigured: the method is NOT offered to users (same
 * as unconfigured) and is flagged in the admin view. This guards the
 * classic funds-loss mistake of pasting one chain's address into another
 * chain's env var — e.g. an EVM 0x… address (correct for USDT/USDC
 * BEP20 and ETH, which may share one address) set as the LTC or SOL
 * address, where customer funds sent there would be unrecoverable.
 */
const BASE58 = "[1-9A-HJ-NP-Za-km-z]";
const BECH32 = "[qpzry9x8gf2tvdw0s3jn54khce6mua7l]";
const ADDRESS_FORMATS: Partial<Record<TopupMethod, { re: RegExp; expected: string }>> = {
  USDT_TRC20: { re: new RegExp(`^T${BASE58}{33}$`), expected: "a Tron address starting with T (34 characters)" },
  USDT_BEP20: { re: /^0x[0-9a-fA-F]{40}$/, expected: "an EVM address (0x + 40 hex characters)" },
  USDC_BEP20: { re: /^0x[0-9a-fA-F]{40}$/, expected: "an EVM address (0x + 40 hex characters)" },
  ETH: { re: /^0x[0-9a-fA-F]{40}$/, expected: "an EVM address (0x + 40 hex characters)" },
  BTC: {
    re: new RegExp(`^(bc1${BECH32}{11,71}|[13]${BASE58}{25,39})$`),
    expected: "a Bitcoin address (bc1…, 1… or 3…)",
  },
  LTC: {
    re: new RegExp(`^(ltc1${BECH32}{11,71}|[LM]${BASE58}{26,39})$`),
    expected: "a Litecoin address (ltc1…, L… or M…)",
  },
  SOL: { re: new RegExp(`^${BASE58}{32,44}$`), expected: "a Solana address (32-44 base58 characters, no 0x prefix)" },
};

export interface AddressValidation {
  valid: boolean;
  /** Human reason when invalid; null when valid or no address set. */
  reason: string | null;
}

export function validateAddress(m: TopupMethod, address: string): AddressValidation {
  const fmt = ADDRESS_FORMATS[m];
  if (!fmt || !address) return { valid: false, reason: null };
  if (fmt.re.test(address)) return { valid: true, reason: null };
  const looksEvm = /^0x[0-9a-fA-F]{40}$/.test(address);
  return {
    valid: false,
    reason:
      `${METHOD_META[m].label} address must be ${fmt.expected}` +
      (looksEvm && m !== "ETH"
        ? " — the configured value is an EVM (0x…) address, which belongs to BEP20/ETH; funds sent to it on this network would be lost."
        : "."),
  };
}

/** Back-compat shape check used by auto-detect gating. */
export function isPlausibleAddress(m: TopupMethod, address: string): boolean {
  return validateAddress(m, address).valid;
}

/** Mask an address for logs/admin display: 0x33cc…a66b style. */
export function maskAddress(address: string): string {
  if (address.length <= 12) return address ? `${address.slice(0, 2)}…` : "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Startup warnings for misconfigured wallet addresses (masked only). */
export function walletAddressWarnings(): string[] {
  const out: string[] = [];
  for (const m of OFFERED_METHODS) {
    const address = METHOD_META[m].address();
    if (!address) continue;
    const v = validateAddress(m, address);
    if (!v.valid) {
      out.push(
        `[backend] WARNING: ${m} wallet address ${maskAddress(address)} is misconfigured — ${v.reason} ` +
          `This method is hidden from users until the address is fixed in backend/.env.`,
      );
    }
  }
  return out;
}

export function logWalletAddressWarnings(): void {
  for (const w of walletAddressWarnings()) console.warn(w);
}

export interface WalletMethodAdminStatus {
  id: TopupMethod;
  label: string;
  network: string;
  configured: boolean;
  autoDetect: boolean;
  /** Masked only — the full address never leaves via this endpoint. */
  addressMasked: string | null;
  formatValid: boolean;
  misconfigured: boolean;
  reason: string | null;
}

/** Operator view of wallet methods (admin Providers endpoint/page). */
export function getWalletMethodsAdminStatus(): WalletMethodAdminStatus[] {
  return OFFERED_METHODS.map((m) => {
    const meta = METHOD_META[m];
    const address = meta.address();
    const configured = address.length > 0;
    const v = validateAddress(m, address);
    return {
      id: m,
      label: meta.label,
      network: meta.network,
      configured,
      autoDetect: configured && v.valid && autoDetectEnabled(m, address),
      addressMasked: configured ? maskAddress(address) : null,
      formatValid: configured && v.valid,
      misconfigured: configured && !v.valid,
      reason: configured && !v.valid ? v.reason : null,
    };
  });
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
  const rawAddress = meta.address() || null;
  // A misconfigured (wrong-format) address is never shown to users and
  // the method is not offered — same as unconfigured. The operator sees
  // the reason in the admin Providers view / startup warning.
  const formatValid = rawAddress !== null && validateAddress(m, rawAddress).valid;
  const address = isOfferedMethod(m) && formatValid ? rawAddress : null;
  const configured = address !== null;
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
      : !isOfferedMethod(m)
        ? "Only USDT top-ups are accepted."
        : `${meta.label} top-ups are not set up yet — the operator has not added a receiving address for it.`,
    autoDetect,
  };
}

/**
 * Offered methods for GET /api/wallet/methods: USDT only. TRC20 appears
 * only when configured (valid address); BEP20 is always listed so the
 * UI can honestly show it as not set up yet when its address is empty.
 */
export function getAllMethods(): TopupMethodInfo[] {
  const methods = OFFERED_METHODS.map(getMethod).filter(
    (m) => m.available || m.id === "USDT_BEP20",
  );
  // If BEP20 is unconfigured but TRC20 works, don't show a dead BEP20.
  return methods.some((m) => m.available) ? methods.filter((m) => m.available) : methods;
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
