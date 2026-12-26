import crypto from "node:crypto";
import { config } from "../config";
import {
  PURCHASABLE_SERVER_IDS,
  SERVERS,
  canonicalServerId,
  serverById,
  type PurchasableServerId,
  type Server,
  type ServerId,
} from "../servers";
import { providerForServer } from "../providers/registry";
import { servicePopularityRank, toServiceSlug } from "../providers/catalogNormalize";
import type {
  CardType,
  NumberProvider,
  ProviderCatalogOffer,
  ProviderPrefix,
  ValiditySelection,
} from "../providers/types";
import { areaCodeInfo, deriveAreaCode } from "../data/usAreaCodes";
import { ApiError, round2 } from "../utils";
import { apiccFx, type FxRate } from "./fx";
import {
  customerPriceForProviderPrice as customerPriceForProviderPriceMath,
  customerPriceFromUsd as customerPriceFromUsdMath,
  providerPriceToUsd as providerPriceToUsdMath,
  MIN_CUSTOMER_PRICE_USD,
} from "./pricingMath";

export { MIN_CUSTOMER_PRICE_USD };

/**
 * Dynamic catalog + live customer pricing (nextpva parity Phase 1).
 *
 * Services, countries, stock and prices all come from each server's
 * provider through listCatalogOffers(), which returns every offer VARIANT
 * (duration tier / carrier / card type / physical vs virtual). Each server
 * is a scope over its provider's variants:
 *   ltr1   api.cc physical US + other api.cc countries as-is
 *   ltr2   icksms, all provider countries kept, virtual excluded
 *   str1   icksms USA T-Mobile rows
 *   str2   icksms USA Verizon rows
 *   global api.cc virtual US + other api.cc countries
 *   all-in-one  merged offers from the five servers, badged by
 *               serverId/serverName on every offer
 * Exact variants are deduped to the cheapest; distinct variants are all
 * retained with a stable public offerId.
 *
 * Customer price = provider cost converted to USD + PRICE_MARKUP_PERCENT
 * (default 20), rounded to cents with a $0.10 minimum:
 *   icksms:  max($0.10, round2(provider USDT × 1.20))
 *   api.cc:  max($0.10, round2(provider CNY × live FX × 1.20))
 * The CNY->USD rate is live (services/fx.ts, ~6h cache, stale-on-error,
 * env fallback) and is applied at quote/catalog time, never baked into
 * the provider-offer cache, so catalog and buy always use the current
 * rate. Regular users never see the rate or provider cost.
 *
 * Surcharges (shown = charged): validity 15-30 days +10% on LTR 1 (and
 * All-in-One LTR 1 offers/combos); STR state targeting +20% and custom
 * area codes +20%, stacking when both are selected.
 *
 * Provider offers are cached per provider for ~5 minutes with
 * single-flight de-duplication (api.cc app/list is limited to 24/60s per
 * token; icksms to 20/s), so page loads never call a provider directly.
 * Catalog and buy read the same cached offers, and buy rents the exact
 * provider item reference resolved server-side from the quoted offer.
 *
 * Honest states — never a fake/static price:
 * - Simulated provider: synthesized demo offers, labelled source=simulated.
 * - Real provider not configured: server unavailable, provider not called.
 * - Configured provider fetch fails: last good cache (stale), or with no
 *   cache the server is unavailable and buys are blocked (503).
 * - No in-stock offer for service/country: buy blocked (409).
 *
 * Provider cost, currency, markup, FX rate and provider item references
 * are operator/server-side only and are stripped from public responses.
 */

export const PRICING_CACHE_TTL_MS = 5 * 60 * 1000;
export const PRICING_FAILURE_COOLDOWN_MS = 60 * 1000;
export const MAX_QUANTITY = 20;
export const VALIDITY_SURCHARGE_PERCENT = 10;
export const STR_TARGETING_SURCHARGE_PERCENT = 20;

export type PricingSource = "live" | "simulated" | "unavailable";

/** Internal priced offer (includes server-side-only cost/item reference). */
export interface PricedOffer extends ProviderCatalogOffer {
  customerPrice: number;
  serverId: PurchasableServerId;
  serverName: string;
  offerId: string;
}

/** Public offer: customer price/stock/variant labels only, no cost/markup/item ref. */
export interface PublicCatalogOffer {
  offerId: string;
  serverId: PurchasableServerId;
  serverName: string;
  serviceId: string;
  serviceName: string;
  countryCode: string;
  countryName: string;
  price: number;
  stock: number | null;
  validityLabel: string | null;
  minDays: number | null;
  maxDays: number | null;
  carrierLabel: string | null;
  numberType: "physical" | "virtual" | "unknown";
  operatorLabel: string | null;
  cardType: CardType | null;
  durationLabel: string | null;
}

