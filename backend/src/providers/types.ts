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

export type CardType = "first-time" | "renewal";
export type NumberType = "physical" | "virtual" | "unknown";
/** Validity selection: random provider term, or the 15-30 day bucket (+10%). */
export type ValiditySelection = "random" | "15-30";

export interface RentNumberInput {
  /** Stable dynamic service id from the catalog, e.g. "whatsapp". */
  serviceId?: string;
  /** Display service name, e.g. "WhatsApp" (fallback matching / labels). */
  service: string;
  /** ISO/dynamic country code from the catalog, e.g. "US". */
  countryCode: string;
  /** Our canonical server id: "ltr1" | "ltr2" | "str1" | "str2" | "global". */
  serverId: string;
  /**
   * Exact provider item resolved server-side from the cached catalog offer
   * (icksms price-tier item_key / api.cc app id). Never sent to customers.
   * When present, rentNumber must rent this item, not re-choose another.
   */
  providerItemRef?: string;
  /** Provider cost quoted for that exact item, in provider currency. */
  expectedProviderPrice?: number;
  /** How many numbers to rent in this call (default 1, max 20 upstream). */
  quantity?: number;
  /**
   * Area-code / prefix targeting, normalized 3-digit area codes or longer
   * provider prefixes as selected from the prefix picker. Each adapter
   * converts to its provider format (icksms prefixes:["1262"], api.cc
   * prefix:"262,414").
   */
  areaCodes?: string[];
  /** Card type for api.cc (type 1 first-time / type 3 renewal). */
  cardType?: CardType | null;
  /** Validity bucket for api.cc (expiry 0 random / 3 = 15-30 days). */
  validity?: ValiditySelection;
  /**
   * Combo bundle: exact provider item refs for every service in the bundle
   * (api.cc multi-project app_ids, one number). When set, quantity is 1 and
   * providerItemRef is the primary service's item.
   */
  comboProviderItemRefs?: string[];
  /** Combo service ids (labels / simulated provider). */
  comboServiceIds?: string[];
}

/** One provider prefix/area-code option with its stock when reported. */
export interface ProviderPrefix {
  /** Provider prefix as returned (e.g. "1262" icksms, "262" api.cc). */
  prefix: string;
  /** 3-digit NANP area code derived from the prefix, when derivable. */
  areaCode: string | null;
  city: string | null;
  state: string | null;
  zipPrefixes: string[];
  /** Stock for this prefix when the provider reports it, else null. */
  stock: number | null;
}

export interface ListPrefixesInput {
  providerItemRef?: string;
  serviceId?: string;
  service?: string;
  countryCode?: string;
  serverId?: string;
  cardType?: CardType | null;
  validity?: ValiditySelection;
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
 * One normalized live provider catalog offer variant. Services/countries
 * are provider-derived (see catalogNormalize.ts). Adapters return every
 * distinct variant (duration tier / carrier / card type / physical vs
 * virtual); services/pricing.ts scopes them per server and dedupes exact
 * variants to the cheapest.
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
  /** Carrier label from the provider row, e.g. "T-Mobile" / "Verizon". */
  carrierLabel?: string | null;
  /** Physical SIM vs virtual number, when the provider distinguishes. */
  numberType?: NumberType;
  /** Operator/category label shown to customers, e.g. api.cc category. */
  operatorLabel?: string | null;
  /** api.cc card type (type 1 / type 3); null where unsupported (icksms). */
  cardType?: CardType | null;
  /** Rental duration label for duration-tier offers, e.g. "7 days". */
  durationLabel?: string | null;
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
   * Normalized dynamic catalog offer variants: provider-derived services,
   * countries, stock, duration/carrier/card-type variants and provider
   * cost. The simulated provider synthesizes demo offers through this same
   * interface; there is no static catalog/price list.
   */
  listCatalogOffers(): Promise<ProviderCatalogOffer[]>;
  /** Rent a number for a service/country. Throws ProviderError on failure. */
  rentNumber(input: RentNumberInput): Promise<RentedNumber>;
  /**
   * Rent `quantity` numbers (or one combo number) in as few provider calls
   * as the provider supports. May return FEWER than requested when the
   * provider partially fulfils — the caller charges only for fulfilled
   * numbers and reports the partial failure honestly. Optional: providers
   * without it are looped one-by-one by the buy service.
   */
  rentNumbers?(input: RentNumberInput): Promise<RentedNumber[]>;
  /**
   * Prefix/area-code options (with stock) for one catalog item. Optional:
   * providers without prefix support omit it and the prefix endpoint
   * reports supported=false honestly.
   */
  listPrefixes?(input: ListPrefixesInput): Promise<ProviderPrefix[]>;
  /** Poll the provider for the SMS code of one of its activations. */
  getSms(providerActivationId: string): Promise<ProviderSms>;
  /**
   * Ask the provider to cancel/release the number.
   * Returns true when the provider confirms the cancellation; throws
   * ProviderError when it refuses (caller must then NOT refund our user).
   */
  cancelActivation(providerActivationId: string): Promise<boolean>;
}
