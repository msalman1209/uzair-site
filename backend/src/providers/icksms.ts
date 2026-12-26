import { config } from "../config";
import {
  COUNTRY_ALIASES,
  carrierLabelFor,
  countryMatches,
  normalizeCountry,
  normalizeService,
  numberTypeFor,
  servicePopularityRank,
  toServiceSlug,
} from "./catalogNormalize";
import { parseProviderPrefixes } from "./prefixParse";
import type {
  ListPrefixesInput,
  NumberProvider,
  ProviderCatalogOffer,
  ProviderPrefix,
  ProviderSms,
  RentNumberInput,
  RentedNumber,
} from "./types";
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
 * - Prefix targeting (public SDK docs): GET
 *   /api/v1/numbers/prefix-options?item_key=... lists prefix options with
 *   stock; buy accepts quantity, prefixes:["1603"] and min_quantity
 *   (we send min_quantity=1 so a quantity order may partially fulfil and
 *   the customer is charged only for issued numbers).
 * - Market rows carry the carrier in the country label ("USA T-Mobile",
 *   "USA Verizon", "UK-3UK"); STR 1/STR 2 scope on that carrier, LTR 2
 *   keeps every country. Duration price tiers are retained as variants.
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
  /** GET /api/v1/numbers/prefix-options?item_key=... — prefix stock options. */
  prefixes: "/api/v1/numbers/prefix-options",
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

export { COUNTRY_ALIASES, countryMatches, toServiceSlug };

/** One market row from GET /api/v1/projects/market (live shape, 2026-12-26). */
interface MarketTier {
  item_key: string;
  label?: string;
  /** Live field is `price`; older docs/mocks used `unit_price`. */
  price: number;
  /** Live stock field is `available_count`. */
  available_count?: number;
  min_days?: number;
  max_days?: number;
  is_available?: boolean;
}

interface MarketRow {
  item_key: string;
  name: string;
  description?: string;
  country?: string;
  days_label?: string;
  available_count?: number;
  unit_price?: number;
  price_tiers?: MarketTier[];
}

function numberField(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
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
          .filter((t) => t && typeof t === "object" && typeof t.item_key === "string")
          .flatMap((t) => {
            const price = numberField(t.price) ?? numberField(t.unit_price);
            if (price === undefined) return [];
            return [{
              item_key: t.item_key as string,
              label: typeof t.label === "string" ? t.label : typeof t.name === "string" ? t.name : undefined,
              price,
              available_count:
                numberField(t.available_count) ?? numberField(t.stock_available) ?? numberField(t.stock),
              min_days: numberField(t.min_days) ?? numberField(t.days),
              max_days: numberField(t.max_days) ?? numberField(t.days),
              is_available: typeof t.is_available === "boolean" ? t.is_available : undefined,
            }];
          })
      : [];
    rows.push({
      item_key: row.item_key,
      name: row.name,
      description: typeof row.description === "string" ? row.description : undefined,
      country: typeof row.country === "string" ? row.country : undefined,
      days_label: typeof row.days_label === "string" ? row.days_label : undefined,
      available_count:
        numberField(row.available_count) ?? numberField(row.stock_available) ?? numberField(row.stock),
      unit_price: numberField(row.unit_price),
      price_tiers: tiers,
    });
  }
  return rows;
}

interface TierChoice {
  itemKey: string;
  unitPrice: number;
  stock: number | null;
  validityLabel: string | null;
  minDays: number | null;
  maxDays: number | null;
  rowName: string;
  carrierLabel: string | null;
  numberType: "physical" | "virtual" | "unknown";
  durationLabel: string | null;
}

function durationLabelFor(minDays: number | null, maxDays: number | null, label?: string): string | null {
  if (minDays !== null && maxDays !== null) {
    if (minDays === maxDays) return minDays === 1 ? "1 day" : `${minDays} days`;
    return `${minDays}-${maxDays} days`;
  }
  if (maxDays !== null) return maxDays === 1 ? "1 day" : `${maxDays} days`;
  return label || null;
}

