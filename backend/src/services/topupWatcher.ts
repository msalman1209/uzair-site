/**
 * Automatic top-up detection — unique exact amount + blockchain polling.
 *
 * Flow: a top-up on an auto-detect method (USDT TRC20, USDT/USDC BEP20)
 * gets a UNIQUE exact amount (requested USD + small suffix, e.g. $10 ->
 * 10.0037 USDT) valid for TOPUP_EXPIRY_MINUTES. The user sends exactly
 * that to the operator's own wallet. This watcher polls the chain, and a
 * matching confirmed transfer credits the requested USD amount atomically
 * (same transition as admin approval — whoever wins the atomic status
 * change credits, never both). Wrong amount, late payment, or other
 * methods stay in the manual admin queue; nothing is auto-credited on a
 * guess and one tx hash can credit at most one top-up ever (unique index).
 *
 * Chain access, no keys required:
 *  - TRC20: TronGrid public API (optional TRONGRID_API_KEY for limits).
 *    only_confirmed=true decides credit; unconfirmed sightings mark the
 *    invoice "detected".
 *  - BEP20: public BSC JSON-RPC eth_getLogs on the USDT/USDC contracts
 *    (BSC_RPC_URL overridable). Credit after BEP20_CONFIRMATIONS blocks.
 *    Public RPC log-range limits cap the lookback (~10k blocks); the
 *    invoice window (default 2h ≈ 2.4k blocks) fits comfortably.
 *
 * Serverless: the interval watcher only runs in the standalone backend.
 * Wallet/status requests also trigger a throttled opportunistic check,
 * and POST /api/wallet/check-payments (admin key) lets a cron ping drive
 * it. An always-on backend or a 1-minute cron is the reliable setup.
 */
import { TopUp, User, addTransaction, type TopupRow } from "../db";
import { config } from "../config";
import { round2 } from "../utils";
import { autoDetectEnabled, methodLabel, type TopupMethod } from "./payments";
import { createNotification } from "./notifications";
import { claimTxHash, findTxOwner, normalizeTxHash } from "./txHash";

export interface ChainTransfer {
  txHash: string;
  to: string;
  /** Amount in 1/10000 token units, or null when the on-chain amount has
   *  more than 4 decimal places (can never match an invoice exactly). */
  units4: bigint | null;
  timestampMs: number | null;
  confirmations: number | null;
  confirmed: boolean;
}

export type TransferFetcher = (
  method: TopupMethod,
  address: string,
  sinceMs: number,
) => Promise<ChainTransfer[]>;

/** "10.0037" -> 100037n (1/10000 units). */
export function exactToUnits4(exact: string): bigint {
  const [whole, frac = ""] = exact.split(".");
  return BigInt(whole || "0") * BigInt(10000) + BigInt((frac + "0000").slice(0, 4) || "0");
}

export function units4ToExact(units: bigint): string {
  const whole = units / BigInt(10000);
  const frac = (units % BigInt(10000)).toString().padStart(4, "0");
  return `${whole.toString()}.${frac}`;
}

/**
 * Pick a unique exact amount for a new invoice: amount + suffix where the
 * suffix (0.0001..0.0099) is unused by any active invoice for the same
 * method+address. The partial unique index is the race backstop; callers
 * retry allocation on duplicate-key errors.
 */
export async function allocateExactAmount(
  method: TopupMethod,
  address: string,
  amountUsd: number,
): Promise<string> {
  const active = await TopUp.find({
    method,
    address,
    status: { $in: ["pending", "detected"] },
    exact_amount: { $type: "string" },
  })
    .select("exact_amount")
    .lean();
  const used = new Set(active.map((t) => t.exact_amount));
  const baseUnits = BigInt(Math.round(amountUsd * 100)) * BigInt(100); // cents -> 1/10000
  for (let attempt = 0; attempt < 200; attempt++) {
    const suffix = 1 + Math.floor(Math.random() * 99); // 0.0001 .. 0.0099
    const exact = units4ToExact(baseUnits + BigInt(suffix));
    if (!used.has(exact)) return exact;
  }
  // Extremely crowded: deterministic scan for any free suffix.
  for (let suffix = 1; suffix <= 99; suffix++) {
    const exact = units4ToExact(baseUnits + BigInt(suffix));
    if (!used.has(exact)) return exact;
  }
  throw new Error("No unique top-up amount available right now — please try again in a few minutes.");
}

