import { config } from "../config";
import {
  CATEGORIES,
  COUNTRIES,
  SERVICES,
  SERVERS,
  priceFor,
  type Country,
  type Server,
  type Service,
} from "../data/catalog";
import { toServiceSlug } from "../providers/icksms";
import { providerForServer, SERVER_IDS, type ServerId } from "../providers/registry";
import type { NumberProvider, ProviderServicePrice } from "../providers/types";
import { ApiError } from "../utils";
import {
  customerPriceForProviderPrice as customerPriceForProviderPriceMath,
  customerPriceFromUsd as customerPriceFromUsdMath,
  providerPriceToUsd as providerPriceToUsdMath,
  MIN_CUSTOMER_PRICE_USD,
} from "./pricingMath";

export { MIN_CUSTOMER_PRICE_USD };

/**
 * Live customer pricing (Muhammad's decision, 2026-12-26).
 *
 * When a server's provider is real AND configured, the customer price is
 * the provider's live cost converted to USD plus PRICE_MARKUP_PERCENT
 * (default 50):
 *
 *   icksms:  customer = max($0.10, round2(provider USDT × 1.20 at the default 20%))
 *   api.cc:  customer = max($0.10, round2(provider CNY × APICC_CNY_USD_RATE × 1.20 at the default 20%))
 *
 * Provider prices are cached per provider for ~5 minutes with single-flight
 * de-duplication, so page loads never call a provider directly (api.cc
 * app/list is limited to 24/60s per token; icksms to 20/s). The catalog
 * endpoint and the buy flow read from this same cached source, so the price
 * charged is the catalog price.
 *
 * Honest fallback states — never a fake price:
 * - Provider simulated / not configured: the existing static catalog prices
 *   (demo numbers cost nothing, so there is no below-cost risk).
 * - Provider configured but the price fetch fails: the last good cache is
 *   served (marked stale internally); with no cache at all the server is
 *   marked unavailable and buys on it are blocked — a static price that
 *   might be below provider cost is never sold.
 * - Provider list succeeds but has no in-stock offer for a
 *   service/country: that combination's price is null (unavailable) and
 *   buying it is blocked with a no-stock error.
 *
 * Provider cost and the markup percentage are operator-only information:
 * the public catalog response contains customer prices and availability
 * only. (The admin Providers endpoint may show the settings.)
 */

export const PRICING_CACHE_TTL_MS = 5 * 60 * 1000;
/** After a failed fetch, wait this long before calling the provider again. */
export const PRICING_FAILURE_COOLDOWN_MS = 60 * 1000;

export type PricingSource = "live" | "static" | "unavailable";

interface PricedOffer {
  serviceName: string;
  countryCode: string;
  /** What our customer pays, USD. */
  customerPrice: number;
}

export interface ServerPricing {
  serverId: ServerId;
  providerId: string;
  source: PricingSource;
  /** False only when a configured provider's prices cannot be fetched. */
  available: boolean;
  /** True when serving the last good cache after a failed refresh. */
  stale: boolean;
  /** When the live prices were fetched (ms epoch); null for static. */
  updatedAt: number | null;
  /** Key: `${serviceName}|${countryCode}`. Missing key = unavailable combo. */
  prices: Map<string, PricedOffer>;
}

interface CacheEntry {
  fetchedAt: number;
  prices: Map<string, PricedOffer>;
}

interface ProviderCacheState {
  entry: CacheEntry | null;
  inflight: Promise<CacheEntry> | null;
  lastFailureAt: number | null;
}

export interface PricingOptions {
  markupPercent?: number;
  apiccCnyUsdRate?: number;
  ttlMs?: number;
  failureCooldownMs?: number;
  now?: () => number;
  providerForServer?: (serverId: string) => NumberProvider;
}

/** Convert a provider cost to USD. USDT is treated as 1:1 with USD. */
export function providerPriceToUsd(
  providerPrice: number,
  currency: ProviderServicePrice["currency"],
  apiccCnyUsdRate: number = config.apiccCnyUsdRate,
): number {
  return providerPriceToUsdMath(providerPrice, currency, apiccCnyUsdRate);
}