function tierChoices(rows: MarketRow[]): (TierChoice & { serviceId: string; serviceName: string; countryCode: string; countryName: string })[] {
  const choices: (TierChoice & { serviceId: string; serviceName: string; countryCode: string; countryName: string })[] = [];
  for (const row of rows) {
    const service = normalizeService(row.name);
    const country = normalizeCountry(row.country);
    if (!service || !country) continue;
    // Carrier/number type come from the provider country label
    // ("USA T-Mobile" / "USA Verizon" / "UK-3UK"); unknown stays unknown.
    const carrierLabel = carrierLabelFor(row.country) ?? carrierLabelFor(row.name);
    const numberType = numberTypeFor(row.country);
    for (const tier of row.price_tiers ?? []) {
      if (tier.is_available === false) continue;
      if (!Number.isFinite(tier.price) || tier.price <= 0) continue;
      const stock = tier.available_count ?? row.available_count ?? null;
      if (typeof stock === "number" && stock <= 0) continue;
      const minDays = tier.min_days ?? null;
      const maxDays = tier.max_days ?? null;
      choices.push({
        serviceId: service.id,
        serviceName: service.name,
        countryCode: country.code,
        countryName: country.name,
        itemKey: tier.item_key,
        unitPrice: tier.price,
        stock,
        validityLabel:
          tier.label || row.days_label || (minDays && maxDays ? `${minDays}-${maxDays} days` : null),
        minDays,
        maxDays,
        rowName: row.name,
        carrierLabel,
        numberType,
        durationLabel: durationLabelFor(minDays, maxDays, tier.label),
      });
    }
  }
  return choices;
}

function cheapestChoices(rows: MarketRow[]) {
  const cheapest = new Map<string, ReturnType<typeof tierChoices>[number]>();
  for (const choice of tierChoices(rows)) {
    const key = `${choice.serviceId}|${choice.countryCode}`;
    const existing = cheapest.get(key);
    if (
      !existing ||
      choice.unitPrice < existing.unitPrice ||
      (choice.unitPrice === existing.unitPrice && (choice.maxDays ?? 0) > (existing.maxDays ?? 0))
    ) {
      cheapest.set(key, choice);
    }
  }
  return [...cheapest.values()];
}

/**
 * Pick the tier to order for a (service, country) when no exact cached
 * item reference was supplied. Cheapest in-stock tier wins; ties go to the
 * longer rental. Matching uses the same normalization as the dynamic
 * catalog, so "Gmail/Google/Youtube", carrier countries and Chinese
 * country labels resolve identically in pricing and renting.
 */
