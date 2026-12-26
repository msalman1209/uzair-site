import { config } from "../config";
import { COUNTRIES, SERVICES } from "../data/catalog";
import type { NumberProvider, ProviderServicePrice, ProviderSms, RentNumberInput, RentedNumber } from "./types";
import { ProviderError, type ProviderErrorKind } from "./types";

/**
 * icksms.com provider — REGULAR CUSTOMER API (not the reseller API).
 * The reseller API is a separate product and is NOT wired here; it will be
 * added later as its own provider (see providers/registry.ts).
 *
 * Endpoints below are the REAL ones, taken from the official API docs page
 * https://icksms.com/app/apidoc (last updated 2026-12-05, 21 customer APIs).
 * The old guessed /api/v1/... paths were all wrong (they 404) and are gone.
 *
 * What the docs say:
 * - API domain https://icksms.com; auth via `X-Api-Key` request header
 *   (HTTP Basic email+password is also supported, we do not use it).
 * - Responses are JSON: success `{"ok":true,...}`, failure
 *   `{"detail":"reason"}` + the HTTP status code.
 * - Amounts are USDT, returned as a number.
 * - Rate limit: 20 requests/second per IP (short bursts of 40) and up to
 *   20 concurrent connections; beyond that the API returns 429. Abnormal
 *   spending can pause ordering.
 * - Charged only when numbers are issued; failed requests are free; 402 when
 *   the provider balance is insufficient.
 * - Numbers are US T-Mobile real physical SIMs (Non-VoIP), 2–30 day rentals,
 *   SMS auto-synced to the icksms dashboard.
 * - There is NO dedicated balance endpoint: balance comes from
 *   GET /api/open/stock as `balance_usdt` (buy responses carry it too).
 * - There is NO dedicated countries endpoint: countries are derived from
 *   the market rows.
 * - There is NO cancel endpoint. POST /api/open/change (swap) is CLOSED and
 *   answers 403 ("no self-service swapping"). icksms numbers are charged on
 *   order and cannot be cancelled or refunded by us — cancelActivation
 *   therefore always throws `not_supported`, and the backend refunds only on
 *   provider confirmation, so a cancel attempt fails gracefully with no
 *   refund. See backend/README.md ("No cancellation on icksms").
 * - POST /api/open/renew exists (8 USDT/number, +30 days) but our
 *   NumberProvider interface has no renew and there is no route/UI for it —
 *   not implemented, recorded in backend/README.md for later.
 * - The key itself is NEVER logged and NEVER returned in any API response.
 */

/**
 * Real endpoints (confirmed from https://icksms.com/app/apidoc, 2026-12-05).
 * NOTE: there is deliberately no cancel entry — icksms has no cancel
 * endpoint, so cancelActivation() throws `not_supported` instead of calling
 * anything.
 */
export const ENDPOINTS = {
  /** GET — no dedicated balance endpoint; balance_usdt lives here. */
  balance: "/api/open/stock",
  /** GET /api/v1/projects/market — rows[] with price_tiers[]. */
  services: "/api/v1/projects/market",
  /** POST /api/open/buy — item_key MUST be a price_tiers[].item_key. */
  rentNumber: "/api/open/buy",
  /** GET /api/open/code — params: number OR order_id, wait 0–30. */
  getSms: "/api/open/code",
  /** GET /api/open/numbers — list; used to look up one order's details. */
  getNumber: "/api/open/numbers",
} as const;

const REQUEST_TIMEOUT_MS = 10_000;
/** Min gap between provider calls (~10/sec max — well under the 20/sec limit). */
const MIN_CALL_GAP_MS = 100;
/** Max wait (seconds) on GET /api/open/code per poll — keep small so we never
 * hold one of the 20 concurrent connections long; our backend polls on read. */
const CODE_WAIT_SECONDS = 5;

/**
 * Map our catalog service names to the provider's service slug.
 * The market rows carry `name` (e.g. "WhatsApp") and `project` (the slug);
 * matching is done by slug on either field (see serviceMatches below).
 */
const SERVICE_SLUG_OVERRIDES: Record<string, string> = {
  "X (Twitter)": "twitter",
  "Cash App": "cash-app",
  "Epic Games": "epic-games",
};

export function toServiceSlug(serviceName: string): string {
  const override = SERVICE_SLUG_OVERRIDES[serviceName];
  if (override) return override;
  return serviceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Country aliases for matching a market row's `country` (a name like "USA"
 * or "United States") against our ISO country code. The market's country
 * param is a fuzzy name filter, so exact icksms spellings are not relied on.
 */