export interface ServerCapabilities {
  quantityMax: number;
  cardTypes: CardType[];
  validityOptions: { id: ValiditySelection; label: string; surchargePercent: number }[];
  areaCodePicker: boolean;
  combo: boolean;
  orderTypes: string[];
  operatorPicker: boolean;
  countryPicker: boolean;
  durationPicker: boolean;
  targeting: boolean;
  targetingSurcharges: { statePercent: number; areaCodesPercent: number };
}

export interface ServerPricing {
  serverId: ServerId;
  providerId: string;
  source: PricingSource;
  available: boolean;
  stale: boolean;
  updatedAt: number | null;
  offers: PricedOffer[];
  capabilities: ServerCapabilities;
  /** CNY->USD rate applied to these offers (server-side only). */
  fxRate: number;
}

interface CacheEntry {
  fetchedAt: number;
  /** Raw provider variants, deduped exact-variant cheapest, unpriced. */
  variants: ProviderCatalogOffer[];
}

interface ProviderCacheState {
  entry: CacheEntry | null;
  inflight: Promise<CacheEntry> | null;
  lastFailureAt: number | null;
}

export interface PricingOptions {
  markupPercent?: number;
  /** Fixed env FX rate override (tests); disables live FX unless fx is set. */
  apiccCnyUsdRate?: number;
  ttlMs?: number;
  failureCooldownMs?: number;
  now?: () => number;
  providerForServer?: (serverId: string) => NumberProvider;
  fx?: { getRate(): Promise<FxRate> };
}

export function providerPriceToUsd(
  providerPrice: number,
  currency: ProviderCatalogOffer["currency"],
  apiccCnyUsdRate: number = config.apiccCnyUsdRate,
): number {
  return providerPriceToUsdMath(providerPrice, currency, apiccCnyUsdRate);
}

export function customerPriceFromUsd(
  providerPriceUsd: number,
  markupPercent: number = config.priceMarkupPercent,
): number {
  return customerPriceFromUsdMath(providerPriceUsd, markupPercent);
}

export function customerPriceForProviderPrice(
  entry: Pick<ProviderCatalogOffer, "providerPrice" | "currency">,
  markupPercent: number = config.priceMarkupPercent,
  apiccCnyUsdRate: number = config.apiccCnyUsdRate,
): number {
  return customerPriceForProviderPriceMath(entry, markupPercent, apiccCnyUsdRate);
}

/** Normalize a buy validity selection; null when unrecognized. */
export function normalizeValidity(value: unknown): ValiditySelection | null {
  if (value === undefined || value === null || value === "") return "random";
  if (typeof value === "number") return value >= 15 ? "15-30" : "random";
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (["random", "any", "default"].includes(v)) return "random";
  if (["15-30", "15_30", ">15", "15+", "long", "15-30 days", "over-15"].includes(v)) return "15-30";
  return null;
}

/** Normalize a buy card-type selection; undefined = not selected, null = invalid. */
export function normalizeCardType(value: unknown): CardType | undefined | null {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (["first-time", "first", "first-purchase", "new"].includes(v)) return "first-time";
  if (["renewal", "renew", "second-hand", "used"].includes(v)) return "renewal";
  return null;
}

/** Normalize area-code/prefix targeting input to digit strings. */
export function normalizeAreaCodes(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value];
  const out: string[] = [];
  for (const item of raw) {
    for (const part of String(item).split(",")) {
      const digits = part.replace(/\D/g, "");
      if (digits.length >= 3 && digits.length <= 7 && !out.includes(digits)) out.push(digits);
    }
  }
  return out;
}

function variantKey(offer: ProviderCatalogOffer): string {
  return [
    offer.serviceId,
    offer.countryCode.toUpperCase(),
    offer.numberType ?? "unknown",
    (offer.carrierLabel ?? "").toLowerCase(),
    (offer.operatorLabel ?? "").toLowerCase(),
    offer.cardType ?? "",
    offer.durationLabel ?? "",
    offer.minDays ?? "",
    offer.maxDays ?? "",
    offer.validityLabel ?? "",
  ].join("|");
}

export function offerIdFor(serverId: string, offer: ProviderCatalogOffer): string {
  const hash = crypto.createHash("sha256").update(`${serverId}|${variantKey(offer)}`).digest("hex").slice(0, 16);
  return `${serverId}-${hash}`;
}

/**
 * Server scope over provider variants. Card-type gate: api.cc/simulated
 * card variants belong to LTR 1/Global; icksms/simulated duration/carrier
 * variants (cardType null) belong to LTR 2/STR. A manually overridden
 * provider still scopes by the same metadata (e.g. icksms on LTR 1 shows
 * physical US + other countries, with no card picker).
 */
