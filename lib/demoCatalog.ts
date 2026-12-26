import type { ApiCatalog, ApiCatalogOffer, ApiCatalogServer } from "./api";
import { SERVERS } from "./servers";

/**
 * Explicit demo-mode catalog (NEXT_PUBLIC_DEMO_MODE=1, backend unreachable).
 * Synthesized locally in the same dynamic shape as GET /api/catalog so the
 * buy page renders identically; it is fake data and the demo banner says so.
 * This is not a catalog source of truth for backend/live mode.
 */
const DEMO_SERVICES = ["WhatsApp", "Telegram", "Google", "Apple", "TikTok", "Facebook", "PayPal", "OpenAI / ChatGPT"];
const DEMO_COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "ID", name: "Indonesia" },
  { code: "HK", name: "Hong Kong" },
];

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function demoCatalog(): ApiCatalog {
  const offers: ApiCatalogOffer[] = [];
  for (const serviceName of DEMO_SERVICES) {
    for (const country of DEMO_COUNTRIES) {
      const h = hash(`${serviceName}|${country.code}`);
      offers.push({
        serviceId: slug(serviceName),
        serviceName,
        countryCode: country.code,
        countryName: country.name,
        price: Math.max(0.1, Math.round((0.08 + (h % 73) / 100) * 1.2 * 100) / 100),
        stock: 25 + (h % 475),
        validityLabel: "Demo number",
        minDays: null,
        maxDays: null,
      });
    }
  }
  const serverCatalog: ApiCatalogServer = {
    available: true,
    source: "simulated",
    stale: false,
    updatedAt: null,
    serviceCount: DEMO_SERVICES.length,
    countryCount: DEMO_COUNTRIES.length,
    offerCount: offers.length,
    services: DEMO_SERVICES.map((name) => ({
      id: slug(name),
      name,
      countries: DEMO_COUNTRIES.map((c) => c.code),
      offerCount: DEMO_COUNTRIES.length,
      totalStock: offers.filter((o) => o.serviceName === name).reduce((sum, o) => sum + (o.stock ?? 0), 0),
    })),
    countries: DEMO_COUNTRIES.map((c) => ({ ...c, offerCount: DEMO_SERVICES.length })),
    offers,
  };
  return {
    servers: SERVERS,
    catalog: {
      currency: "USD",
      servers: Object.fromEntries(SERVERS.map((s) => [s.id, serverCatalog])),
    },
    priceFormula: "Demo prices are simulated.",
  };
}