export const COUNTRY_ALIASES: Record<string, string[]> = {
  US: ["united states", "usa", "us", "america", "united states of america"],
  GB: ["united kingdom", "uk", "gb", "great britain", "england"],
  CA: ["canada", "ca"],
  IN: ["india", "in"],
  PK: ["pakistan", "pk"],
  DE: ["germany", "de", "deutschland"],
  FR: ["france", "fr"],
  NL: ["netherlands", "nl", "holland"],
  BR: ["brazil", "br", "brasil"],
  NG: ["nigeria", "ng"],
  ID: ["indonesia", "id"],
  PH: ["philippines", "ph"],
  AU: ["australia", "au"],
  TR: ["turkey", "tr", "turkiye", "türkiye"],
  UA: ["ukraine", "ua"],
};

export function countryMatches(rowCountry: string | undefined, isoCode: string): boolean {
  if (!rowCountry) return false;
  const row = rowCountry.trim().toLowerCase();
  if (!row) return false;
  if (row === isoCode.toLowerCase()) return true;
  const aliases = COUNTRY_ALIASES[isoCode.toUpperCase()] ?? [];
  if (aliases.includes(row)) return true;
  // Fuzzy phrase match for long aliases only (covers "USA" vs "United
  // States" via the alias list, and spellings like "United States of
  // America"). Short codes ("us", "ca", "in", ...) must match a whole word:
  // substring matching would claim "Australia" is US ("a-US-tralia").
  const words = row.split(/[^a-zà-ÿ]+/).filter(Boolean);
  return aliases.some((a) =>
    a.length <= 3 ? words.includes(a) : row.includes(a) || a.includes(row),
  );
}

function serviceMatches(row: MarketRow, slug: string, serviceName: string): boolean {
  if (toServiceSlug(row.name) === slug) return true;
  if (row.project && toServiceSlug(row.project) === slug) return true;
  return row.name.trim().toLowerCase() === serviceName.trim().toLowerCase();
}

/** One market row from GET /api/v1/projects/market. */
interface MarketTier {
  item_key: string;
  name?: string;
  days?: number;
  unit_price: number;
  stock_available?: number;
  is_available?: boolean;
}

interface MarketRow {
  item_key: string;
  name: string;
  description?: string;
  unit_price?: number;
  stock_available?: number;
  currency?: string;
  country?: string;
  project?: string;
  price_tiers?: MarketTier[];
}

function parseMarketRows(payload: unknown): MarketRow[] {
  const obj = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const raw = Array.isArray(obj.rows) ? obj.rows : [];
  const rows: MarketRow[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    if (typeof row.item_key !== "string" || typeof row.name !== "string") continue;
    const tiers = Array.isArray(row.price_tiers)
      ? (row.price_tiers as Record<string, unknown>[])
          .filter((t) => t && typeof t === "object" && typeof t.item_key === "string" && typeof t.unit_price === "number")
          .map((t) => ({
            item_key: t.item_key as string,
            name: typeof t.name === "string" ? t.name : undefined,
            days: typeof t.days === "number" ? t.days : undefined,
            unit_price: t.unit_price as number,
            stock_available: typeof t.stock_available === "number" ? t.stock_available : undefined,
            is_available: typeof t.is_available === "boolean" ? t.is_available : undefined,
          }))
      : [];
    rows.push({
      item_key: row.item_key,
      name: row.name,
      description: typeof row.description === "string" ? row.description : undefined,
      unit_price: typeof row.unit_price === "number" ? row.unit_price : undefined,
      stock_available: typeof row.stock_available === "number" ? row.stock_available : undefined,
      currency: typeof row.currency === "string" ? row.currency : undefined,
      country: typeof row.country === "string" ? row.country : undefined,
      project: typeof row.project === "string" ? row.project : undefined,
      price_tiers: tiers,
    });
  }
  return rows;
}

/**
 * Pick the tier to order for a (service, country).
 *
 * Choice + reasoning: the CHEAPEST available tier. Our users buy a number
 * for one OTP (20-minute code window), so a longer rental buys nothing they
 * need — the cheapest tier (usually the shortest rental) keeps our provider
 * cost lowest, and what our user pays is the catalog retail price anyway.
 * Ties (same price) go to the LONGER rental — strictly more value for the
 * same money. Tiers flagged unavailable or with zero stock are skipped.
 */
