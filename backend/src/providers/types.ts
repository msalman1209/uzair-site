import { ApiError } from "../utils";

/**
 * Number-provider interface — the contract every SMS/number provider must
 * implement. Adding another company later means: write one class that
 * implements this interface, register it in providers/registry.ts, add its
 * env vars — no changes to routes, the database, or the frontend.
 *
 * NOTE on money: amounts are USDT on the provider side (≈ USD 1:1) for
 * icksms. api.cc is the exception: its amounts are plain numbers with no
 * documented currency code (yuan implied) and are recorded raw — see the
 * currency caveat in providers/apicc.ts. `price` on a rented number is
 * what the PROVIDER charged us (its cost).
 * What OUR user pays is the customer price computed server-side in
 * services/pricing.ts (live provider cost converted to USD + configured
 * markup; the simulated provider synthesizes demo offers through the same
 * interface) and stored on the activation as `price`. The two are
 * deliberately separate.
 */

export interface RentNumberInput {
  /** Stable dynamic service id from the catalog, e.g. "whatsapp". */
  serviceId?: string;
  /** Display service name, e.g. "WhatsApp" (fallback matching / labels). */
  service: string;
  /** ISO/dynamic country code from the catalog, e.g. "US". */
  countryCode: string;
  /** Our server id: "real-sim" | "api" | "area-code" | "global". */
  serverId: string;
  /**
   * Exact provider item resolved server-side from the cached catalog offer
   * (icksms price-tier item_key / api.cc app id). Never sent to customers.
   * When present, rentNumber must rent this item, not re-choose another.
   */
  providerItemRef?: string;
  /** Provider cost quoted for that exact item, in provider currency. */
  expectedProviderPrice?: number;
}

export interface RentedNumber {
  /** The provider's own id for this activation (used for getSms / cancel). */
  providerActivationId: string;
  /** The real phone number, in international format when the provider gives it. */
  number: string;
  /** Provider rental expiry as a ms epoch, or null if the provider gives none. */
  expiresAt: number | null;
  /** What the provider charged (USDT for icksms; raw implied-CNY for api.cc), or null if unreported. */
  price: number | null;
}

export type ProviderSmsStatus = "waiting" | "received" | "expired" | "cancelled";

export interface ProviderSms {
  code: string | null;
  status: ProviderSmsStatus;
}

/**
 * One normalized live provider catalog offer. Services/countries are
 * provider-derived (see catalogNormalize.ts); only the cheapest in-stock
 * offer per service/country is returned by each adapter.
 * `providerPrice` is our cost in the provider's own currency and
 * `providerItemRef` identifies the exact rent item — both are server-side
 * only and must never be exposed to customers. services/pricing.ts strips
 * them from the public catalog response.
 */
export interface ProviderCatalogOffer {
  serviceId: string;
  serviceName: string;
  countryCode: string;
  countryName: string;
  /** Provider cost in `currency` (not the customer price). */
  providerPrice: number;
  currency: "USDT" | "CNY" | "USD";
  /** Available stock when the provider reports it, otherwise null. */
  stock: number | null;
  /** Exact provider rent item (server-side only). */
  providerItemRef?: string;
  validityLabel?: string | null;
  minDays?: number | null;
  maxDays?: number | null;
}

/** Backwards-compatible alias for older imports/tests. */
export type ProviderServicePrice = ProviderCatalogOffer;

export type ProviderErrorKind =
  | "auth" // 401 — bad/missing API key
  | "forbidden" // 403 — key valid but not allowed (not your resource, risk-control pause)
  | "insufficient_provider_balance" // 402 — provider account (USDT) too low
  | "no_stock" // provider has no number for this service/country right now
  | "rate_limited" // 429 — provider rate limit
  | "not_found" // 404 — activation id unknown to the provider
  | "bad_request" // 400 — bad parameters
  | "not_supported" // the provider has no such operation (e.g. icksms has no cancel)
  | "unavailable"; // network error, timeout, 5xx, unexpected payload

/**
 * Typed provider failure. Extends ApiError so Express's single error handler
 * turns it into `{ error: message }` with the right HTTP status automatically.
 * The provider's API key is NEVER included in the message.
 */
export class ProviderError extends ApiError {
  kind: ProviderErrorKind;
  /** Milliseconds to wait before retrying (from Retry-After), if the provider gave one. */
  retryAfterMs?: number;

  constructor(kind: ProviderErrorKind, status: number, message: string, retryAfterMs?: number) {
    super(status, message);
    this.kind = kind;
    if (retryAfterMs !== undefined) this.retryAfterMs = retryAfterMs;
  }
}

export interface NumberProvider {
  /** Stable id used in env vars and the DB, e.g. "simulated", "icksms". */
  readonly id: string;
  /** Human label for logs / the /api/providers/status endpoint. */
  readonly name: string;
  /** True when this provider rents REAL numbers (false = demo/simulated). */
  readonly isReal: boolean;
  /** True when the provider is usable right now (e.g. its API key is set). */
  isConfigured(): boolean;
  /** Provider account balance (USDT for icksms; raw implied-CNY for api.cc). Simulated: Infinity. */
  getBalance(): Promise<number>;
  /** Provider's service list (raw provider payload — shape varies per provider). */
  listServices(): Promise<unknown>;
  /** Provider's country list (raw provider payload). */
  listCountries(): Promise<unknown>;
  /**
   * Normalized dynamic catalog offers: provider-derived services,
   * countries, stock and cheapest in-stock provider cost per pair.
   * The simulated provider synthesizes demo offers through this same
   * interface; there is no static catalog/price list.
   */
  listCatalogOffers(): Promise<ProviderCatalogOffer[]>;
  /** Rent a number for a service/country. Throws ProviderError on failure. */
  rentNumber(input: RentNumberInput): Promise<RentedNumber>;
  /** Poll the provider for the SMS code of one of its activations. */
  getSms(providerActivationId: string): Promise<ProviderSms>;
  /**
   * Ask the provider to cancel/release the number.
   * Returns true when the provider confirms the cancellation; throws
   * ProviderError when it refuses (caller must then NOT refund our user).
   */
  cancelActivation(providerActivationId: string): Promise<boolean>;
}