export function offerInServerScope(
  serverId: PurchasableServerId,
  providerId: string,
  offer: ProviderCatalogOffer,
): boolean {
  const isUs = offer.countryCode.toUpperCase() === "US";
  const numberType = offer.numberType ?? "unknown";
  const carrier = (offer.carrierLabel ?? "").toLowerCase();
  switch (serverId) {
    case "ltr1":
      if (isUs && numberType !== "physical") return false;
      if ((providerId === "apicc" || providerId === "simulated") && !offer.cardType) return false;
      return true;
    case "global":
      if (isUs && numberType !== "virtual") return false;
      if ((providerId === "apicc" || providerId === "simulated") && !offer.cardType) return false;
      return true;
    case "ltr2":
      if (numberType === "virtual") return false;
      if ((providerId === "icksms" || providerId === "simulated") && offer.cardType) return false;
      return true;
    case "str1":
      if (!isUs || !carrier.includes("t-mobile")) return false;
      if ((providerId === "icksms" || providerId === "simulated") && offer.cardType) return false;
      return true;
    case "str2":
      if (!isUs || !carrier.includes("verizon")) return false;
      if ((providerId === "icksms" || providerId === "simulated") && offer.cardType) return false;
      return true;
  }
}

function capabilitiesFor(
  serverId: ServerId,
  providerId: string,
  offers: PricedOffer[],
  available: boolean,
  ltr1ComboSupported = false,
): ServerCapabilities {
  const cardTypes = [...new Set(offers.map((o) => o.cardType).filter((c): c is CardType => Boolean(c)))];
  const combo =
    available &&
    ((serverId === "ltr1" && (providerId === "apicc" || providerId === "simulated")) ||
      (serverId === "all-in-one" && ltr1ComboSupported));
  const validitySupported =
    available &&
    (serverId === "ltr1"
      ? providerId === "apicc" || providerId === "simulated"
      : serverId === "all-in-one" && ltr1ComboSupported);
  const targeting = serverId === "str1" || serverId === "str2" || serverId === "all-in-one";
  return {
    quantityMax: MAX_QUANTITY,
    cardTypes: available ? cardTypes : [],
    validityOptions: validitySupported
      ? [
          { id: "random", label: "Random", surchargePercent: 0 },
          { id: "15-30", label: "15-30 days", surchargePercent: VALIDITY_SURCHARGE_PERCENT },
        ]
      : [],
    areaCodePicker: available && providerId !== "",
    combo,
    orderTypes:
      serverId === "str2"
        ? ["single", "multiple", "specific"]
        : combo
          ? ["single", "combo"]
          : ["single"],
    operatorPicker:
      available &&
      (serverId === "global" || serverId === "all-in-one") &&
      offers.some((o) => o.operatorLabel),
    countryPicker: serverId !== "str1" && serverId !== "str2",
    durationPicker: available && serverId === "ltr2" && offers.some((o) => o.durationLabel),
    targeting,
    targetingSurcharges: targeting
      ? { statePercent: STR_TARGETING_SURCHARGE_PERCENT, areaCodesPercent: STR_TARGETING_SURCHARGE_PERCENT }
      : { statePercent: 0, areaCodesPercent: 0 },
  };
}

/** Surcharge percent for one quoted offer (validity + STR targeting). */
export function surchargePercentFor(input: {
  serverId: PurchasableServerId;
  validity?: ValiditySelection;
  areaCodes?: string[];
  state?: string | null;
}): number {
  let percent = 0;
  if (input.validity === "15-30" && input.serverId === "ltr1") percent += VALIDITY_SURCHARGE_PERCENT;
  if (input.serverId === "str1" || input.serverId === "str2") {
    if (input.state) percent += STR_TARGETING_SURCHARGE_PERCENT;
    if (input.areaCodes && input.areaCodes.length > 0) percent += STR_TARGETING_SURCHARGE_PERCENT;
  }
  return percent;
}

export interface QuoteInput {
  serverId: string;
  offerId?: string;
  serviceId?: string;
  countryCode?: string;
  cardType?: CardType;
  validity?: ValiditySelection;
  areaCodes?: string[];
  state?: string | null;
  provider?: NumberProvider;
}

export interface OfferQuote {
  offer: PricedOffer;
  /** Customer unit price including surcharges — exactly what is charged. */
  unitPrice: number;
  surchargePercent: number;
  source: PricingSource;
  stale: boolean;
  fxRate: number;
}

export class PricingService {
  private readonly markupPercent: number;
  private readonly envFxRate: number;
  private readonly fx: { getRate(): Promise<FxRate> } | null;
  private readonly ttlMs: number;
  private readonly failureCooldownMs: number;
  private readonly now: () => number;
  private readonly resolveProvider: (serverId: string) => NumberProvider;
  private readonly cacheByProvider = new Map<string, ProviderCacheState>();
  private readonly prefixCache = new Map<string, { fetchedAt: number; prefixes: ProviderPrefix[] }>();