const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const BEP20_CONTRACTS: Partial<Record<TopupMethod, string>> = {
  USDT_BEP20: "0x55d398326f99059fF775485246999027B3197955",
  USDC_BEP20: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
};
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

async function fetchJson(url: string, init: RequestInit, timeoutMs = 8000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTrc20Transfers(address: string, sinceMs: number): Promise<ChainTransfer[]> {
  const headers: Record<string, string> = {};
  if (config.trongridApiKey) headers["TRON-PRO-API-KEY"] = config.trongridApiKey;
  const base =
    `${config.trongridBaseUrl.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(address)}/transactions/trc20` +
    `?only_to=true&limit=50&contract_address=${USDT_TRC20_CONTRACT}&min_timestamp=${Math.max(0, sinceMs)}`;
  const [all, confirmedOnly] = await Promise.all([
    fetchJson(base, { headers }) as Promise<{ data?: unknown[] }>,
    fetchJson(`${base}&only_confirmed=true`, { headers }) as Promise<{ data?: unknown[] }>,
  ]);
  const confirmedIds = new Set(
    (confirmedOnly.data || []).map((t) => (t as { transaction_id?: string }).transaction_id),
  );
  const out: ChainTransfer[] = [];
  for (const raw of all.data || []) {
    const t = raw as {
      transaction_id?: string; block_timestamp?: number; to?: string; value?: string;
      token_info?: { address?: string; decimals?: number };
    };
    if (!t.transaction_id || !t.to || t.to !== address) continue;
    if (t.token_info?.address && t.token_info.address !== USDT_TRC20_CONTRACT) continue;
    let units4: bigint | null = null;
    try {
      const value = BigInt(t.value || "0"); // 6 decimals
      if (value % BigInt(100) === BigInt(0)) units4 = value / BigInt(100);
    } catch { /* unparsable value never matches */ }
    out.push({
      txHash: t.transaction_id,
      to: t.to,
      units4,
      timestampMs: typeof t.block_timestamp === "number" ? t.block_timestamp : null,
      confirmations: null,
      confirmed: confirmedIds.has(t.transaction_id),
    });
  }
  return out;
}

async function bscRpc<T>(method: string, params: unknown[]): Promise<T> {
  const json = (await fetchJson(config.bscRpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })) as { result?: T; error?: { message?: string } };
  if (json.error) throw new Error(`BSC RPC ${method}: ${json.error.message || "error"}`);
  return json.result as T;
}

async function fetchBep20Transfers(
  method: TopupMethod,
  address: string,
  sinceMs: number,
): Promise<ChainTransfer[]> {
  const contract = BEP20_CONTRACTS[method];
  if (!contract) return [];
  const latestHex = await bscRpc<string>("eth_blockNumber", []);
  const latest = parseInt(latestHex, 16);
  // BSC ~3s/block. Look back far enough to cover the invoice window,
  // capped for public-RPC eth_getLogs range limits.
  const windowBlocks = Math.ceil(Math.max(0, Date.now() - sinceMs) / 3000) + 100;
  const fromBlock = Math.max(0, latest - Math.min(windowBlocks, 10000));
  const paddedTo = "0x" + address.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const logs = await bscRpc<Array<{
    transactionHash: string; blockNumber: string; data: string; topics: string[];
  }>>("eth_getLogs", [{
    address: contract,
    topics: [TRANSFER_TOPIC, null, paddedTo],
    fromBlock: "0x" + fromBlock.toString(16),
    toBlock: "latest",
  }]);
  const now = Date.now();
  return (logs || []).map((log) => {
    const block = parseInt(log.blockNumber, 16);
    const confirmations = Math.max(0, latest - block + 1);
    let units4: bigint | null = null;
    try {
      const value = BigInt(log.data); // 18 decimals
      const scale = BigInt(10) ** BigInt(14);
      if (value % scale === BigInt(0)) units4 = value / scale;
    } catch { /* never matches */ }
    return {
      txHash: log.transactionHash,
      to: address,
      units4,
      // Estimated from block age (~3s/block) — plenty for a 2h window.
      timestampMs: now - Math.max(0, latest - block) * 3000,
      confirmations,
      confirmed: confirmations >= config.bep20Confirmations,
    };
  });
}

