import { config } from "../config";
import type { NumberProvider, ProviderSms, RentNumberInput, RentedNumber } from "./types";
import { ProviderError, type ProviderErrorKind } from "./types";

/**
 * icksms.com provider — REGULAR CUSTOMER API (not the reseller API).
 * The reseller API is a separate product and is NOT wired here; it will be
 * added later as its own provider (see providers/registry.ts).
 *
 * What is known from icksms's logged-in API page (screenshot, 2026-12-02):
 * - API domain https://icksms.com; auth via `X-Api-Key` request header
 *   (HTTP Basic email+password is also supported, we do not use it).
 * - Endpoints live under /api/v1/...
 * - Responses are JSON: success `{"ok":true,...}`, failure
 *   `{"detail":"reason"}` + the HTTP status code.
 * - Amounts are USDT, returned as a number.
 * - Rate limit: 20 requests/second per IP (short bursts of 40 more) and up to
 *   20 concurrent connections; beyond that the API returns 429. Abnormal
 *   spending can pause ordering.
 * - Charged only when numbers are issued; failed requests are free; 402 when
 *   the provider balance is insufficient.
 * - Numbers are US T-Mobile real physical SIMs (Non-VoIP), 2–30 day rentals,
 *   SMS auto-synced to the icksms dashboard.
 *
 * What is NOT known (full API docs are behind the icksms login, not public):
 * the exact endpoint paths and parameter/field names below. Every path and
 * field name in this file is a CONVENTIONAL GUESS until it is confirmed
 * against the icksms API docs page — each one is marked VERIFY. If a path is
 * wrong the provider answers 404 (or 401); the verify script
 * (scripts/verify-provider.mjs) reports that with a hint instead of crashing.
 * The key itself is NEVER logged and NEVER returned in any API response.
 */

export const ENDPOINTS = {
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  balance: "/api/v1/balance",
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  services: "/api/v1/services",
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  countries: "/api/v1/countries",
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  rentNumber: "/api/v1/numbers",
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  getNumber: "/api/v1/numbers/:id",
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  getSms: "/api/v1/numbers/:id/sms",
  /* VERIFY against the icksms API docs page — initial value is a conventional guess */
  cancelNumber: "/api/v1/numbers/:id/cancel",
} as const;

const REQUEST_TIMEOUT_MS = 10_000;
/** Min gap between provider calls (~10/sec max — well under the 20/sec limit). */
const MIN_CALL_GAP_MS = 100;

/**
 * Map our catalog service names to the provider's service slug.
 * Exact slugs must be confirmed from the icksms docs; the rule below
 * (lowercase, spaces/punctuation -> "-") covers most names, with explicit
 * overrides where the naive slug would be wrong.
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

function pathWithId(template: string, id: string): string {
  return template.replace(":id", encodeURIComponent(id));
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
    if (status === 401 || status === 403) kind = "auth";
    else if (status === 402) kind = "insufficient_provider_balance";
    else if (status === 404) kind = "not_found";
    else if (status === 429) kind = "rate_limited";
    else if (status === 400) kind = "bad_request";
    else if (status >= 500) kind = "unavailable";
    else kind = "unavailable";
    // 404 on a rent call usually means "no number available" at this provider.
    return new ProviderError(kind, status, msg, Number.isFinite(retryAfterMs) ? retryAfterMs : undefined);
  }

  async getBalance(): Promise<number> {
    const data = await this.request<Record<string, unknown>>(ENDPOINTS.balance);
    // Field name is a guess — VERIFY: balance may be reported as `balance`, `amount` or `usdt`.
    const balance = asNumber(pickField(data, ["balance", "amount", "usdt", "available"]));
    if (balance === null) {
      throw new ProviderError("unavailable", 502, "icksms balance response had no usable balance field — check the API docs field name");
    }
    return balance;
  }

  async listServices(): Promise<unknown> {
    return this.request(ENDPOINTS.services);
  }

  async listCountries(): Promise<unknown> {
    return this.request(ENDPOINTS.countries);
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    // Body field names are guesses — VERIFY against the icksms docs page.
    // `service` uses the provider slug (see toServiceSlug); `country` is the
    // ISO code (e.g. "US"); `server` is our server id so rentals land on the
    // right icksms product (Real Sim / API Server / Area Code / Global OTP).
    const data = await this.request<Record<string, unknown>>(ENDPOINTS.rentNumber, {
      method: "POST",
      body: { service: toServiceSlug(input.service), country: input.countryCode, server: input.serverId },
    });
    const id = pickField(data, ["id", "activation_id", "number_id", "order_id"]);
    const number = pickField(data, ["number", "phone", "phone_number", "msisdn"]);
    if (typeof id !== "string" || typeof number !== "string") {
      throw new ProviderError(
        "unavailable",
        502,
        "icksms rent response did not include a number id and phone number — check the API docs field names",
      );
    }
    return {
      providerActivationId: id,
      number,
      expiresAt: asMsEpoch(pickField(data, ["expires_at", "expiresAt", "valid_until", "expires"])),
      price: asNumber(pickField(data, ["price", "cost", "amount", "charged"])),
    };
  }

  async getSms(providerActivationId: string): Promise<ProviderSms> {
    const data = await this.request<Record<string, unknown>>(pathWithId(ENDPOINTS.getSms, providerActivationId));
    // Field names are guesses — VERIFY: the code may be `code`, `sms`, `otp` or `sms_code`.
    const code = pickField(data, ["code", "sms", "otp", "sms_code", "verification_code"]);
    if (typeof code === "string" && /^\d{4,8}$/.test(code.trim())) {
      return { code: code.trim(), status: "received" };
    }
    const status = typeof data.status === "string" ? data.status.toLowerCase() : "";
    if (status.includes("expir")) return { code: null, status: "expired" };
    if (status.includes("cancel")) return { code: null, status: "cancelled" };
    if (status.includes("receiv") || status.includes("success") || status.includes("done")) {
      // Provider says done but gave no readable code — treat as waiting and let
      // the next poll surface it, rather than storing a bad code.
      return { code: null, status: "waiting" };
    }
    return { code: null, status: "waiting" };
  }

  async getNumber(providerActivationId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(pathWithId(ENDPOINTS.getNumber, providerActivationId));
  }

  async cancelActivation(providerActivationId: string): Promise<boolean> {
    const data = await this.request<Record<string, unknown>>(pathWithId(ENDPOINTS.cancelNumber, providerActivationId), {
      method: "POST",
      body: {},
    });
    // ok:true (or an explicit cancelled status) means the provider confirmed.
    if (data.ok === true) return true;
    const status = typeof data.status === "string" ? data.status.toLowerCase() : "";
    if (status.includes("cancel")) return true;
    // ok:false would already have thrown in request(); reaching here with an
    // unexpected payload means we cannot confirm the cancellation.
    throw new ProviderError("unavailable", 502, "icksms cancel response did not confirm the cancellation");
  }
}