  constructor(options: PricingOptions = {}) {
    this.markupPercent = options.markupPercent ?? config.priceMarkupPercent;
    this.envFxRate = options.apiccCnyUsdRate ?? config.apiccCnyUsdRate;
    // Live FX by default; an explicit apiccCnyUsdRate override (tests)
    // pins the env rate so no network is touched.
    this.fx = options.fx ?? (options.apiccCnyUsdRate !== undefined ? null : apiccFx);
    this.ttlMs = options.ttlMs ?? PRICING_CACHE_TTL_MS;
    this.failureCooldownMs = options.failureCooldownMs ?? PRICING_FAILURE_COOLDOWN_MS;
    this.now = options.now ?? Date.now;
    this.resolveProvider = options.providerForServer ?? providerForServer;
  }

  /** Current CNY->USD rate (live when enabled; env fallback otherwise). */
  private async currentFxRate(): Promise<number> {
    if (!this.fx) return this.envFxRate;
    return (await this.fx.getRate()).rate;
  }

  private buildVariants(entries: ProviderCatalogOffer[]): ProviderCatalogOffer[] {
    const variants = new Map<string, ProviderCatalogOffer>();
    for (const entry of entries) {
      if (!entry.serviceId || !entry.serviceName || !entry.countryCode) continue;
      if (!Number.isFinite(entry.providerPrice) || entry.providerPrice <= 0) continue;
      if (typeof entry.stock === "number" && entry.stock <= 0) continue;
      const normalized: ProviderCatalogOffer = {
        ...entry,
        countryCode: entry.countryCode.toUpperCase(),
        numberType: entry.numberType ?? "unknown",
        carrierLabel: entry.carrierLabel ?? null,
        operatorLabel: entry.operatorLabel ?? null,
        cardType: entry.cardType ?? null,
        durationLabel: entry.durationLabel ?? null,
        validityLabel: entry.validityLabel ?? null,
        minDays: entry.minDays ?? null,
        maxDays: entry.maxDays ?? null,
      };
      const key = variantKey(normalized);
      const existing = variants.get(key);
      if (!existing || normalized.providerPrice < existing.providerPrice) {
        variants.set(key, normalized);
      }
    }
    return [...variants.values()];
  }

  private async providerVariants(
    provider: NumberProvider,
  ): Promise<{ entry: CacheEntry; stale: boolean } | null> {
    let state = this.cacheByProvider.get(provider.id);
    if (!state) {
      state = { entry: null, inflight: null, lastFailureAt: null };
      this.cacheByProvider.set(provider.id, state);
    }
    const now = this.now();
    if (state.entry && now - state.entry.fetchedAt < this.ttlMs) {
      return { entry: state.entry, stale: false };
    }
    if (state.lastFailureAt !== null && now - state.lastFailureAt < this.failureCooldownMs) {
      return state.entry ? { entry: state.entry, stale: true } : null;
    }
    if (!state.inflight) {
      const fetchOffers = (async (): Promise<CacheEntry> => {
        const entries = await provider.listCatalogOffers();
        return { fetchedAt: this.now(), variants: this.buildVariants(entries) };
      })();
      state.inflight = fetchOffers;
      fetchOffers.then(
        (entry) => {
          state!.entry = entry;
          state!.lastFailureAt = null;
          state!.inflight = null;
        },
        (e) => {
          state!.lastFailureAt = this.now();
          state!.inflight = null;
          console.warn(
            `[backend] Live catalog fetch failed for provider "${provider.id}": ${
              e instanceof Error ? e.message : "unknown error"
            }${state!.entry ? " — serving last good cached catalog" : " — catalog unavailable"}`,
          );
        },
      );
    }
    try {
      const entry = await state.inflight;
      return { entry, stale: false };
    } catch {
      return state.entry ? { entry: state.entry, stale: true } : null;
    }
  }

