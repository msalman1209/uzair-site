import { config } from "../config";
import {
  carrierLabelFor,
  countryMatches,
  isSupportListing,
  normalizeCountry,
  normalizeService,
  numberTypeFor,
  serviceNameMatches,
  servicePopularityRank,
  toServiceSlug,
} from "./catalogNormalize";
import { parseProviderPrefixes } from "./prefixParse";
import type {
  CardType,
  ListPrefixesInput,
  NumberProvider,
  ProviderCatalogOffer,
  ProviderPrefix,
  ProviderSms,
  RentNumberInput,
  RentedNumber,
  ValiditySelection,
} from "./types";
import { ProviderError, type ProviderErrorKind } from "./types";

/**
 * api.cc provider — API v1 (15 interfaces), from the official API docs page
 * https://api.cc/user/account/apiDocs.
 *
 * What the docs say:
 * - API domain https://api.cc. Auth via the `Authorization` request header
 *   carrying the raw API token (Bearer is also accepted; we send the raw
 *   token). The token is generated/viewed at: login -> Personal Center ->
 *   API Settings -> API Token, and is permanent until reset.
 * - Every response is an envelope `{code, msg, time, data}`: code 1 =
 *   success, code 0 = failure, 401 = invalid token, 429 = rate limited.
 *   The HTTP status is usually 200 even on errors, so the body `code` MUST
 *   be checked (plus the `X-Response-Code` header for 429).
 * - CURRENCY CAVEAT: price/money are plain numbers and the docs name no
 *   currency code; the only currency mentioned anywhere is yuan in a fee
 *   example, so balance/prices are IMPLIED CNY. getBalance() returns the
 *   raw number and rentNumber() reports the app price as-is; only the
 *   customer-price calculation in services/pricing.ts converts CNY to USD,
 *   using the live FX rate (services/fx.ts; APICC_CNY_USD_RATE fallback). The admin
 *   endpoint labels the unit "CNY" with this caveat in its note. Note this
 *   differs from icksms, whose amounts are USDT — `provider_price` on an
 *   api.cc activation is therefore NOT USDT.
 * - There is no balance-only endpoint: balance is `data.money` from
 *   GET /api/v1/profile/info.
 * - Countries are "categories": GET /api/v1/app/cate (e.g. id 2 = US,
 *   id 3 = Canada). Services per category: POST /api/v1/app/list.
 *   Category names carry the number type (美国(实卡) physical /
 *   美国(虚拟卡) virtual) — LTR 1 scopes physical US, Global virtual US,
 *   other countries as-is on both. app/list `type` 1 = first-time card,
 *   type 3 = renewal card; both are fetched as offer variants.
 * - Buy: POST /api/v1/buy/create {num, app_id, type, prefix?, expiry?}.
 *   Combo bundles send multi-project app_ids for one number. Prefix
 *   targeting is a comma string; expiry bucket 0 = random, 3 = 15-30 days.
 *   Prefix options: POST /api/v1/buy/prefix {app_id, type, expiry}.
 *   The response has NO charged-amount field — the provider cost is the
 *   app `price` from app/list. Duplicate submits are rejected for
 *   ~1 minute ("do not resubmit order"), so a buy must never be blindly
 *   retried. (POST /api/v1/buy/deferred exists for async allocation; we
 *   do not use it.)
 * - SMS/code: GET https://api.cc/api/record?token=<per-number token> uses
 *   the PER-NUMBER token from the buy response, NOT the account token.
 *   `data.code` is the full SMS TEXT (the OTP is extracted by regex). The
 *   no-SMS-yet response shape is undocumented, so parsing is defensive:
 *   anything without an extractable code means "still waiting".
 * - There is NO cancel/release endpoint (same as icksms) — numbers are
 *   charged on order and cannot be cancelled or refunded by us, so
 *   cancelActivation always throws `not_supported` and the backend refunds
 *   only on provider confirmation. See backend/README.md.
 * - Renew exists (POST /api/v1/order/renewApiText / renewApis, bulk by
 *   months) but our NumberProvider interface has no renew and there is no
 *   route/UI for it — not implemented, recorded in backend/README.md.
 * - Rate limits: IP 120/60s, user/token 60/60s (exceeding = 10-minute
 *   ban), buy/create 10/60s, app/list 24/60s, order/api 40/60s. We keep a
 *   conservative ~150ms gap between calls and never burst.
 * - The token itself is NEVER logged and NEVER returned in any API
 *   response. (The per-number token is stored inside
 *   provider_activation_id — see encodeActivationId — and that column is
 *   never exposed by publicActivation.)
 */