/** Customer price from a USD provider cost: markup added, cents, $0.10 floor. */
export function customerPriceFromUsd(
  providerPriceUsd: number,
  markupPercent: number = config.priceMarkupPercent,
): number {
  return customerPriceFromUsdMath(providerPriceUsd, markupPercent);
}

/** Customer price directly from a normalized provider price entry. */
export function customerPriceForProviderPrice(
  entry: Pick<ProviderServicePrice, "providerPrice" | "currency">,
  markupPercent: number = config.priceMarkupPercent,
  apiccCnyUsdRate: number = config.apiccCnyUsdRate,
): number {
  return customerPriceForProviderPriceMath(entry, markupPercent, apiccCnyUsdRate);
}

const priceKey = (serviceName: string, countryCode: string) => `${serviceName}|${countryCode}`;

export class PricingService {
  private readonly markupPercent: number;
  private readonly apiccCnyUsdRate: number;
  private readonly ttlMs: number;
  private readonly failureCooldownMs: number;
  private readonly now: () => number;
  private readonly resolveProvider: (serverId: string) => NumberProvider;
  private readonly cacheByProvider = new Map<string, ProviderCacheState>();

  constructor(options: PricingOptions = {}) {
    this.markupPercent = options.markupPercent ?? config.priceMarkupPercent;
    this.apiccCnyUsdRate = options.apiccCnyUsdRate ?? config.apiccCnyUsdRate;
    this.ttlMs = options.ttlMs ?? PRICING_CACHE_TTL_MS;
    this.failureCooldownMs = options.failureCooldownMs ?? PRICING_FAILURE_COOLDOWN_MS;
    this.now = options.now ?? Date.now;
    this.resolveProvider = options.providerForServer ?? providerForServer;
  }

  /** Static demo-catalog prices for one server (provider not live). */
  private staticPricing(server: Server, providerId: string): ServerPricing {
    const prices = new Map<string, PricedOffer>();
    for (const service of SERVICES) {
      for (const country of COUNTRIES) {
        prices.set(priceKey(service.name, country.code), {
          serviceName: service.name,
          countryCode: country.code,
          customerPrice: priceFor(service, server, country),
        });
      }
    }
    return {
      serverId: server.id,
      providerId,
      source: "static",
      available: true,
      stale: false,
      updatedAt: null,
      prices,
    };
  }

  /** Build the priced-offer map from normalized provider entries. */
  private buildLivePrices(entries: ProviderServicePrice[]): Map<string, PricedOffer> {
    const prices = new Map<string, PricedOffer>();
    for (const entry of entries) {
      if (!Number.isFinite(entry.providerPrice) || entry.providerPrice <= 0) continue;
      if (typeof entry.stock === "number" && entry.stock <= 0) continue;
      const service = SERVICES.find((s) => toServiceSlug(s.name) === entry.serviceSlug);
      const country = COUNTRIES.find((c) => c.code === entry.countryCode);
      if (!service || !country) continue;
      const key = priceKey(service.name, country.code);
      const customerPrice = customerPriceForProviderPrice(
        entry,
        this.markupPercent,
        this.apiccCnyUsdRate,
      );
      const existing = prices.get(key);
      if (!existing || customerPrice < existing.customerPrice) {
        prices.set(key, { serviceName: service.name, countryCode: country.code, customerPrice });
      }
    }
    return prices;
  }