  async getServerPricing(serverId: string, provider?: NumberProvider): Promise<ServerPricing> {
    const canonical = canonicalServerId(serverId);
    if (!canonical || canonical === "all-in-one") {
      throw new ApiError(400, "Unknown server");
    }
    const server = serverById(canonical);
    const resolved = provider ?? this.resolveProvider(canonical);
    const unavailable: ServerPricing = {
      serverId: canonical,
      providerId: resolved.id,
      source: "unavailable",
      available: false,
      stale: false,
      updatedAt: null,
      offers: [],
      capabilities: capabilitiesFor(canonical, resolved.id, [], false),
      fxRate: this.envFxRate,
    };
    if (resolved.isReal && !resolved.isConfigured()) return unavailable;
    const result = await this.providerVariants(resolved);
    if (!result) return unavailable;
    const scoped = result.entry.variants.filter((v) => offerInServerScope(canonical, resolved.id, v));
    // Only touch live FX when a CNY offer is actually being priced.
    const fxRate = scoped.some((v) => v.currency === "CNY") ? await this.currentFxRate() : this.envFxRate;
    const offers: PricedOffer[] = scoped.map((variant) => ({
      ...variant,
      customerPrice: customerPriceForProviderPrice(variant, this.markupPercent, fxRate),
      serverId: canonical,
      serverName: server.name,
      offerId: offerIdFor(canonical, variant),
    }));
    return {
      serverId: canonical,
      providerId: resolved.id,
      source: resolved.isReal ? "live" : "simulated",
      available: true,
      stale: result.stale,
      updatedAt: result.entry.fetchedAt,
      offers,
      capabilities: capabilitiesFor(canonical, resolved.id, offers, true),
      fxRate,
    };
  }

  async getAllServerPricing(): Promise<ServerPricing[]> {
    return Promise.all(PURCHASABLE_SERVER_IDS.map((serverId) => this.getServerPricing(serverId)));
  }

  private async candidatePricing(serverId: string, provider?: NumberProvider): Promise<ServerPricing[]> {
    const canonical = canonicalServerId(serverId);
    if (!canonical) throw new ApiError(400, "Unknown server");
    if (canonical === "all-in-one") return this.getAllServerPricing();
    return [await this.getServerPricing(canonical, provider)];
  }

  /**
   * Resolve the exact offer a quote/buy refers to, without surcharge
   * validation. Throws 503 when the (single) server is unavailable and
   * 409 when no in-stock offer matches.
   */
  private async resolveOffer(input: QuoteInput): Promise<{ offer: PricedOffer; pricing: ServerPricing }> {
    const canonical = canonicalServerId(input.serverId);
    if (!canonical) throw new ApiError(400, "Unknown server");
    const candidates = await this.candidatePricing(canonical, input.provider);
    const available = candidates.filter((c) => c.available);
    if (available.length === 0) {
      const name = serverById(canonical).name;
      throw new ApiError(
        503,
        `Prices for ${name} are temporarily unavailable — please try again in a few minutes.`,
      );
    }
    let pool = available.flatMap((pricing) => pricing.offers.map((offer) => ({ offer, pricing })));
    if (input.offerId) {
      pool = pool.filter(({ offer }) => offer.offerId === input.offerId);
    } else {
      if (!input.serviceId) throw new ApiError(400, "Unknown service");
      const wantedService = toServiceSlug(input.serviceId);
      pool = pool.filter(
        ({ offer }) => offer.serviceId === input.serviceId || offer.serviceId === wantedService,
      );
      if (input.countryCode) {
        const country = input.countryCode.trim().toUpperCase();
        pool = pool.filter(({ offer }) => offer.countryCode === country);
      } else if (pool.some(({ offer }) => offer.countryCode === "US")) {
        pool = pool.filter(({ offer }) => offer.countryCode === "US");
      }
    }
    if (input.cardType) {
      pool = pool.filter(({ offer }) => offer.cardType === input.cardType);
    }
    if (input.validity === "15-30" && canonical === "all-in-one") {
      // Validity bucket only exists on LTR 1: an All-in-One validity
      // selection resolves to LTR 1 offers instead of failing on a
      // cheaper non-LTR1 offer.
      pool = pool.filter(({ offer }) => offer.serverId === "ltr1");
    }
    if (pool.length === 0) {
      throw new ApiError(
        409,
        `No numbers available for that service/country on ${serverById(canonical).name} right now — try another service, country or server.`,
      );
    }
    pool.sort(
      (a, b) =>
        a.offer.customerPrice - b.offer.customerPrice ||
        (b.offer.stock ?? -1) - (a.offer.stock ?? -1) ||
        a.offer.serverId.localeCompare(b.offer.serverId),
    );
    return pool[0];
  }

  /**
   * Quote the exact dynamic offer a buy must charge and rent, including
   * validity/targeting surcharges. The returned offer includes
   * server-side-only provider cost/item reference for the buy route; it
   * must never be serialized to the customer as-is.
   */
  async quoteOffer(input: QuoteInput): Promise<OfferQuote> {
    const { offer, pricing } = await this.resolveOffer(input);
    if (input.validity === "15-30" && offer.serverId !== "ltr1") {
      throw new ApiError(
        400,
        "15-30 day validity is only available on LTR 1 offers — pick an LTR 1 offer or random validity.",
      );
    }
    if (input.cardType && offer.cardType !== input.cardType) {
      throw new ApiError(400, "That card type is not available for the selected offer.");
    }
    const surchargePercent = surchargePercentFor({
      serverId: offer.serverId,
      validity: input.validity,
      areaCodes: input.areaCodes,
      state: input.state,
    });
    return {
      offer,
      unitPrice: round2(offer.customerPrice * (1 + surchargePercent / 100)),
      surchargePercent,
      source: pricing.source,
      stale: pricing.stale,
      fxRate: pricing.fxRate,
    };
  }

