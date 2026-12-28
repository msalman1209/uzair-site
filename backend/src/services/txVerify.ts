/**
 * On-chain verification of a user-submitted transaction hash.
 *
 * The user-typed amount is NEVER trusted: the backend reads the tx from
 * the chain (BSC JSON-RPC for BEP20, TronGrid for TRC20) and checks that
 * it is a successful USDT transfer TO our configured wallet, then reports
 * the real amount / recipient / timestamp / confirmations. The wallet
 * route decides match vs mismatch vs reject from this — a hash that is
 * not found, failed, sent to someone else, or not USDT is rejected and
 * the top-up stays pending for correct proof.
 */
import { config } from "../config";
import type { TopupMethod } from "./payments";

export interface VerifiedTx {
  /** Real on-chain amount in USDT, decimal string ("10.0037"). */
  amountUsdt: string;
  /** Amount in 1/10000 units, or null when it has >4 decimal places
   *  (can never exactly match an invoice's unique amount). */
  units4: bigint | null;
  recipient: string;
  timestampMs: number | null;
  confirmations: number | null;
  /** Enough confirmations to credit without waiting. */
  confirmed: boolean;
}

export type TxVerification =
  | { kind: "verified"; tx: VerifiedTx }
  | { kind: "not_found" }
  | { kind: "wrong_recipient" }
  | { kind: "wrong_token" }
  | { kind: "failed" }
  | { kind: "unavailable" };

const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const USDT_BEP20_CONTRACT = "0x55d398326f99059fF775485246999027B3197955";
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

/** Raw token units -> decimal string, trailing zeros trimmed to >=4dp. */
function formatUnits(raw: bigint, decimals: number): string {
  const scale = BigInt(10) ** BigInt(decimals);
  const whole = raw / scale;
  let frac = (raw % scale).toString().padStart(decimals, "0");
  while (frac.length > 4 && frac.endsWith("0")) frac = frac.slice(0, -1);
  return `${whole.toString()}.${frac.padEnd(4, "0")}`;
}

function toUnits4(raw: bigint, decimals: number): bigint | null {
  if (decimals === 4) return raw;
  if (decimals < 4) return raw * BigInt(10) ** BigInt(4 - decimals);
  const divisor = BigInt(10) ** BigInt(decimals - 4);
  return raw % divisor === BigInt(0) ? raw / divisor : null;
}

// --- BEP20 (BSC JSON-RPC) -------------------------------------------------

async function bscRpc<T>(method: string, params: unknown[]): Promise<T> {
  const json = (await fetchJson(config.bscRpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })) as { result?: T; error?: { message?: string } };
  if (json.error) throw new Error(`BSC RPC ${method} error`);
  return json.result as T;
}

interface Bep20Log { address: string; topics: string[]; data: string }
interface Bep20Receipt { status?: string; blockNumber?: string; logs?: Bep20Log[] }

async function verifyBep20(normalizedHash: string, walletAddress: string): Promise<TxVerification> {
  const receipt = await bscRpc<Bep20Receipt | null>("eth_getTransactionReceipt", [`0x${normalizedHash}`]);
  if (!receipt) return { kind: "not_found" };
  if (receipt.status === "0x0") return { kind: "failed" };

  const wallet = walletAddress.toLowerCase();
  const transfers = (receipt.logs || [])
    .filter((l) => (l.topics?.[0] || "").toLowerCase() === TRANSFER_TOPIC && l.topics.length >= 3)
    .map((l) => ({
      contract: (l.address || "").toLowerCase(),
      to: `0x${(l.topics[2] || "").slice(-40).toLowerCase()}`,
      value: (() => { try { return BigInt(l.data); } catch { return BigInt(0); } })(),
    }));
  const ours = transfers.filter((t) => t.contract === USDT_BEP20_CONTRACT.toLowerCase() && t.to === wallet);
  if (!ours.length) {
    if (transfers.some((t) => t.to === wallet)) return { kind: "wrong_token" };
    if (transfers.some((t) => t.contract === USDT_BEP20_CONTRACT.toLowerCase())) return { kind: "wrong_recipient" };
    return { kind: "wrong_token" }; // exists, but no USDT transfer to us in it
  }
  const raw = ours.reduce((sum, t) => sum + t.value, BigInt(0));
  const block = receipt.blockNumber ? parseInt(receipt.blockNumber, 16) : null;
  let confirmations: number | null = null;
  let timestampMs: number | null = null;
  if (block !== null && Number.isFinite(block)) {
    const [latestHex, blockInfo] = await Promise.all([
      bscRpc<string>("eth_blockNumber", []),
      bscRpc<{ timestamp?: string } | null>("eth_getBlockByNumber", [receipt.blockNumber, false]).catch(() => null),
    ]);
    const latest = parseInt(latestHex, 16);
    if (Number.isFinite(latest)) confirmations = Math.max(0, latest - block + 1);
    if (blockInfo?.timestamp) timestampMs = parseInt(blockInfo.timestamp, 16) * 1000;
  }
  return {
    kind: "verified",
    tx: {
      amountUsdt: formatUnits(raw, 18),
      units4: toUnits4(raw, 18),
      recipient: walletAddress,
      timestampMs,
      confirmations,
      confirmed: confirmations !== null && confirmations >= config.bep20Confirmations,
    },
  };
}