/**
 * Real endpoints (confirmed from https://api.cc/user/account/apiDocs).
 * NOTE: there is deliberately no cancel entry — api.cc has no cancel
 * endpoint, so cancelActivation() throws `not_supported` instead of
 * calling anything.
 */
export const ENDPOINTS = {
  /** GET /api/v1/profile/info — balance is data.money (no balance-only endpoint). */
  balance: "/api/v1/profile/info",
  /** GET /api/v1/app/cate — country categories {list: [{id, name}], total}. */
  countries: "/api/v1/app/cate",
  /** POST /api/v1/app/list — services for a category {cate_id, type, name?}. */
  services: "/api/v1/app/list",
  /** POST /api/v1/buy/create — {num, app_id|app_ids, type, prefix?, expiry?}. */
  rentNumber: "/api/v1/buy/create",
  /** POST /api/v1/buy/prefix — {app_id, type, expiry} prefix stock options. */
  prefixes: "/api/v1/buy/prefix",
  /** GET /api/record?token=<per-number token> — SMS text, no account auth. */
  getSms: "/api/record",
  /** POST /api/v1/order/api — {ordernum} -> per-number records for an order. */
  getNumber: "/api/v1/order/api",
} as const;

const REQUEST_TIMEOUT_MS = 10_000;
/**
 * Min gap between provider calls. api.cc limits are per-minute (token
 * 60/60s, buy 10/60s) with a 10-minute ban for exceeding them, so stay
 * conservative: ~150ms between calls, never burst.
 */
const MIN_CALL_GAP_MS = 150;
/** app/list / buy `type` 1 = First-time Purchase Card. */
const APP_TYPE_FIRST_PURCHASE = 1;
/** app/list / buy `type` 3 = Renewal Card. */
const APP_TYPE_RENEWAL = 3;

export function appTypeForCardType(cardType: CardType | null | undefined): number {
  return cardType === "renewal" ? APP_TYPE_RENEWAL : APP_TYPE_FIRST_PURCHASE;
}

export function cardTypeForAppType(type: number): CardType {
  return type === APP_TYPE_RENEWAL ? "renewal" : "first-time";
}

/** Buy/prefix `expiry` bucket: 0 = random validity, 3 = 15-30 days. */
export function expiryBucketFor(validity: ValiditySelection | undefined): number {
  return validity === "15-30" ? 3 : 0;
}

/**
 * Activation-id encoding. getSms needs the PER-NUMBER token (for
 * /api/record) while getNumber needs the order number (for
 * /api/v1/order/api), and the Activation model has a single
 * provider_activation_id string — so both are stored as
 * `${ordernum}:${token}`, split on the FIRST colon (order numbers do not
 * contain colons; the token keeps any colons of its own). No schema change
 * was needed, and publicActivation never exposes this column, so the
 * per-number token never reaches our users.
 */
export function encodeActivationId(ordernum: string, token: string): string {
  return `${ordernum}:${token}`;
}

export function decodeActivationId(providerActivationId: string): { ordernum: string; token: string } {
  const idx = providerActivationId.indexOf(":");
  if (idx === -1) return { ordernum: providerActivationId, token: providerActivationId };
  return {
    ordernum: providerActivationId.slice(0, idx),
    token: providerActivationId.slice(idx + 1),
  };
}

/** One country category from GET /api/v1/app/cate. */
interface Category {
  id: number;
  name: string;
}