  /** Backwards-compatible single-offer quote (price = catalog price). */
  async quoteBuyPrice(input: {
    serverId: string;
    serviceId: string;
    countryCode: string;
    provider?: NumberProvider;
  }): Promise<{ price: number; source: PricingSource; stale: boolean; offer: PricedOffer }> {
    const quote = await this.quoteOffer(input);
    return { price: quote.unitPrice, source: quote.source, stale: quote.stale, offer: quote.offer };
  }

  /**
   * Combo quote (All-in-One / LTR 1): one number for several services via
   * api.cc multi-project app_ids. The charged base is the sum of the
   * individual catalog prices the customer saw (each already converted +
   * marked up), then the validity surcharge applies — shown = charged.
   * Unsupported/invalid combos fail here, before any rent or charge.
   */
  async quoteCombo(input: {
    serverId: string;
    serviceIds: string[];
    countryCode?: string;
    cardType?: CardType;
    validity?: ValiditySelection;
    areaCodes?: string[];
    state?: string | null;
  }): Promise<{
    offers: PricedOffer[];
    unitPrice: number;
    surchargePercent: number;
    /** Summed provider cost in provider currency (server-side only). */
    providerCostTotal: number;
    source: PricingSource;
    stale: boolean;
  }> {
    const canonical = canonicalServerId(input.serverId);
    if (canonical !== "all-in-one" && canonical !== "ltr1") {
      throw new ApiError(400, "Combo bundles are only available on All in One / LTR 1.");
    }
    const serviceIds = [...new Set(input.serviceIds.map((s) => toServiceSlug(s)).filter(Boolean))];
    if (serviceIds.length < 2) {
      throw new ApiError(400, "A combo bundle needs at least two different services.");
    }
    const pricing = await this.getServerPricing("ltr1");
    if (!pricing.available) {
      throw new ApiError(503, "Prices for LTR 1 - LowRate Line are temporarily unavailable — please try again in a few minutes.");
    }
    if (pricing.providerId !== "apicc" && pricing.providerId !== "simulated") {
      throw new ApiError(400, "Combo bundles are not supported by the provider configured for LTR 1.");
    }
    const countryCode = (input.countryCode || "US").trim().toUpperCase();
    const offers: PricedOffer[] = [];
    for (const serviceId of serviceIds) {
      const { offer } = await this.resolveOffer({
        serverId: "ltr1",
        serviceId,
        countryCode,
        cardType: input.cardType,
      });
      offers.push(offer);
    }
    const providerCostTotal = offers.reduce((sum, o) => sum + o.providerPrice, 0);
    const catalogTotal = offers.reduce((sum, o) => sum + o.customerPrice, 0);
    const surchargePercent = surchargePercentFor({
      serverId: "ltr1",
      validity: input.validity,
      areaCodes: input.areaCodes,
      state: input.state,
    });
    const base = round2(catalogTotal);
    return {
      offers,
      unitPrice: round2(base * (1 + surchargePercent / 100)),
      surchargePercent,
      providerCostTotal,
      source: pricing.source,
      stale: pricing.stale,
    };
  }