function findCheapestTier(
  rows: MarketRow[],
  service: string,
  countryCode: string,
): { itemKey: string; unitPrice: number; days: number | null; rowName: string } {
  const slug = toServiceSlug(service);
  const matched = rows.filter((r) => serviceMatches(r, slug, service) && countryMatches(r.country, countryCode));
  if (matched.length === 0) {
    throw new ProviderError("no_stock", 409, `icksms has no ${service} numbers for ${countryCode} right now`);
  }
  const tiers: { itemKey: string; unitPrice: number; days: number | null; rowName: string }[] = [];
  for (const row of matched) {
    for (const t of row.price_tiers ?? []) {
      if (t.is_available === false) continue;
      if (typeof t.stock_available === "number" && t.stock_available <= 0) continue;
      tiers.push({ itemKey: t.item_key, unitPrice: t.unit_price, days: t.days ?? null, rowName: row.name });
    }
  }
  if (tiers.length === 0) {
    throw new ProviderError(
      "no_stock",
      409,
      `icksms lists ${service} for ${countryCode} but no rental tier is available right now`,
    );
  }
  tiers.sort((a, b) => a.unitPrice - b.unitPrice || (b.days ?? 0) - (a.days ?? 0));
  return tiers[0];
}

/**
 * Idempotency id for POST /api/open/buy: unique 8–64 chars from
 * [A-Za-z0-9._:-]. The same id within 180s replays the original order
 * without a double charge; reuse after 180s returns 409 — so every order
 * gets a fresh id and ids are never reused.
 */
function generateClientRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  return `ick-${Date.now().toString(36)}-${rand}`;
}