/** One app (service) from POST /api/v1/app/list. */
interface AppItem {
  id: number;
  cate_id?: number;
  name: string;
  name_en?: string;
  price: number;
  /** Inventory count. */
  num: number;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

/** Pick the first present field (by name) from a loosely-shaped payload. */
function pickField(obj: Record<string, unknown>, names: string[]): unknown {
  for (const n of names) {
    const v = obj[n];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

/**
 * Parse an api.cc expiry (buy `end_time`) to a ms epoch. The docs do not
 * pin the format, so accept epoch seconds/ms, numeric strings, and date
 * strings ("2026-12-25 12:00:00" or ISO). Date strings carry no timezone;
 * they are parsed as server-local time, which only affects the stored
 * provider_expires_at display value, never the 20-minute code window.
 */
function parseExpiry(v: unknown): number | null {
  const n = asNumber(v);
  if (n !== null) return n < 1e12 ? n * 1000 : n;
  if (typeof v === "string" && v.trim()) {
    const ms = Date.parse(v.trim().replace(" ", "T"));
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

/** Dynamic country identity for an api.cc category name. */
function countryForCategoryName(name: string) {
  return normalizeCountry(name);
}

/**
 * Customer-facing operator label for a category: the category type for
 * physical/virtual categories ("United States (physical)"), otherwise the
 * country name. A Latin category name with extra operator words is kept
 * as the provider wrote it. Never invent an operator.
 */
function operatorLabelForCategory(categoryName: string): string | null {
  const country = countryForCategoryName(categoryName);
  const numberType = numberTypeFor(categoryName);
  const carrier = carrierLabelFor(categoryName);
  if (carrier) return carrier;
  if (country && numberType !== "unknown") return `${country.name} (${numberType})`;
  if (/[a-z]/i.test(categoryName) && categoryName.trim().length > 2) return categoryName.trim();
  return country?.name ?? null;
}
function isoCodeForCategoryName(name: string): string | null {
  return countryForCategoryName(name)?.code ?? null;
}

function parseCategories(data: unknown): Category[] {
  const list = Array.isArray(asRecord(data).list) ? (asRecord(data).list as unknown[]) : [];
  const categories: Category[] = [];
  for (const item of list) {
    const o = asRecord(item);
    const id = asNumber(o.id);
    if (id === null || typeof o.name !== "string" || !o.name.trim()) continue;
    categories.push({ id, name: o.name.trim() });
  }
  return categories;
}

function parseApps(data: unknown): AppItem[] {
  const list = Array.isArray(asRecord(data).list) ? (asRecord(data).list as unknown[]) : [];
  const apps: AppItem[] = [];
  for (const item of list) {
    const o = asRecord(item);
    const id = asNumber(o.id);
    const price = asNumber(o.price);
    if (id === null || price === null || typeof o.name !== "string" || !o.name.trim()) continue;
    apps.push({
      id,
      cate_id: asNumber(o.cate_id) ?? undefined,
      name: o.name.trim(),
      name_en: typeof o.name_en === "string" && o.name_en.trim() ? o.name_en.trim() : undefined,
      price,
      num: asNumber(o.num) ?? 0,
    });
  }
  return apps;
}

/**
 * Extract a 4–8 digit OTP from the SMS text returned by /api/record
 * (`data.code` is the full message text, not just the code; the json3
 * format puts it in `data.sms` — both are checked).
 */
function extractOtp(data: Record<string, unknown>): string | null {
  const text = pickField(data, ["code", "sms", "message", "text", "content"]);
  if (typeof text === "number") {
    const s = String(text).trim();
    return /^\d{4,8}$/.test(s) ? s : null;
  }
  if (typeof text !== "string" || !text.trim()) return null;
  const trimmed = text.trim();
  if (/^\d{4,8}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/\b(\d{4,8})\b/);
  return m ? m[1] : null;
}

/** Truncate a value for debug-sample output (never used for keys/tokens). */
function debugValue(v: unknown): string {
  if (v === undefined) return "(absent)";
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? String(v);
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

export class ApiCcProvider implements NumberProvider {
  readonly id = "apicc";
  readonly name = "api.cc";
  readonly isReal = true;

  private readonly baseUrl: string;
  private readonly apiKey: string;
  /** In-process throttle: last call start time, chained so concurrent callers queue. */
  private lastCallAt = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(baseUrl = config.apiccBaseUrl, apiKey = config.apiccApiKey) {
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
   * One raw HTTP call with throttle + timeout + browser User-Agent
   * (api.cc is behind Cloudflare, which blocks non-browser user-agents).
   * Returns the Response plus its decoded JSON body (null if not JSON).
   * Throws ProviderError only on network failure / timeout.
   */
  private async rawFetch(
    path: string,
    opts: { method?: string; body?: unknown; accountAuth: boolean },
  ): Promise<{ res: Response; payload: unknown }> {
    await this.throttle();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      };
      if (opts.accountAuth) {
        // Auth: Authorization header with the raw API token (Bearer also
        // works). The token is sent only in this header, never logged.
        headers["Authorization"] = this.apiKey;
      }
      res = await fetch(`${this.baseUrl}${path}`, {
        method: opts.method || "GET",
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "AbortError";
      throw new ProviderError(
        "unavailable",
        502,
        timedOut ? "api.cc request timed out (10s)" : "Could not reach api.cc (network error)",
      );
    } finally {
      clearTimeout(timer);
    }
    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      // Non-JSON body: callers treat by status/envelope alone.
    }
    return { res, payload };
  }

  /**
   * One account-authenticated provider call. Returns the envelope's `data`
   * on code 1. The HTTP status is usually 200 even on errors, so success
   * requires BOTH an HTTP 2xx and body code 1; everything else throws a
   * typed ProviderError. Never logs or returns the token.
   */
  private async request<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new ProviderError("auth", 401, "api.cc API token is not configured (set APICC_API_KEY in backend/.env)");
    }
    const { res, payload } = await this.rawFetch(path, { ...opts, accountAuth: true });
    const envelope = asRecord(payload);
    const bodyCode = asNumber(envelope.code);
    if (res.ok && bodyCode === 1) {
      return envelope.data as T;
    }
    throw this.toProviderError(res, envelope);
  }

  private toProviderError(res: Response, envelope: Record<string, unknown>): ProviderError {
    const bodyCode = asNumber(envelope.code);
    const msg = typeof envelope.msg === "string" && envelope.msg.trim() ? envelope.msg.trim() : "";
    const data = asRecord(envelope.data);
    const headerCode = res.headers.get("x-response-code");

    // Rate limiting can arrive as body code 429, HTTP 429, or only in the
    // X-Response-Code header. Honour data.retry_after (assumed seconds;
    // a value over an hour is taken as already-milliseconds) and the
    // standard Retry-After header.
    if (bodyCode === 429 || res.status === 429 || headerCode === "429") {
      let retryAfterMs: number | undefined;
      const retryAfter = asNumber(data.retry_after);
      if (retryAfter !== null && retryAfter > 0) {
        retryAfterMs = retryAfter > 3600 ? retryAfter : retryAfter * 1000;
      } else {
        const header = res.headers.get("retry-after");
        const headerSeconds = header ? Number(header) : NaN;
        if (Number.isFinite(headerSeconds) && headerSeconds > 0) retryAfterMs = headerSeconds * 1000;
      }
      return new ProviderError("rate_limited", 429, msg || "api.cc rate limit hit — wait before retrying", retryAfterMs);
    }

    if (bodyCode === 401 || res.status === 401) {
      return new ProviderError("auth", 401, msg || "api.cc rejected the API token (invalid token)");
    }
    if (res.status === 403) return new ProviderError("forbidden", 403, msg || "api.cc refused the request (403)");
    if (res.status === 404) return new ProviderError("not_found", 404, msg || "api.cc resource not found (404)");
    if (res.status >= 500) return new ProviderError("unavailable", 502, msg || `api.cc request failed (HTTP ${res.status})`);

    // Body code 0 (usually with HTTP 200): classify by the message.
    const lower = msg.toLowerCase();
    let kind: ProviderErrorKind;
    let status: number;
    if (/stock|inventory|库存|售罄|sold out/.test(lower)) {
      kind = "no_stock";
      status = 409;
    } else if (/balance|余额|insufficient/.test(lower)) {
      kind = "insufficient_provider_balance";
      status = 402;
    } else if (/resubmit|duplicate|重复/.test(lower)) {
      // ~1-minute duplicate-submit protection on buy/create. Surfaced as
      // rate_limited so the user is told to wait and retry.
      return new ProviderError("rate_limited", 429, msg || "api.cc duplicate-submit protection — wait a minute", 60_000);
    } else if (/empty|invalid|parameter|param|required|不能为空|参数/.test(lower)) {
      kind = "bad_request";
      status = 400;
    } else {
      kind = "unavailable";
      status = 502;
    }
    return new ProviderError(kind, status, msg || `api.cc request failed (code ${bodyCode ?? "?"}, HTTP ${res.status})`);
  }

  private async fetchCategories(): Promise<Category[]> {
    const data = await this.request<unknown>(ENDPOINTS.countries);
    return parseCategories(data);
  }

  private async fetchApps(cateId: number, type: number = APP_TYPE_FIRST_PURCHASE, name?: string): Promise<AppItem[]> {
    const body: Record<string, unknown> = { cate_id: cateId, type };
    if (name) body.name = name;
    const data = await this.request<unknown>(ENDPOINTS.services, { method: "POST", body });
    return parseApps(data);
  }

  /**
   * Account balance. There is no balance-only endpoint — it is `data.money`
   * from GET /api/v1/profile/info. CURRENCY: plain number, implied CNY
   * (see the header caveat); returned raw, never converted.
   */
  async getBalance(): Promise<number> {
    const data = asRecord(await this.request<unknown>(ENDPOINTS.balance));
    const balance = asNumber(pickField(data, ["money", "balance"]));
    if (balance === null) {
      throw new ProviderError("unavailable", 502, "api.cc profile response had no usable money field");
    }
    return balance;
  }

  /** Dynamic country categories mapped to stable country identities. */
  async listCountries(): Promise<unknown> {
    const categories = await this.fetchCategories();
    const byCode = new Map<string, { code: string; name: string }>();
    for (const category of categories) {
      const country = countryForCategoryName(category.name);
      if (country) byCode.set(country.code, country);
    }
    return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Dynamic services derived from live catalog offers. */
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

  /**
   * Dynamic catalog offer variants for services/pricing.ts: every api.cc
   * category and app, for BOTH card types (type 1 first-time, type 3
   * renewal), normalized (Chinese categories, name_en first, Chinese
   * suffixes/notes stripped). Category physical/virtual type and operator
   * label ride on each offer; pricing scopes LTR 1 (physical US + other
   * countries) vs Global (virtual US + other countries) and dedupes exact
   * variants to the cheapest. Prices are implied CNY; pricing converts
   * with the live FX rate. Support/price-issue listings are excluded.
   * Calls per refresh: 1 category list + 2 app lists per category
   * (app/list limit 24/60s; the catalog cache is ~5 minutes).
   */
  async listCatalogOffers(): Promise<ProviderCatalogOffer[]> {
    const categories = await this.fetchCategories();
    const offers: ProviderCatalogOffer[] = [];
    for (const category of categories) {
      const country = countryForCategoryName(category.name);
      if (!country) continue;
      const numberType = numberTypeFor(category.name);
      const operatorLabel = operatorLabelForCategory(category.name);
      const carrierLabel = carrierLabelFor(category.name);
      for (const type of [APP_TYPE_FIRST_PURCHASE, APP_TYPE_RENEWAL]) {
        const apps = await this.fetchApps(category.id, type);
        for (const app of apps) {
          if (app.num <= 0 || !Number.isFinite(app.price) || app.price <= 0) continue;
          if (isSupportListing(app.name) || isSupportListing(app.name_en)) continue;
          const service = normalizeService(app.name, app.name_en);
          if (!service) continue;
          offers.push({
            serviceId: service.id,
            serviceName: service.name,
            countryCode: country.code,
            countryName: country.name,
            providerPrice: app.price,
            currency: "CNY",
            stock: app.num,
            providerItemRef: String(app.id),
            validityLabel: null,
            minDays: null,
            maxDays: null,
            carrierLabel,
            numberType,
            operatorLabel,
            cardType: cardTypeForAppType(type),
            durationLabel: null,
          });
        }
      }
    }
    return offers.sort(
      (a, b) =>
        servicePopularityRank(a.serviceId) - servicePopularityRank(b.serviceId) ||
        (b.stock ?? -1) - (a.stock ?? -1) ||
        a.serviceName.localeCompare(b.serviceName) ||
        a.countryName.localeCompare(b.countryName) ||
        a.providerPrice - b.providerPrice,
    );
  }

  /**
   * Prefix options with stock for one app:
   * POST /api/v1/buy/prefix {app_id, type, expiry}. Parsed loosely;
   * geographic enrichment happens in services/pricing.ts.
   */
  async listPrefixes(input: ListPrefixesInput): Promise<ProviderPrefix[]> {
    const appId = Number(input.providerItemRef);
    if (!Number.isFinite(appId)) {
      throw new ProviderError("bad_request", 400, "api.cc prefix options need a catalog item");
    }
    const data = await this.request<unknown>(ENDPOINTS.prefixes, {
      method: "POST",
      body: {
        app_id: appId,
        type: appTypeForCardType(input.cardType),
        expiry: expiryBucketFor(input.validity),
      },
    });
    return parseProviderPrefixes(data);
  }

  /**
   * READ-ONLY diagnostic for scripts/verify-provider.mjs: a compact raw
   * sample of the category/app payloads so a live listCatalogOffers() matching
   * failure (0 priced combos despite a working token) can be diagnosed —
   * e.g. category names in Chinese that map to no catalog country, or app
   * names that match no catalog service. Prints ids/names/prices/stock
   * only — never the account token, never the full payload. Inspects the
   * RAW envelope data, not just parseCategories()/parseApps() output,
   * because the parsers themselves may be dropping everything.
   */
  async debugPriceSample(): Promise<string> {
    const lines: string[] = [];
    const cateData = await this.request<unknown>(ENDPOINTS.countries);
    const cateObj = asRecord(cateData);
    lines.push(`app/cate data keys: ${Object.keys(cateObj).join(", ") || "(none)"}`);
    const rawCats = Array.isArray(cateObj.list) ? (cateObj.list as unknown[]) : [];
    lines.push(
      `categories: ${rawCats.length} raw in data.list, ${parseCategories(cateData).length} survive parseCategories() (needs numeric id + string name)`,
    );
    const categories = parseCategories(cateData);
    for (const item of rawCats) {
      const o = asRecord(item);
      const name = typeof o.name === "string" ? o.name : "";
      const mapped = name ? isoCodeForCategoryName(name) : null;
      lines.push(`  category id=${debugValue(o.id)} name=${debugValue(o.name)} -> dynamic country: ${mapped ?? "(no match)"}`);
    }
    const mappedCats = categories.filter((c) => isoCodeForCategoryName(c.name));
    lines.push(
      mappedCats.length > 0
        ? `category mapping: ${mappedCats.map((c) => `${c.name} -> ${isoCodeForCategoryName(c.name)}`).join(", ")}`
        : "category mapping: NONE of the categories map to a dynamic country — listCatalogOffers() therefore lists no apps at all",
    );
    // Sample apps from up to 3 categories: mapped ones first, else the first.
    const sampleCats = (mappedCats.length > 0 ? mappedCats : categories).slice(0, 3);
    for (const category of sampleCats) {
      const body: Record<string, unknown> = { cate_id: category.id, type: APP_TYPE_FIRST_PURCHASE };
      const appData = await this.request<unknown>(ENDPOINTS.services, { method: "POST", body });
      const appObj = asRecord(appData);
      const rawApps = Array.isArray(appObj.list) ? (appObj.list as unknown[]) : [];
      lines.push(
        `apps for category id=${category.id} (${category.name}): data keys ${Object.keys(appObj).join(", ") || "(none)"}; ` +
          `${rawApps.length} raw in data.list, ${parseApps(appData).length} survive parseApps() (needs numeric id + price + string name)`,
      );
      if (rawApps.length > 0) {
        lines.push(`  first app field names: ${Object.keys(asRecord(rawApps[0])).join(", ")}`);
      }
      for (const item of rawApps.slice(0, 10)) {
        const o = asRecord(item);
        const normalized = normalizeService(
          typeof o.name === "string" ? o.name : null,
          typeof o.name_en === "string" ? o.name_en : null,
        );
        lines.push(
          `    app id=${debugValue(o.id)} name=${debugValue(o.name)} name_en=${debugValue(o.name_en)} ` +
            `normalized=${normalized ? `${normalized.name} (${normalized.id})` : "(excluded)"} price=${debugValue(o.price)} num=${debugValue(o.num)}`,
        );
      }
    }
    if (sampleCats.length === 0) lines.push("apps: no categories to sample");
    return lines.join("\n");
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    const [first] = await this.rentNumbers({ ...input, quantity: 1 });
    if (!first) {
      throw new ProviderError("no_stock", 409, "api.cc issued no number for this order");
    }
    return first;
  }

  /**
   * Rent `quantity` numbers of one exact app (or one combo number for
   * multi-project app_ids) in a single buy/create call. Card type maps to
   * `type` (1 first-time / 3 renewal), validity to the `expiry` bucket
   * (0 random / 3 = 15-30 days), area-code targeting to the comma-string
   * `prefix`. May return fewer than `num` when partially fulfilled; the
   * caller charges only for issued numbers.
   */
  async rentNumbers(input: RentNumberInput): Promise<RentedNumber[]> {
    const type = appTypeForCardType(input.cardType);
    const comboRefs = (input.comboProviderItemRefs ?? []).filter(Boolean);
    let appPrice: number | null = input.expectedProviderPrice ?? null;
    const body: Record<string, unknown> = {
      num: comboRefs.length ? 1 : Math.max(1, Math.min(20, Math.floor(input.quantity ?? 1))),
      type,
      expiry: expiryBucketFor(input.validity),
    };

    if (comboRefs.length) {
      const appIds = comboRefs.map((ref) => Number(ref));
      if (appIds.some((id) => !Number.isFinite(id))) {
        throw new ProviderError("bad_request", 400, "Invalid api.cc combo item reference");
      }
      body.app_ids = appIds;
    } else if (input.providerItemRef) {
      // Exact item quoted from the cached dynamic catalog.
      const appId = Number(input.providerItemRef);
      if (!Number.isFinite(appId)) {
        throw new ProviderError("bad_request", 400, "Invalid api.cc catalog item reference");
      }
      body.app_id = appId;
    } else {
      // Resolve across every category for the country (e.g. US physical
      // and virtual), using the same normalization as catalog pricing.
      const categories = await this.fetchCategories();
      const matchingCategories = categories.filter((c) => countryMatches(c.name, input.countryCode));
      if (matchingCategories.length === 0) {
        throw new ProviderError("no_stock", 409, `api.cc has no ${input.service} numbers for ${input.countryCode} right now`);
      }
      const wantedId = input.serviceId || toServiceSlug(input.service);
      const candidates: AppItem[] = [];
      for (const category of matchingCategories) {
        const apps = await this.fetchApps(category.id, type);
        candidates.push(
          ...apps.filter(
            (a) =>
              a.num > 0 &&
              !isSupportListing(a.name) &&
              !isSupportListing(a.name_en) &&
              serviceNameMatches(a.name, a.name_en, wantedId),
          ),
        );
      }
      if (candidates.length === 0) {
        throw new ProviderError("no_stock", 409, `api.cc has no ${input.service} numbers for ${input.countryCode} right now`);
      }
      candidates.sort((a, b) => a.price - b.price);
      body.app_id = candidates[0].id;
      appPrice = candidates[0].price;
    }

    const prefixes = [...new Set((input.areaCodes ?? []).map((a) => a.replace(/\D/g, "")).filter(Boolean))];
    if (prefixes.length > 0) body.prefix = prefixes.join(",");

    // Buy. NOTE: buy/create has ~1-minute duplicate-submit protection and
    // no idempotency key, so this call is never retried automatically — a
    // failure surfaces to the caller as-is.
    const data = asRecord(
      await this.request<unknown>(ENDPOINTS.rentNumber, { method: "POST", body }),
    );
    const list = Array.isArray(data.list) ? data.list : [];
    const ordernum = pickField(data, ["ordernum", "order_num", "orderNo"]);
    const rented: RentedNumber[] = [];
    for (const entry of list) {
      const item = asRecord(entry);
      const tel = pickField(item, ["tel", "number", "phone"]);
      const token = pickField(item, ["token"]);
      if (
        (typeof ordernum !== "string" && typeof ordernum !== "number") ||
        (typeof tel !== "string" && typeof tel !== "number") ||
        typeof token !== "string" ||
        !token
      ) {
        continue;
      }
      rented.push({
        providerActivationId: encodeActivationId(String(ordernum), token),
        number: String(tel),
        expiresAt: parseExpiry(item.end_time),
        // No charged-amount field in the buy response: the provider cost
        // is the quoted app price from app/list (implied CNY — see
        // header). For a combo this is the summed bundle cost.
        price: appPrice,
      });
    }
    if (rented.length === 0) {
      throw new ProviderError(
        "unavailable",
        502,
        "api.cc buy response did not include an order number, phone number and token",
      );
    }
    return rented;
  }

  async getSms(providerActivationId: string): Promise<ProviderSms> {
    // /api/record authenticates with the PER-NUMBER token only — the
    // account Authorization token is deliberately not sent. The
    // no-SMS-yet shape is undocumented, so anything without an extractable
    // OTP (including a code-0 envelope) means "still waiting"; only
    // network/timeout/5xx failures throw, and the caller retries on the
    // next read. Our own 20-minute window bounds the wait.
    const { token } = decodeActivationId(providerActivationId);
    const { res, payload } = await this.rawFetch(`${ENDPOINTS.getSms}?token=${encodeURIComponent(token)}`, {
      accountAuth: false,
    });
    if (res.status >= 500) {
      throw new ProviderError("unavailable", 502, `api.cc SMS record check failed (HTTP ${res.status})`);
    }
    const envelope = asRecord(payload);
    if (asNumber(envelope.code) !== 1) {
      return { code: null, status: "waiting" };
    }
    const code = extractOtp(asRecord(envelope.data));
    if (code) return { code, status: "received" };
    return { code: null, status: "waiting" };
  }

  /**
   * Number details for one order, via POST /api/v1/order/api (the record
   * matching our per-number token is picked out of the order's list).
   * Record status: 0 = in use, 2 = expired.
   */
  async getNumber(providerActivationId: string): Promise<Record<string, unknown>> {
    const { ordernum, token } = decodeActivationId(providerActivationId);
    const data = asRecord(
      await this.request<unknown>(ENDPOINTS.getNumber, { method: "POST", body: { ordernum } }),
    );
    const list = Array.isArray(data.list) ? data.list : [];
    const records = list.map((item) => asRecord(item));
    const found = records.find((r) => r.token === token) ?? records[0];
    if (!found) {
      throw new ProviderError("not_found", 404, `api.cc has no number for order ${ordernum}`);
    }
    return found;
  }

  async cancelActivation(_providerActivationId: string): Promise<boolean> {
    // api.cc has NO cancel/release endpoint (confirmed on the API docs
    // page). Numbers are charged on order and cannot be cancelled or
    // refunded, so there is nothing to call here. The backend refunds only
    // on provider confirmation, so the caller surfaces this message and
    // gives no refund. See backend/README.md ("No cancellation on api.cc").
    throw new ProviderError(
      "not_supported",
      400,
      "api.cc numbers cannot be cancelled or refunded — api.cc has no cancel endpoint and charges on order",
    );
  }
}