function findCheapestTier(
  rows: MarketRow[],
  service: string,
  countryCode: string,
  serviceId?: string,
): TierChoice {
  const wantedId = serviceId || toServiceSlug(service);
  const matched = tierChoices(rows).filter(
    (c) => c.serviceId === wantedId && c.countryCode === countryCode.toUpperCase(),
  );
  if (matched.length === 0) {
    throw new ProviderError("no_stock", 409, `icksms has no ${service} numbers for ${countryCode} right now`);
  }
  matched.sort((a, b) => a.unitPrice - b.unitPrice || (b.maxDays ?? 0) - (a.maxDays ?? 0));
  return matched[0];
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

  /** Dynamic services derived from live market offers. */
  async listServices(): Promise<unknown> {
    const offers = await this.listCatalogOffers();
    const byId = new Map<string, { id: string; name: string; countries: string[] }>();
    for (const offer of offers) {
      const entry = byId.get(offer.serviceId) ?? { id: offer.serviceId, name: offer.serviceName, countries: [] };
      if (!entry.countries.includes(offer.countryCode)) entry.countries.push(offer.countryCode);
      byId.set(offer.serviceId, entry);
    }
    return [...byId.values()].sort(
      (a, b) => servicePopularityRank(a.id) - servicePopularityRank(b.id) || a.name.localeCompare(b.name),
    );
  }

  /** Dynamic countries derived from live market offers. */
  async listCountries(): Promise<unknown> {
    const offers = await this.listCatalogOffers();
    const byCode = new Map<string, { code: string; name: string }>();
    for (const offer of offers) byCode.set(offer.countryCode, { code: offer.countryCode, name: offer.countryName });
    return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Dynamic catalog offer variants for services/pricing.ts: every provider
   * service, country, carrier row and duration tier in the live market.
   * Pricing scopes them per server (LTR 2 all countries, STR 1 T-Mobile,
   * STR 2 Verizon) and dedupes exact variants to the cheapest. Live tier
   * fields are `price` + `available_count` (verified from Muhammad's
   * verify-provider output, 2026-12-26). icksms has no card types, so
   * cardType is null (the picker is hidden for icksms servers).
   */
  async listCatalogOffers(): Promise<ProviderCatalogOffer[]> {
    const rows = await this.fetchMarketRows();
    return tierChoices(rows)
      .map((choice) => ({
        serviceId: choice.serviceId,
        serviceName: choice.serviceName,
        countryCode: choice.countryCode,
        countryName: choice.countryName,
        providerPrice: choice.unitPrice,
        currency: "USDT" as const,
        stock: choice.stock,
        providerItemRef: choice.itemKey,
        validityLabel: choice.validityLabel,
        minDays: choice.minDays,
        maxDays: choice.maxDays,
        carrierLabel: choice.carrierLabel,
        numberType: choice.numberType,
        operatorLabel: choice.carrierLabel,
        cardType: null,
        durationLabel: choice.durationLabel,
      }))
      .sort(
        (a, b) =>
          servicePopularityRank(a.serviceId) - servicePopularityRank(b.serviceId) ||
          (b.stock ?? -1) - (a.stock ?? -1) ||
          a.serviceName.localeCompare(b.serviceName) ||
          a.countryName.localeCompare(b.countryName) ||
          a.providerPrice - b.providerPrice,
      );
  }

  /**
   * Prefix options with stock for one market item:
   * GET /api/v1/numbers/prefix-options?item_key=... (public SDK docs).
   * Parsed loosely; geographic enrichment happens in services/pricing.ts.
   */
  async listPrefixes(input: ListPrefixesInput): Promise<ProviderPrefix[]> {
    if (!input.providerItemRef) {
      throw new ProviderError("bad_request", 400, "icksms prefix options need a catalog item");
    }
    const data = await this.request<unknown>(
      withQuery(ENDPOINTS.prefixes, { item_key: input.providerItemRef }),
    );
    return parseProviderPrefixes(data);
  }

  /**
   * READ-ONLY diagnostic for scripts/verify-provider.mjs: a compact raw
   * sample of the market payload so a live listCatalogOffers() matching failure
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
                ` {price=${debugValue(t?.price ?? t?.unit_price)} available_count=${debugValue(t?.available_count ?? t?.stock_available ?? t?.stock)} label=${debugValue(t?.label)} min_days=${debugValue(t?.min_days)} max_days=${debugValue(t?.max_days)}}`,
            )
            .join("")
        : "price_tiers=(absent/not array)";
      lines.push(
        `    name=${debugValue(row.name)} project=${debugValue(row.project)} country=${debugValue(row.country)} ` +
          `unit_price=${debugValue(row.unit_price)} available_count=${debugValue(row.available_count ?? row.stock_available)} ${tierText}`,
      );
    }
    const firstTier = rawRows
      .map((r) => (Array.isArray(r.price_tiers) ? r.price_tiers[0] : undefined))
      .find((t) => t && typeof t === "object") as Record<string, unknown> | undefined;
    if (firstTier) lines.push(`  first price_tiers[] entry field names: ${Object.keys(firstTier).join(", ")}`);
    const offers = cheapestChoices(parsed);
    lines.push(`  normalized dynamic offers: ${offers.length} service/country pairs`);
    for (const offer of offers.slice(0, 10)) {
      lines.push(`    offer ${offer.serviceName} (${offer.countryCode}) price=${offer.unitPrice} USDT stock=${offer.stock ?? "unknown"}`);
    }
    return lines.join("\n");
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    const [first] = await this.rentNumbers({ ...input, quantity: 1 });
    if (!first) {
      throw new ProviderError("no_stock", 409, "icksms issued no number for this order");
    }
    return first;
  }

  /**
   * Rent `quantity` numbers of one exact tier in a single buy call.
   * Prefix targeting: area codes are converted to icksms prefix format
   * ("262" -> "1262"; an already-prefixed "1262" from the picker is kept).
   * min_quantity=1 lets the provider partially fulfil; the caller charges
   * only for issued numbers. Combo bundles are api.cc-only.
   */
  async rentNumbers(input: RentNumberInput): Promise<RentedNumber[]> {
    if (input.comboProviderItemRefs?.length) {
      throw new ProviderError("not_supported", 400, "Combo bundles are not supported on this server");
    }
    // Orders MUST use a price_tiers[].item_key (the outer item_key /
    // unit_price are project info only), so resolve the service + country to
    // the cheapest available tier first, then buy that tier.
    const tier = input.providerItemRef
      ? {
          itemKey: input.providerItemRef,
          unitPrice: input.expectedProviderPrice ?? 0,
          stock: null,
          validityLabel: null,
          minDays: null,
          maxDays: null,
          rowName: input.service,
          carrierLabel: null,
          numberType: "unknown" as const,
          durationLabel: null,
        }
      : findCheapestTier(await this.fetchMarketRows(), input.service, input.countryCode, input.serviceId);
    const quantity = Math.max(1, Math.min(20, Math.floor(input.quantity ?? 1)));
    const prefixes = (input.areaCodes ?? [])
      .map((a) => a.replace(/\D/g, ""))
      .filter(Boolean)
      .map((digits) => (digits.length === 3 ? `1${digits}` : digits));
    const body: Record<string, unknown> = {
      item_key: tier.itemKey,
      quantity,
      // Idempotency: a fresh id per order; same id within 180s would replay
      // the original order, reuse after 180s returns 409.
      client_request_id: generateClientRequestId(),
    };
    if (quantity > 1) body.min_quantity = 1;
    if (prefixes.length > 0) {
      body.prefixes = [...new Set(prefixes)];
      body.min_quantity = 1;
    }
    const data = await this.request<Record<string, unknown>>(ENDPOINTS.rentNumber, {
      method: "POST",
      body,
    });
    const numbers = Array.isArray(data.numbers) ? data.numbers : [];
    const orderId = data.order_id;
    const rented: RentedNumber[] = [];
    for (const entry of numbers) {
      const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      const number = pickField(item, ["number", "number_str", "phone", "phone_number"]);
      if (typeof number !== "string" && typeof number !== "number") continue;
      const numberStr = String(number);
      const ownId = pickField(item, ["order_id", "id", "activation_id"]);
      rented.push({
        // Single-number orders keep the order id (existing behaviour).
        // Multi-number orders poll by the number itself when entries share
        // one order id, so each activation reads its own SMS.
        providerActivationId:
          typeof ownId === "string" && ownId
            ? ownId
            : numbers.length <= 1 && typeof orderId === "string"
              ? orderId
              : numberStr,
        number: numberStr,
        expiresAt: asMsEpoch(item.expires_at_ts) ?? parseIsoDate(item.expires_at),
        price: null, // filled below from the order total / tier price
      });
    }
    if (rented.length === 0) {
      throw new ProviderError(
        "unavailable",
        502,
        "icksms buy response did not include an order id and phone number",
      );
    }
    // What the provider charged for this order, split per issued number.
    const chargedTotal = asNumber(pickField(data, ["charged_amount_usdt", "total_cost"]));
    const unitPrice =
      chargedTotal !== null
        ? chargedTotal / rented.length
        : (asNumber(pickField(data, ["unit_price"])) ?? (tier.unitPrice > 0 ? tier.unitPrice : null));
    for (const r of rented) r.price = unitPrice;
    return rented;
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