  /**
   * Prefix/area-code options for the picker. Resolves the offer first
   * (offerId, or serviceId+countryCode on the server); without an offer
   * there is no provider item to query, so supported=false honestly
   * (simulated demo prefixes excepted). Provider stock is reported as-is;
   * city/state/ZIP enrichment is geographic reference only.
   */
  async getPrefixes(input: {
    serverId: string;
    offerId?: string;
    serviceId?: string;
    countryCode?: string;
    cardType?: CardType;
    validity?: ValiditySelection;
  }): Promise<{ supported: boolean; note: string | null; prefixes: ProviderPrefix[] }> {
    const canonical = canonicalServerId(input.serverId);
    if (!canonical) throw new ApiError(400, "Unknown server");
    let offer: PricedOffer | null = null;
    if (input.offerId || input.serviceId) {
      try {
        offer = (await this.resolveOffer({ ...input, serverId: canonical })).offer;
      } catch (e) {
        return {
          supported: false,
          note: e instanceof Error ? e.message : "That offer is not available right now.",
          prefixes: [],
        };
      }
    }
    const underlying: PurchasableServerId | null =
      offer?.serverId ?? (canonical !== "all-in-one" ? canonical : null);
    if (!underlying) {
      return { supported: false, note: "Select a service first to see area code options.", prefixes: [] };
    }
    const provider = this.resolveProvider(underlying);
    if (provider.isReal && !provider.isConfigured()) {
      return { supported: false, note: "Area code options are unavailable — the provider is not configured.", prefixes: [] };
    }
    if (!provider.listPrefixes) {
      return { supported: false, note: "Area code options are not supported for this server.", prefixes: [] };
    }
    if (!offer && provider.isReal) {
      return { supported: false, note: "Select a service first to see area code options.", prefixes: [] };
    }
    const cacheKey = `${provider.id}|${offer?.providerItemRef ?? "demo"}|${input.cardType ?? offer?.cardType ?? ""}|${input.validity ?? "random"}`;
    const cached = this.prefixCache.get(cacheKey);
    let prefixes: ProviderPrefix[];
    if (cached && this.now() - cached.fetchedAt < this.ttlMs) {
      prefixes = cached.prefixes;
    } else {
      try {
        prefixes = await provider.listPrefixes({
          providerItemRef: offer?.providerItemRef,
          serviceId: offer?.serviceId ?? input.serviceId,
          service: offer?.serviceName,
          countryCode: offer?.countryCode ?? input.countryCode,
          serverId: underlying,
          cardType: input.cardType ?? offer?.cardType ?? null,
          validity: input.validity,
        });
      } catch (e) {
        return {
          supported: false,
          note: `Area code options could not be loaded: ${e instanceof Error ? e.message : "provider error"}`,
          prefixes: [],
        };
      }
      this.prefixCache.set(cacheKey, { fetchedAt: this.now(), prefixes });
    }
    const enriched = prefixes
      .map((p) => {
        const areaCode = p.areaCode ?? deriveAreaCode(p.prefix);
        const info = areaCodeInfo(areaCode);
        return {
          prefix: p.prefix,
          areaCode,
          city: p.city ?? info?.city ?? null,
          state: p.state ?? info?.state ?? null,
          zipPrefixes: p.zipPrefixes.length > 0 ? p.zipPrefixes : (info?.zipPrefixes ?? []),
          stock: p.stock,
        };
      })
      .sort((a, b) => (a.areaCode ?? a.prefix).localeCompare(b.areaCode ?? b.prefix));
    return {
      supported: true,
      note: provider.isReal ? null : "Demo provider — prefix stock is not reported.",
      prefixes: enriched,
    };
  }

  /**
   * Specific-number check. Exact-number availability cannot be guaranteed
   * (no provider endpoint for it); only prefix stock for the number's
   * area code is reported when it can be resolved.
   */
  async checkSpecificNumber(input: {
    serverId: string;
    phone: string;
    offerId?: string;
    serviceId?: string;
    countryCode?: string;
  }): Promise<{
    canGuarantee: false;
    exactAvailable: null;
    areaCode: string | null;
    prefixStock: number | null;
    message: string;
  }> {
    const areaCode = deriveAreaCode(input.phone);
    let prefixStock: number | null = null;
    if (areaCode && (input.offerId || input.serviceId)) {
      const result = await this.getPrefixes({
        serverId: input.serverId,
        offerId: input.offerId,
        serviceId: input.serviceId,
        countryCode: input.countryCode ?? "US",
      });
      if (result.supported) {
        const matching = result.prefixes.filter((p) => p.areaCode === areaCode && p.stock !== null);
        if (matching.length > 0) prefixStock = matching.reduce((sum, p) => sum + (p.stock ?? 0), 0);
      }
    }
    const message =
      prefixStock !== null
        ? `Exact number availability cannot be guaranteed — no provider can reserve a specific number. Area code ${areaCode} currently shows ${prefixStock} number(s) in stock for this offer; ordering with that area code gets a number from the same prefix pool.`
        : `Exact number availability cannot be guaranteed — no provider can reserve a specific number${areaCode ? `, and prefix stock for area code ${areaCode} could not be confirmed` : ""}. Ordering with an area code gets a number from that prefix pool when available.`;
    return { canGuarantee: false, exactAvailable: null, areaCode, prefixStock, message };
  }

  private publicOffers(offers: PricedOffer[]): PublicCatalogOffer[] {
    return offers
      .map((offer) => ({
        offerId: offer.offerId,
        serverId: offer.serverId,
        serverName: offer.serverName,
        serviceId: offer.serviceId,
        serviceName: offer.serviceName,
        countryCode: offer.countryCode,
        countryName: offer.countryName,
        price: offer.customerPrice,
        stock: offer.stock,
        validityLabel: offer.validityLabel ?? null,
        minDays: offer.minDays ?? null,
        maxDays: offer.maxDays ?? null,
        carrierLabel: offer.carrierLabel ?? null,
        numberType: offer.numberType ?? "unknown",
        operatorLabel: offer.operatorLabel ?? null,
        cardType: offer.cardType ?? null,
        durationLabel: offer.durationLabel ?? null,
      }))
      // Recognizable services first, then stock descending — the buy page
      // renders in this order, so the first screen is useful instead of
      // the cheapest obscure listings. Search still finds everything.
      .sort(
        (a, b) =>
          servicePopularityRank(a.serviceId) - servicePopularityRank(b.serviceId) ||
          (b.stock ?? -1) - (a.stock ?? -1) ||
          a.serviceName.localeCompare(b.serviceName) ||
          a.countryName.localeCompare(b.countryName) ||
          a.price - b.price,
      );
  }