/** Append query params to a path (skips undefined/empty values). */
function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** Pick the first present field (by name) from a loosely-shaped payload. */
function pickField(obj: Record<string, unknown>, names: string[]): unknown {
  for (const n of names) {
    const v = obj[n];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

function asMsEpoch(v: unknown): number | null {
  const n = asNumber(v);
  if (n === null) return null;
  // Providers report expiry as seconds or ms; normalise to ms.
  return n < 1e12 ? n * 1000 : n;
}

/** Parse an ISO date string to a ms epoch, or null. */
function parseIsoDate(v: unknown): number | null {
  if (typeof v !== "string" || !v) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Pull a 4–8 digit OTP out of a /api/open/code payload. The docs example is
 * truncated after `has_sms`, so check the candidate code fields first, then
 * fall back to extracting digits from the raw SMS text.
 */
function parseSmsCode(data: Record<string, unknown>): string | null {
  const direct = pickField(data, ["code", "latest_code", "sms_code", "otp"]);
  if (typeof direct === "string" || typeof direct === "number") {
    const s = String(direct).trim();
    if (/^\d{4,8}$/.test(s)) return s;
  }
  const text = pickField(data, ["latest_sms", "sms", "message", "text"]);
  if (typeof text === "string") {
    const m = text.match(/\b(\d{4,8})\b/);
    if (m) return m[1];
  }
  return null;
}

/** Truncate a value for debug-sample output (never used for keys/tokens). */
function debugValue(v: unknown): string {
  if (v === undefined) return "(absent)";
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? String(v);
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

export class IckSmsProvider implements NumberProvider {
  readonly id = "icksms";
  readonly name = "icksms.com (customer API)";
  readonly isReal = true;

  private readonly baseUrl: string;
  private readonly apiKey: string;
  /** In-process throttle: last call start time, chained so concurrent callers queue. */
  private lastCallAt = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(baseUrl = config.icksmsBaseUrl, apiKey = config.icksmsApiKey) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.apiKey = apiKey;
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  private async throttle(): Promise<void> {
    const run = this.queue.then(async () => {
      const wait = MIN_CALL_GAP_MS - (Date.now() - this.lastCallAt);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCallAt = Date.now();
    });
    // Keep the chain alive even if a caller drops its promise.
    this.queue = run.catch(() => {});
    await run;
  }

  /**
   * One provider call. Returns the decoded JSON payload on `{"ok":true,...}`.
   * Throws ProviderError on `{"ok":false,"detail":...}`, HTTP errors, timeouts
   * and network failures. Never logs or returns the API key.
   */
  private async request<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new ProviderError("auth", 401, "icksms API key is not configured (set ICKSMS_API_KEY in backend/.env)");
    }
    await this.throttle();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: opts.method || "GET",
        headers: {
          "Content-Type": "application/json",
          // icksms sits behind Cloudflare, which blocks non-browser
          // user-agents (Error 1010). Node's fetch sends `User-Agent: node`,
          // which gets blocked the same way, so send a browser UA.
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          // Auth: X-Api-Key header (per the icksms API page). The key is sent
          // only in this header and is never logged anywhere.
          "X-Api-Key": this.apiKey,
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "AbortError";
      throw new ProviderError(
        "unavailable",
        502,
        timedOut ? "icksms request timed out (10s)" : "Could not reach icksms (network error)",
      );
    } finally {
      clearTimeout(timer);
    }

    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      // Non-JSON body: treat by status alone.
    }
    const obj = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    const detail = typeof obj.detail === "string" ? obj.detail : "";
    const okFlag = obj.ok;

    if (!res.ok || okFlag === false) {
      throw this.toProviderError(res.status, detail, res);
    }
    return payload as T;
  }

  private toProviderError(status: number, detail: string, res: Response): ProviderError {
    const msg = detail || `icksms request failed (HTTP ${status})`;
    const retryAfter = res.headers.get("retry-after");
    const retryAfterMs = retryAfter ? Number(retryAfter) * 1000 : undefined;
    let kind: ProviderErrorKind;
    if (status === 401) kind = "auth";
    else if (status === 403) kind = "forbidden";
    else if (status === 402) kind = "insufficient_provider_balance";
    else if (status === 404) kind = "not_found";
    else if (status === 409) kind = "no_stock";
    else if (status === 429) kind = "rate_limited";
    else if (status === 400) kind = "bad_request";
    else if (status >= 500) kind = "unavailable";
    else kind = "unavailable";
    return new ProviderError(kind, status, msg, Number.isFinite(retryAfterMs) ? retryAfterMs : undefined);
  }

  private async fetchMarketRows(): Promise<MarketRow[]> {
    const data = await this.request<Record<string, unknown>>(ENDPOINTS.services);
    return parseMarketRows(data);
  }

  /**
   * Balance in USDT. There is no dedicated balance endpoint — the balance
   * comes from GET /api/open/stock as `balance_usdt`.
   */
  async getBalance(): Promise<number> {
    const data = await this.request<Record<string, unknown>>(ENDPOINTS.balance);
    const balance = asNumber(pickField(data, ["balance_usdt", "balance", "usdt", "available"]));
    if (balance === null) {
      throw new ProviderError("unavailable", 502, "icksms stock response had no usable balance_usdt field");
    }
    return balance;
  }

  /**
   * Raw market payload from GET /api/v1/projects/market. Optional `country`
   * is passed through as the API's fuzzy name filter (e.g. "USA").
   */
  async listServices(country?: string): Promise<unknown> {
    const path = country ? withQuery(ENDPOINTS.services, { country }) : ENDPOINTS.services;
    return this.request(path);
  }

  /**
   * There is no dedicated countries endpoint — the distinct countries are
   * derived from the market rows.
   */
  async listCountries(): Promise<unknown> {
    const rows = await this.fetchMarketRows();
    const countries = [...new Set(rows.map((r) => (r.country || "").trim()).filter(Boolean))];
    return countries.sort((a, b) => a.localeCompare(b));
  }

  /**
   * Normalized live prices for services/pricing.ts: for every catalog
   * service/country present in the market, the cheapest in-stock rental
   * tier in USDT (the same tier choice rentNumber makes). Rows for
   * services/countries outside our catalog, unavailable tiers, and
   * zero-stock tiers are skipped — pricing then marks that combination
   * unavailable instead of inventing a price.
   */
  async listPrices(): Promise<ProviderServicePrice[]> {
    const rows = await this.fetchMarketRows();
    const cheapest = new Map<string, ProviderServicePrice>();
    for (const row of rows) {
      const country = COUNTRIES.find((c) => countryMatches(row.country, c.code));
      if (!country) continue;
      const service = SERVICES.find((s) => serviceMatches(row, toServiceSlug(s.name), s.name));
      if (!service) continue;
      for (const tier of row.price_tiers ?? []) {
        if (tier.is_available === false) continue;
        if (!Number.isFinite(tier.unit_price) || tier.unit_price <= 0) continue;
        const stock = tier.stock_available ?? row.stock_available ?? null;
        if (typeof stock === "number" && stock <= 0) continue;
        const key = `${toServiceSlug(service.name)}|${country.code}`;
        const existing = cheapest.get(key);
        if (!existing || tier.unit_price < existing.providerPrice) {
          cheapest.set(key, {
            serviceName: service.name,
            serviceSlug: toServiceSlug(service.name),
            countryCode: country.code,
            providerPrice: tier.unit_price,
            currency: "USDT",
            stock,
          });
        }
      }
    }
    return [...cheapest.values()].sort(
      (a, b) => a.serviceName.localeCompare(b.serviceName) || a.countryCode.localeCompare(b.countryCode),
    );
  }

  /**
   * READ-ONLY diagnostic for scripts/verify-provider.mjs: a compact raw
   * sample of the market payload so a live listPrices() matching failure
   * (0 priced combos despite a working key) can be diagnosed from the
   * actual field names/values. Prints field NAMES plus name/country/
   * price/stock values only — never the API key, never the full payload.
   * Deliberately inspects the RAW payload, not parseMarketRows() output,
   * because the parser itself may be dropping every row.
   */
  async debugPriceSample(): Promise<string> {
    const payload = await this.request<unknown>(ENDPOINTS.services);
    const lines: string[] = [];
    const obj = (payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : {}) as Record<string, unknown>;
    lines.push(
      Array.isArray(payload)
        ? "market payload: top-level array"
        : `market payload top-level keys: ${Object.keys(obj).join(", ") || "(none)"}`,
    );
    // The matcher reads obj.rows; show every candidate array so a renamed
    // container field is obvious.
    const candidates = ["rows", "data", "items", "list", "projects", "results"];
    let rawRows: Record<string, unknown>[] = [];
    let container = "";
    for (const name of candidates) {
      const v = obj[name];
      if (Array.isArray(v)) {
        lines.push(`  payload.${name}: array of ${v.length}`);
        if (!container) {
          container = name;
          rawRows = v.filter((r) => r && typeof r === "object") as Record<string, unknown>[];
        }
      }
    }
    if (Array.isArray(payload)) {
      container = "(top-level)";
      rawRows = payload.filter((r) => r && typeof r === "object") as Record<string, unknown>[];
    }
    if (!container) {
      lines.push("  NO array field found in market payload — matcher expects payload.rows[]");
      return lines.join("\n");
    }
    const parsed = parseMarketRows(payload);
    lines.push(
      `market rows: ${rawRows.length} raw in payload.${container}, ${parsed.length} survive parseMarketRows() (needs string item_key + name)`,
    );
    if (rawRows.length > 0) {
      lines.push(`  first row field names: ${Object.keys(rawRows[0]).join(", ")}`);
    }
    const countryFields = ["country", "country_name", "country_code", "region"];
    const countries = new Set<string>();
    for (const row of rawRows) {
      for (const f of countryFields) {
        if (typeof row[f] === "string" && row[f].trim()) countries.add(`${f}=${row[f].trim()}`);
      }
      if (countries.size >= 20) break;
    }
    lines.push(
      `  distinct country values (up to 20): ${[...countries].slice(0, 20).join(" | ") || "(no country-ish field on any row)"}`,
    );
    lines.push("  first 10 raw rows (name/project/country/price/stock fields):");
    for (const row of rawRows.slice(0, 10)) {
      const tiers = Array.isArray(row.price_tiers) ? (row.price_tiers as Record<string, unknown>[]) : null;
      const tierText = tiers
        ? `price_tiers[${tiers.length}]` +
          tiers
            .slice(0, 3)
            .map(
              (t) =>
                ` {unit_price=${debugValue(t?.unit_price)} price=${debugValue(t?.price)} stock_available=${debugValue(t?.stock_available)} stock=${debugValue(t?.stock)} days=${debugValue(t?.days)} is_available=${debugValue(t?.is_available)}}`,
            )
            .join("")
        : "price_tiers=(absent/not array)";
      lines.push(
        `    name=${debugValue(row.name)} project=${debugValue(row.project)} country=${debugValue(row.country)} ` +
          `unit_price=${debugValue(row.unit_price)} stock_available=${debugValue(row.stock_available)} ${tierText}`,
      );
    }
    const firstTier = rawRows
      .map((r) => (Array.isArray(r.price_tiers) ? r.price_tiers[0] : undefined))
      .find((t) => t && typeof t === "object") as Record<string, unknown> | undefined;
    if (firstTier) lines.push(`  first price_tiers[] entry field names: ${Object.keys(firstTier).join(", ")}`);
    return lines.join("\n");
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    // Orders MUST use a price_tiers[].item_key (the outer item_key /
    // unit_price are project info only), so resolve the service + country to
    // the cheapest available tier first, then buy that tier.
    const rows = await this.fetchMarketRows();
    const tier = findCheapestTier(rows, input.service, input.countryCode);
    const data = await this.request<Record<string, unknown>>(ENDPOINTS.rentNumber, {
      method: "POST",
      body: {
        item_key: tier.itemKey,
        quantity: 1,
        // Idempotency: a fresh id per order; same id within 180s would replay
        // the original order, reuse after 180s returns 409.
        client_request_id: generateClientRequestId(),
      },
    });
    const numbers = Array.isArray(data.numbers) ? data.numbers : [];
    const first = (numbers[0] && typeof numbers[0] === "object" ? numbers[0] : {}) as Record<string, unknown>;
    const orderId = data.order_id;
    const number = pickField(first, ["number", "number_str", "phone", "phone_number"]);
    if (typeof orderId !== "string" || typeof number !== "string") {
      throw new ProviderError(
        "unavailable",
        502,
        "icksms buy response did not include an order id and phone number",
      );
    }
    const expiresAt = asMsEpoch(first.expires_at_ts) ?? parseIsoDate(first.expires_at);
    // What the provider charged for this order (quantity 1).
    const price = asNumber(pickField(data, ["charged_amount_usdt", "total_cost", "unit_price"])) ?? tier.unitPrice;
    return {
      providerActivationId: orderId,
      number,
      expiresAt,
      price,
    };
  }

  async getSms(providerActivationId: string): Promise<ProviderSms> {
    // Our stored provider_activation_id is the icksms order_id, so look the
    // code up by order_id. If the id was actually a phone number, retry once
    // with the number param (the endpoint takes one of the two).
    let data: Record<string, unknown>;
    try {
      data = await this.request<Record<string, unknown>>(
        withQuery(ENDPOINTS.getSms, { order_id: providerActivationId, wait: CODE_WAIT_SECONDS }),
      );
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") {
        data = await this.request<Record<string, unknown>>(
          withQuery(ENDPOINTS.getSms, { number: providerActivationId, wait: CODE_WAIT_SECONDS }),
        );
      } else {
        throw e;
      }
    }
    const code = parseSmsCode(data);
    if (code) return { code, status: "received" };
    if (data.has_sms === false) return { code: null, status: "waiting" };
    const status = typeof data.status === "string" ? data.status.toLowerCase() : "";
    if (status.includes("expir")) return { code: null, status: "expired" };
    if (status.includes("cancel")) return { code: null, status: "cancelled" };
    return { code: null, status: "waiting" };
  }

  /**
   * Number details for one order, via GET /api/open/numbers (a list
   * endpoint — the matching item is picked out client-side). Used for status
   * refreshes; the SMS code itself comes from getSms (/api/open/code).
   */
  async getNumber(providerActivationId: string): Promise<Record<string, unknown>> {
    const data = await this.request<Record<string, unknown>>(
      withQuery(ENDPOINTS.getNumber, { limit: 100 }),
    );
    const items = Array.isArray(data.items) ? data.items : [];
    const found = items.find((it) => {
      const o = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
      return o.order_id === providerActivationId || o.id === providerActivationId || o.orderId === providerActivationId;
    });
    if (!found || typeof found !== "object") {
      throw new ProviderError("not_found", 404, `icksms has no number with order ${providerActivationId}`);
    }
    return found as Record<string, unknown>;
  }

  async cancelActivation(_providerActivationId: string): Promise<boolean> {
    // icksms has NO cancel endpoint (confirmed on the API docs page), and
    // POST /api/open/change (swap) is CLOSED — it answers 403 "no
    // self-service swapping". Numbers are charged on order and cannot be
    // cancelled or refunded, so there is nothing to call here. The backend
    // refunds only on provider confirmation, so the caller surfaces this
    // message and gives no refund. See backend/README.md ("No cancellation
    // on icksms") for the business decision this forces.
    throw new ProviderError(
      "not_supported",
      400,
      "icksms numbers cannot be cancelled or refunded — icksms has no cancel endpoint and charges on order",
    );
  }
}
