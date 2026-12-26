import { config } from "../config";
import { SERVERS, serverById, type Server, type ServerId } from "../servers";
import { providerForServer, SERVER_IDS } from "../providers/registry";
import { servicePopularityRank } from "../providers/catalogNormalize";
import type { NumberProvider, ProviderCatalogOffer } from "../providers/types";
import { ApiError } from "../utils";
import {
  customerPriceForProviderPrice as customerPriceForProviderPriceMath,
  customerPriceFromUsd as customerPriceFromUsdMath,
  providerPriceToUsd as providerPriceToUsdMath,
  MIN_CUSTOMER_PRICE_USD,
} from "./pricingMath";

export { MIN_CUSTOMER_PRICE_USD };

/**
 * Dynamic catalog + live customer pricing (Muhammad, 2026-12-26:
 * "static data remove kero or sarea dynamic kero").
 *
 * Services, countries, stock and prices all come from each server's
 * provider through listCatalogOffers(). There is no static service,
 * country or price list. The only static definitions are our four server
 * products (src/servers.ts). The simulated provider synthesizes demo
 * offers through the same interface.
 *
 * Customer price = provider cost converted to USD + PRICE_MARKUP_PERCENT
 * (default 20), rounded to cents with a $0.10 minimum:
 *   icksms:  max($0.10, round2(provider USDT × 1.20))
 *   api.cc:  max($0.10, round2(provider CNY × APICC_CNY_USD_RATE × 1.20))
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
 * Provider cost, currency, markup and provider item references are
 * operator/server-side only and are stripped from the public response.
 */

export const PRICING_CACHE_TTL_MS = 5 * 60 * 1000;
export const PRICING_FAILURE_COOLDOWN_MS = 60 * 1000;

export type PricingSource = "live" | "simulated" | "unavailable";

/** Internal priced offer (includes server-side-only cost/item reference). */
export interface PricedOffer extends ProviderCatalogOffer {
  customerPrice: number;
}

/** Public offer: customer price/stock only, no cost/markup/item reference. */
export interface PublicCatalogOffer {
  serviceId: string;
  serviceName: string;
  countryCode: string;
  countryName: string;
  price: number;
  stock: number | null;
  validityLabel: string | null;
  minDays: number | null;
  maxDays: number | null;
}

export interface ServerPricing {
  serverId: ServerId;
  providerId: string;
  source: PricingSource;
  available: boolean;
  stale: boolean;
  updatedAt: number | null;
  /** Key: `${serviceId}|${countryCode}`. */
  offers: Map<string, PricedOffer>;
}

interface CacheEntry {
  fetchedAt: number;
  offers: Map<string, PricedOffer>;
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

const offerKey = (serviceId: string, countryCode: string) =>
  `${serviceId}|${countryCode.toUpperCase()}`;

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

  private buildPricedOffers(entries: ProviderCatalogOffer[]): Map<string, PricedOffer> {
    const offers = new Map<string, PricedOffer>();
    for (const entry of entries) {
      if (!entry.serviceId || !entry.serviceName || !entry.countryCode) continue;
      if (!Number.isFinite(entry.providerPrice) || entry.providerPrice <= 0) continue;
      if (typeof entry.stock === "number" && entry.stock <= 0) continue;
      const customerPrice = customerPriceForProviderPrice(
        entry,
        this.markupPercent,
        this.apiccCnyUsdRate,
      );
      const priced: PricedOffer = {
        ...entry,
        countryCode: entry.countryCode.toUpperCase(),
        customerPrice,
      };
      const key = offerKey(priced.serviceId, priced.countryCode);
      const existing = offers.get(key);
      if (
        !existing ||
        priced.customerPrice < existing.customerPrice ||
        (priced.customerPrice === existing.customerPrice &&
          (priced.maxDays ?? 0) > (existing.maxDays ?? 0))
      ) {
        offers.set(key, priced);
      }
    }
    return offers;
  }

  private async providerOffers(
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
        return { fetchedAt: this.now(), offers: this.buildPricedOffers(entries) };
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
    const server = serverById(serverId);
    const resolved = provider ?? this.resolveProvider(server.id);
    if (resolved.isReal && !resolved.isConfigured()) {
      return {
        serverId: server.id,
        providerId: resolved.id,
        source: "unavailable",
        available: false,
        stale: false,
        updatedAt: null,
        offers: new Map(),
      };
    }
    const result = await this.providerOffers(resolved);
    if (!result) {
      return {
        serverId: server.id,
        providerId: resolved.id,
        source: "unavailable",
        available: false,
        stale: false,
        updatedAt: null,
        offers: new Map(),
      };
    }
    return {
      serverId: server.id,
      providerId: resolved.id,
      source: resolved.isReal ? "live" : "simulated",
      available: true,
      stale: result.stale,
      updatedAt: result.entry.fetchedAt,
      offers: result.entry.offers,
    };
  }

  async getAllServerPricing(): Promise<ServerPricing[]> {
    return Promise.all(SERVER_IDS.map((serverId) => this.getServerPricing(serverId)));
  }

  /**
   * Quote the exact dynamic offer a buy must charge and rent. The returned
   * offer includes server-side-only provider cost/item reference for the
   * buy route; it must never be serialized to the customer as-is.
   */
  async quoteBuyPrice(input: {
    serverId: string;
    serviceId: string;
    countryCode: string;
    provider?: NumberProvider;
  }): Promise<{ price: number; source: PricingSource; stale: boolean; offer: PricedOffer }> {
    const server = serverById(input.serverId);
    const pricing = await this.getServerPricing(server.id, input.provider);
    if (!pricing.available) {
      throw new ApiError(
        503,
        `Prices for ${server.name} are temporarily unavailable — please try again in a few minutes.`,
      );
    }
    const offer = pricing.offers.get(offerKey(input.serviceId, input.countryCode));
    if (!offer) {
      throw new ApiError(
        409,
        `No numbers available for that service/country on ${server.name} right now — try another service, country or server.`,
      );
    }
    return { price: offer.customerPrice, source: pricing.source, stale: pricing.stale, offer };
  }

  private publicServerCatalog(pricing: ServerPricing) {
    const offers: PublicCatalogOffer[] = [...pricing.offers.values()]
      .map((offer) => ({
        serviceId: offer.serviceId,
        serviceName: offer.serviceName,
        countryCode: offer.countryCode,
        countryName: offer.countryName,
        price: offer.customerPrice,
        stock: offer.stock,
        validityLabel: offer.validityLabel ?? null,
        minDays: offer.minDays ?? null,
        maxDays: offer.maxDays ?? null,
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
    };
  }

  /**
   * Public dynamic catalog. Per server: provider-derived services,
   * countries and offers with customer prices (USD) and stock. Provider
   * cost, currency, markup and item references are never included.
   */
  async buildCatalogResponse() {
    const all = await this.getAllServerPricing();
    const servers: Record<string, ReturnType<PricingService["publicServerCatalog"]>> = {};
    for (const pricing of all) servers[pricing.serverId] = this.publicServerCatalog(pricing);
    return {
      servers: SERVERS,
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