  private publicServerCatalog(pricing: ServerPricing) {
    const offers = this.publicOffers(pricing.offers);
    const servicesById = new Map<
      string,
      { id: string; name: string; countries: string[]; offerCount: number; totalStock: number }
    >();
    const countriesByCode = new Map<string, { code: string; name: string; offerCount: number }>();
    for (const offer of offers) {
      const service = servicesById.get(offer.serviceId) ?? {
        id: offer.serviceId,
        name: offer.serviceName,
        countries: [],
        offerCount: 0,
        totalStock: 0,
      };
      if (!service.countries.includes(offer.countryCode)) service.countries.push(offer.countryCode);
      service.offerCount++;
      service.totalStock += offer.stock ?? 0;
      servicesById.set(offer.serviceId, service);

      const country = countriesByCode.get(offer.countryCode) ?? {
        code: offer.countryCode,
        name: offer.countryName,
        offerCount: 0,
      };
      country.offerCount++;
      countriesByCode.set(offer.countryCode, country);
    }

    return {
      available: pricing.available,
      source: pricing.source,
      stale: pricing.stale,
      updatedAt: pricing.updatedAt ? new Date(pricing.updatedAt).toISOString() : null,
      serviceCount: servicesById.size,
      countryCount: countriesByCode.size,
      offerCount: offers.length,
      services: [...servicesById.values()].sort(
        (a, b) =>
          servicePopularityRank(a.id) - servicePopularityRank(b.id) ||
          b.totalStock - a.totalStock ||
          a.name.localeCompare(b.name),
      ),
      countries: [...countriesByCode.values()].sort((a, b) => a.name.localeCompare(b.name)),
      offers,
      capabilities: pricing.capabilities,
    };
  }

  /**
   * Public dynamic catalog. Per server (incl. the All-in-One aggregate):
   * provider-derived services, countries and offer variants with customer
   * prices (USD), stock and capabilities. Provider cost, currency, markup,
   * FX rate and item references are never included.
   */
  async buildCatalogResponse() {
    const all = await this.getAllServerPricing();
    const byId = new Map(all.map((p) => [p.serverId, p]));
    const ltr1 = byId.get("ltr1")!;
    const ltr1ComboSupported =
      ltr1.available && (ltr1.providerId === "apicc" || ltr1.providerId === "simulated");
    const mergedOffers = all.flatMap((p) => p.offers);
    const anyAvailable = all.some((p) => p.available);
    const allInOne: ServerPricing = {
      serverId: "all-in-one",
      providerId: "",
      source: !anyAvailable
        ? "unavailable"
        : all.some((p) => p.available && p.source === "live")
          ? "live"
          : "simulated",
      available: anyAvailable,
      stale: all.some((p) => p.stale),
      updatedAt: Math.max(0, ...all.map((p) => p.updatedAt ?? 0)) || null,
      offers: mergedOffers,
      capabilities: capabilitiesFor("all-in-one", "", mergedOffers, anyAvailable, ltr1ComboSupported),
      fxRate: this.envFxRate,
    };
    const servers: Record<string, ReturnType<PricingService["publicServerCatalog"]>> = {
      "all-in-one": this.publicServerCatalog(allInOne),
    };
    for (const pricing of all) servers[pricing.serverId] = this.publicServerCatalog(pricing);
    // Honest refundable flags: true only for the simulated demo provider
    // (real providers have no cancel/refund; no auto-refund is implemented).
    const defs = SERVERS.map((server) => ({
      ...server,
      refundable:
        server.id === "all-in-one"
          ? all.every((p) => p.providerId === "simulated")
          : byId.get(server.id)?.providerId === "simulated",
    }));
    return {
      servers: defs,
      catalog: {
        currency: "USD",
        servers,
      },
      priceFormula: "Customer prices are calculated server-side in USD and shown before purchase.",
    };
  }
}

export const pricingService = new PricingService();
export const getCatalogResponse = () => pricingService.buildCatalogResponse();
export const quoteBuyPrice = (input: {
  serverId: string;
  serviceId: string;
  countryCode: string;
  provider?: NumberProvider;
}) => pricingService.quoteBuyPrice(input);

// Re-exported for route typing convenience.
export type { Server, ServerId };