// --- TRC20 (TronGrid) ------------------------------------------------------

interface TronEvent {
  block_number?: number;
  block_timestamp?: number;
  contract_address?: string;
  event_name?: string;
  result?: { from?: string; to?: string; value?: string };
}

async function verifyTrc20(normalizedHash: string, walletAddress: string): Promise<TxVerification> {
  const headers: Record<string, string> = {};
  if (config.trongridApiKey) headers["TRON-PRO-API-KEY"] = config.trongridApiKey;
  const base = config.trongridBaseUrl.replace(/\/$/, "");
  const eventsJson = (await fetchJson(
    `${base}/v1/transactions/${encodeURIComponent(normalizedHash)}/events`,
    { headers },
  )) as { data?: TronEvent[] };
  const events = (eventsJson.data || []).filter((e) => e.event_name === "Transfer" && e.result);

  if (!events.length) {
    // No transfer events: distinguish unknown hash / failed tx / a tx
    // that simply is not a token transfer.
    const tx = (await fetchJson(`${base}/wallet/gettransactionbyid`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ value: normalizedHash }),
    })) as { txID?: string; ret?: Array<{ contractRet?: string }> };
    if (!tx || !tx.txID) return { kind: "not_found" };
    if (tx.ret?.[0]?.contractRet && tx.ret[0].contractRet !== "SUCCESS") return { kind: "failed" };
    return { kind: "wrong_token" };
  }

  const ours = events.filter((e) => e.contract_address === USDT_TRC20_CONTRACT && e.result?.to === walletAddress);
  if (!ours.length) {
    if (events.some((e) => e.result?.to === walletAddress)) return { kind: "wrong_token" };
    if (events.some((e) => e.contract_address === USDT_TRC20_CONTRACT)) return { kind: "wrong_recipient" };
    return { kind: "wrong_token" };
  }
  let raw = BigInt(0);
  for (const e of ours) {
    try { raw += BigInt(e.result?.value || "0"); } catch { /* unparsable leg ignored */ }
  }
  const first = ours[0];
  let confirmations: number | null = null;
  if (typeof first.block_number === "number") {
    try {
      const now = (await fetchJson(`${base}/wallet/getnowblock`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })) as { block_header?: { raw_data?: { number?: number } } };
      const latest = now.block_header?.raw_data?.number;
      if (typeof latest === "number") confirmations = Math.max(0, latest - first.block_number + 1);
    } catch { /* confirmations unknown -> not yet confirmed */ }
  }
  return {
    kind: "verified",
    tx: {
      amountUsdt: formatUnits(raw, 6),
      units4: toUnits4(raw, 6),
      recipient: walletAddress,
      timestampMs: typeof first.block_timestamp === "number" ? first.block_timestamp : null,
      confirmations,
      confirmed: confirmations !== null && confirmations >= config.trc20Confirmations,
    },
  };
}

/**
 * Verify a normalized tx hash against the invoice's method + receiving
 * wallet. Chain/network failures return "unavailable" (caller asks the
 * user to retry; nothing is claimed or credited on a guess).
 */
export async function verifyTxOnChain(
  method: TopupMethod,
  normalizedHash: string,
  walletAddress: string,
): Promise<TxVerification> {
  try {
    if (method === "USDT_BEP20") return await verifyBep20(normalizedHash, walletAddress);
    if (method === "USDT_TRC20") return await verifyTrc20(normalizedHash, walletAddress);
    return { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}