export const defaultTransferFetcher: TransferFetcher = async (method, address, sinceMs) => {
  if (method === "USDT_TRC20") return fetchTrc20Transfers(address, sinceMs);
  if (method === "USDT_BEP20" || method === "USDC_BEP20") return fetchBep20Transfers(method, address, sinceMs);
  return [];
};

/**
 * Credit a top-up exactly once. The atomic status transition is the lock:
 * auto-detection and admin approval race on it, only the winner credits.
 * Returns the new balance, or null when already decided / tx already used.
 */
export async function creditTopup(
  topup: Pick<TopupRow, "id" | "user_id" | "amount" | "method"> & { tx_hash?: string | null },
  opts: { txHash?: string | null; auto?: boolean } = {},
): Promise<{ balance: number } | null> {
  // Tx-reuse gate: a tx hash credits at most one top-up, ever. Claim it
  // atomically (normalized) before the status transition; if another
  // top-up already owns it, never credit. A top-up already bound to a
  // different hash cannot be re-pointed at a new one either.
  const normalizedHash = opts.txHash ? normalizeTxHash(opts.txHash) : null;
  if (normalizedHash) {
    if (topup.tx_hash && normalizeTxHash(topup.tx_hash) !== normalizedHash) return null;
    const claim = await claimTxHash(normalizedHash, topup, opts.auto ? "auto" : "admin");
    if (!claim.ok) return null;
  }
  const now = Date.now();
  let confirmed: TopupRow | null;
  try {
    confirmed = (await TopUp.findOneAndUpdate(
      { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
      {
        $set: {
          status: "confirmed",
          confirmed_at: now,
          ...(normalizedHash ? { tx_hash: normalizedHash, tx_ref: normalizedHash } : {}),
        },
      },
      { returnDocument: "after" },
    ).lean()) as TopupRow | null;
  } catch (e) {
    // Duplicate tx_hash: this on-chain payment already credited another
    // invoice. Never credit twice.
    if ((e as { code?: number }).code === 11000) return null;
    throw e;
  }
  if (!confirmed) return null;
  const user = await User.findOneAndUpdate(
    { id: topup.user_id },
    { $inc: { balance: topup.amount } },
    { returnDocument: "after" },
  ).lean();
  const balance = round2(user!.balance);
  await addTransaction(
    topup.user_id,
    "topup",
    topup.amount,
    `Top-up via ${methodLabel(topup.method)} (${opts.auto ? "automatic" : "verified"})`,
  );
  await createNotification({
    userId: topup.user_id,
    type: "topup_approved",
    title: opts.auto ? "Top-up received" : "Top-up approved",
    body: opts.auto
      ? `Your $${topup.amount.toFixed(2)} top-up via ${methodLabel(topup.method)} was detected on-chain and credited automatically.`
      : `Your $${topup.amount.toFixed(2)} top-up via ${methodLabel(topup.method)} was approved and credited.`,
    href: "/dashboard/wallet",
  });
  return { balance };
}

export interface TopupCheckSummary {
  checked: number;
  detected: number;
  credited: number;
  expired: number;
  skipped?: boolean;
}

let inFlight: Promise<TopupCheckSummary> | null = null;
let lastCheckAt = 0;
const OPPORTUNISTIC_THROTTLE_MS = 15_000;

/**
 * One watcher pass: expire stale invoices, fetch transfers for methods
 * with active auto invoices, mark detected, credit confirmed matches.
 * Single-flight; opportunistic (non-force) calls are throttled.
 */
export function checkPendingTopups(
  opts: { force?: boolean; fetcher?: TransferFetcher; now?: number } = {},
): Promise<TopupCheckSummary> {
  if (inFlight) return inFlight;
  const now = opts.now ?? Date.now();
  if (!opts.force && now - lastCheckAt < OPPORTUNISTIC_THROTTLE_MS) {
    return Promise.resolve({ checked: 0, detected: 0, credited: 0, expired: 0, skipped: true });
  }
  lastCheckAt = now;
  inFlight = (async (): Promise<TopupCheckSummary> => {
    const summary: TopupCheckSummary = { checked: 0, detected: 0, credited: 0, expired: 0 };
    try {
      // Expire undetected auto invoices past their window (suffix released
      // for reuse; the row stays in the manual admin queue).
      const exp = await TopUp.updateMany(
        { status: "pending", auto_detect: true, expires_at: { $ne: null, $lt: now } },
        { $set: { status: "expired" } },
      );
      summary.expired = exp.modifiedCount || 0;

      const active = (await TopUp.find({
        status: { $in: ["pending", "detected"] },
        auto_detect: true,
        exact_amount: { $type: "string" },
      }).lean()) as TopupRow[];
      summary.checked = active.length;
      if (!active.length) return summary;

      const fetcher = opts.fetcher || defaultTransferFetcher;
      const groups = new Map<string, TopupRow[]>();
      for (const t of active) {
        const key = `${t.method}|${t.address}`;
        groups.set(key, [...(groups.get(key) || []), t]);
      }

      for (const [key, topups] of groups) {
        const [method, address] = key.split("|") as [TopupMethod, string];
        if (!autoDetectEnabled(method, address)) continue;
        const sinceMs = Math.min(...topups.map((t) => t.created_at)) - 5 * 60_000;
        let transfers: ChainTransfer[];
        try {
          transfers = await fetcher(method, address, sinceMs);
        } catch (e) {
          console.warn(`[topup-watcher] ${method} chain check failed: ${e instanceof Error ? e.message : e}`);
          continue;
        }
        for (const topup of topups) {
          const want = exactToUnits4(topup.exact_amount!);
          const candidates = transfers.filter((tr) => {
            if (tr.units4 === null || tr.units4 !== want) return false;
            if (method === "USDT_TRC20" ? tr.to !== address : tr.to.toLowerCase() !== address.toLowerCase()) return false;
            // Payment must fall inside the invoice window (small clock
            // skew allowance at the start). Late payments go manual.
            if (tr.timestampMs !== null) {
              if (tr.timestampMs < topup.created_at - 60_000) return false;
              if (topup.expires_at !== null && tr.timestampMs > topup.expires_at) return false;
            }
            return true;
          });
          // First candidate not already claimed by another top-up/account
          // (a claimed tx is never reused; a second real payment for the
          // same invoice can still credit it).
          let match: ChainTransfer | undefined;
          let normalizedHash = "";
          for (const candidate of candidates) {
            const n = normalizeTxHash(candidate.txHash);
            if (topup.tx_hash && normalizeTxHash(topup.tx_hash) !== n) continue;
            if (await findTxOwner(n, topup.id)) continue;
            match = candidate;
            normalizedHash = n;
            break;
          }
          if (!match) continue;

          if (match.confirmed) {
            const credited = await creditTopup(topup, { txHash: normalizedHash, auto: true });
            if (credited) summary.credited++;
          } else if (topup.status === "pending") {
            // Claim at detection time too, so a manual submit of the same
            // tx on another account is refused while confirmations pend.
            const claim = await claimTxHash(normalizedHash, topup, "auto");
            if (!claim.ok) continue;
            try {
              const marked = await TopUp.findOneAndUpdate(
                { id: topup.id, status: "pending" },
                { $set: { status: "detected", tx_hash: normalizedHash, detected_at: now, confirmations: match.confirmations } },
                { returnDocument: "after" },
              ).lean();
              if (marked) summary.detected++;
            } catch (e) {
              if ((e as { code?: number }).code !== 11000) throw e;
            }
          } else if (topup.tx_hash && normalizeTxHash(topup.tx_hash) === normalizedHash && match.confirmations !== null) {
            await TopUp.updateOne({ id: topup.id }, { $set: { confirmations: match.confirmations } });
          }
        }
      }
      return summary;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Opportunistic check for wallet/status requests (throttled, bounded). */
export async function maybeCheckTopups(): Promise<void> {
  if (!config.topupAutoDetect) return;
  try {
    await Promise.race([
      checkPendingTopups(),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  } catch { /* watcher errors never fail a wallet request */ }
}

let watcherTimer: NodeJS.Timeout | null = null;

/** Interval watcher for the standalone backend (not serverless). */
export function startTopupWatcher(): void {
  if (watcherTimer || !config.topupAutoDetect) return;
  const tick = () => { void checkPendingTopups({ force: true }).catch(() => {}); };
  watcherTimer = setInterval(tick, config.topupPollSeconds * 1000);
  watcherTimer.unref?.();
  console.log(`[backend] Automatic top-up detection on (poll ${config.topupPollSeconds}s, invoice window ${config.topupExpiryMinutes} min)`);
}