  /**
   * Live prices for a configured real provider, from cache when fresh.
   * Returns null when the fetch fails and there is no cache to serve.
   */
  private async livePrices(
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
      // Do not hammer a failing/rate-limited provider on every request.
      return state.entry ? { entry: state.entry, stale: true } : null;
    }
    if (!state.inflight) {
      const fetchPrices = (async (): Promise<CacheEntry> => {
        const entries = await provider.listPrices();
        return { fetchedAt: this.now(), prices: this.buildLivePrices(entries) };
      })();
      state.inflight = fetchPrices;
      // Single-flight bookkeeping: every concurrent caller awaits the same
      // promise; the cache/cooldown update happens exactly once here.
      fetchPrices.then(
        (entry) => {
          state!.entry = entry;
          state!.lastFailureAt = null;
          state!.inflight = null;
        },
        (e) => {
          state!.lastFailureAt = this.now();
          state!.inflight = null;
          console.warn(
            `[backend] Live price fetch failed for provider "${provider.id}": ${
              e instanceof Error ? e.message : "unknown error"
            }${state!.entry ? " — serving last good cached prices" : " — prices unavailable"}`,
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

  /** Pricing state for one server (live / static / unavailable). */
  async getServerPricing(serverId: string, provider?: NumberProvider): Promise<ServerPricing> {
    const server = SERVERS.find((s) => s.id === serverId) ?? SERVERS[3];
    const resolved = provider ?? this.resolveProvider(server.id);
    if (!resolved.isReal || !resolved.isConfigured()) {
      return this.staticPricing(server, resolved.id);
    }
    const live = await this.livePrices(resolved);
    if (!live) {
      return {
        serverId: server.id,
        providerId: resolved.id,
        source: "unavailable",
        available: false,
        stale: false,
        updatedAt: null,
        prices: new Map(),
      };
    }
    return {
      serverId: server.id,
      providerId: resolved.id,
      source: "live",
      available: true,
      stale: live.stale,
      updatedAt: live.entry.fetchedAt,
      prices: live.entry.prices,
    };
  }

  /** Pricing for all four servers (same-provider servers share one fetch). */
  async getAllServerPricing(): Promise<ServerPricing[]> {
    return Promise.all(SERVER_IDS.map((serverId) => this.getServerPricing(serverId)));
  }

  /**
   * The price a buy on this server/service/country must charge — read from
   * the same cached pricing source the catalog endpoint serves. Throws an
   * honest ApiError when prices are unavailable or the combination has no
   * in-stock provider offer; the buy must then not proceed.
   */
  async quoteBuyPrice(input: {
    service: Service;
    country: Country;
    server: Server;
    provider?: NumberProvider;
  }): Promise<{ price: number; source: PricingSource; stale: boolean }> {
    const pricing = await this.getServerPricing(input.server.id, input.provider);
    if (!pricing.available) {
      throw new ApiError(
        503,
        `Prices for ${input.server.name} are temporarily unavailable — please try again in a few minutes.`,
      );
    }
    const offer = pricing.prices.get(priceKey(input.service.name, input.country.code));
    if (!offer) {
      throw new ApiError(
        409,
        `No ${input.service.name} numbers available for ${input.country.name} on ${input.server.name} right now — try another service or country.`,
      );
    }
    return { price: offer.customerPrice, source: pricing.source, stale: pricing.stale };
  }

  /**
   * Public catalog response. Backward-compatible top-level fields plus a
   * `pricing` block with per-server customer prices (USD) and availability.
   * A null price means that service/country is unavailable on that server.
   * Provider cost, provider identity, and the markup are never included.
   */
  async buildCatalogResponse() {
    const all = await this.getAllServerPricing();
    const pricingServers: Record<
      string,
      {
        available: boolean;
        stale: boolean;
        updatedAt: string | null;
        prices: Record<string, Record<string, number | null>>;
      }
    > = {};
    for (const pricing of all) {
      const prices: Record<string, Record<string, number | null>> = {};
      for (const service of SERVICES) {
        const byCountry: Record<string, number | null> = {};
        for (const country of COUNTRIES) {
          byCountry[country.code] =
            pricing.prices.get(priceKey(service.name, country.code))?.customerPrice ?? null;
        }
        prices[service.name] = byCountry;
      }
      pricingServers[pricing.serverId] = {
        available: pricing.available,
        stale: pricing.stale,
        updatedAt: pricing.updatedAt ? new Date(pricing.updatedAt).toISOString() : null,
        prices,
      };
    }
    return {
      servers: SERVERS,
      services: SERVICES,
      categories: CATEGORIES,
      countries: COUNTRIES,
      pricing: {
        currency: "USD",
        servers: pricingServers,
      },
      priceFormula: "Customer prices are calculated server-side in USD and shown before purchase.",
    };
  }
}

/** Shared instance used by the catalog and buy routes (one cache). */
export const pricingService = new PricingService();

export const getCatalogResponse = () => pricingService.buildCatalogResponse();
export const quoteBuyPrice = (input: {
  service: Service;
  country: Country;
  server: Server;
  provider?: NumberProvider;
}) => pricingService.quoteBuyPrice(input);
