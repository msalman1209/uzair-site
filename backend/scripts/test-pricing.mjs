// Mocked tests for live provider pricing — NO real network calls, NO keys,
// NO purchases. Run: npm run test:provider (loads TS via `node --import tsx`).
// Covers markup math, CNY conversion, the $0.10 floor, provider price
// normalization (cheapest in-stock), the 5-minute single-flight cache,
// stale-cache / unavailable fallback states, static demo pricing, and that
// the buy quote equals the catalog price shown to the customer.
import { COUNTRIES, SERVICES, SERVERS } from "../src/data/catalog.ts";
import { ApiCcProvider } from "../src/providers/apicc.ts";
import { IckSmsProvider, countryMatches } from "../src/providers/icksms.ts";
import { PricingService } from "../src/services/pricing.ts";
import {
  customerPriceForProviderPrice,
  customerPriceFromUsd,
  providerPriceToUsd,
} from "../src/services/pricingMath.ts";

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (e) {
    failed++;
    failures.push(name);
    console.log(`  FAIL ${name} — ${e.message}`);
  }
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const service = (name) => SERVICES.find((s) => s.name === name);
const country = (code) => COUNTRIES.find((c) => c.code === code);
const server = (id) => SERVERS.find((s) => s.id === id);

function mockProvider({ id = "icksms", configured = true, real = true, listPrices }) {
  return {
    id,
    name: id,
    isReal: real,
    isConfigured: () => configured,
    listPrices,
  };
}

const waEntry = (providerPrice, currency = "USDT", countryCode = "US") => ({
  serviceName: "WhatsApp",
  serviceSlug: "whatsapp",
  countryCode,
  providerPrice,
  currency,
  stock: 5,
});

// --- Pricing math ---

await test("markup math: 20% default decision ($1.00 -> $1.20, $2.00 -> $2.40)", () => {
  expect(customerPriceFromUsd(1, 20) === 1.2, `got ${customerPriceFromUsd(1, 20)}`);
  expect(customerPriceFromUsd(2, 20) === 2.4, `got ${customerPriceFromUsd(2, 20)}`);
  expect(customerPriceForProviderPrice({ providerPrice: 1.5, currency: "USDT" }, 20, 0.14) === 1.8, "icksms 1.50 USDT -> $1.80");
});

await test("markup math: custom percent", () => {
  expect(customerPriceFromUsd(2, 30) === 2.6, `got ${customerPriceFromUsd(2, 30)}`);
  expect(customerPriceFromUsd(2, 100) === 4, `got ${customerPriceFromUsd(2, 100)}`);
  expect(customerPriceFromUsd(2, 0) === 2, `got ${customerPriceFromUsd(2, 0)}`);
});

await test("CNY conversion: 10 CNY x 0.14 = $1.40, +50% = $2.10; USDT is 1:1", () => {
  expect(Math.abs(providerPriceToUsd(10, "CNY", 0.14) - 1.4) < 1e-9, `got ${providerPriceToUsd(10, "CNY", 0.14)}`);
  expect(customerPriceForProviderPrice({ providerPrice: 10, currency: "CNY" }, 50, 0.14) === 2.1, "CNY customer price");
  expect(providerPriceToUsd(2.5, "USDT", 0.14) === 2.5, "USDT must not be converted");
});

await test("minimum price floor: tiny provider price still costs $0.10", () => {
  expect(customerPriceFromUsd(0.01, 50) === 0.1, `got ${customerPriceFromUsd(0.01, 50)}`);
  expect(customerPriceForProviderPrice({ providerPrice: 0.1, currency: "CNY" }, 50, 0.14) === 0.1, "CNY floor");
});

// --- Provider normalization (mocked fetch) ---

await test("icksms listPrices: cheapest in-stock tier per service/country, USDT", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        ok: true,
        rows: [
          {
            item_key: "wa-usa", name: "WhatsApp", country: "USA", project: "whatsapp",
            price_tiers: [
              { item_key: "a", unit_price: 0.3, stock_available: 0, is_available: true },
              { item_key: "b", unit_price: 0.45, stock_available: 4, is_available: true },
              { item_key: "c", unit_price: 0.9, stock_available: 6, is_available: true },
            ],
          },
          {
            item_key: "tg-usa", name: "Telegram", country: "USA", project: "telegram",
            price_tiers: [{ item_key: "d", unit_price: 0.3, stock_available: 5, is_available: true }],
          },
          {
            item_key: "xx-usa", name: "NotInCatalog", country: "USA", project: "nope",
            price_tiers: [{ item_key: "e", unit_price: 0.1, stock_available: 5, is_available: true }],
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  try {
    const prices = await new IckSmsProvider("https://icksms.com", "test-key").listPrices();
    const wa = prices.find((p) => p.serviceName === "WhatsApp" && p.countryCode === "US");
    expect(wa && wa.providerPrice === 0.45 && wa.currency === "USDT" && wa.stock === 4, `WhatsApp=${JSON.stringify(wa)}`);
    expect(prices.length === 2, `expected 2 catalog prices, got ${prices.length}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test("api.cc listPrices: cheapest in-stock app, CNY, unknown categories skipped", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    const envelope = (data) => new Response(JSON.stringify({ code: 1, msg: "ok", time: 1, data }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
    if (String(url).includes("/api/v1/app/cate")) {
      return envelope({ list: [{ id: 2, name: "US" }, { id: 99, name: "Atlantis" }], total: 2 });
    }
    return envelope({
      list: [
        { id: 101, cate_id: 2, name: "WhatsApp", price: 3.5, num: 10 },
        { id: 102, cate_id: 2, name: "WhatsApp", price: 2.8, num: 4 },
        { id: 103, cate_id: 2, name: "WhatsApp", price: 1.9, num: 0 },
        { id: 104, cate_id: 2, name: "Telegram", price: 1.2, num: 7 },
      ],
      total: 4,
    });
  };
  try {
    const prices = await new ApiCcProvider("https://api.cc", "test-token").listPrices();
    const wa = prices.find((p) => p.serviceName === "WhatsApp" && p.countryCode === "US");
    expect(wa && wa.providerPrice === 2.8 && wa.currency === "CNY" && wa.stock === 4, `WhatsApp=${JSON.stringify(wa)}`);
    expect(calls === 2, `expected cate + 1 app/list call (unknown category skipped), got ${calls}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test("country matching: Australia is AU, not US (short-alias substring guard)", () => {
  expect(countryMatches("Australia", "AU") === true, "Australia must match AU");
  expect(countryMatches("Australia", "US") === false, "Australia must not match US");
  expect(countryMatches("USA", "US") === true, "USA must match US");
  expect(countryMatches("United States of America", "US") === true, "long US spelling");
  expect(countryMatches("United Kingdom", "GB") === true, "UK spelling");
});

// --- Cache / fallback behaviour ---

await test("cache: concurrent requests single-flight, fresh cache reused, TTL expiry refetches", async () => {
  let now = 1_000_000;
  let fetches = 0;
  const provider = mockProvider({
    listPrices: async () => {
      fetches++;
      await new Promise((r) => setTimeout(r, 20));
      return [waEntry(2)];
    },
  });
  const pricing = new PricingService({ now: () => now, providerForServer: () => provider });
  const [a, b, c] = await Promise.all([
    pricing.getServerPricing("real-sim"),
    pricing.getServerPricing("real-sim"),
    pricing.getServerPricing("real-sim"),
  ]);
  expect(fetches === 1, `single-flight expected 1 fetch, got ${fetches}`);
  expect(a.source === "live" && b.available && c.available, "all live");
  now += 4 * 60 * 1000; // within 5-minute TTL
  await pricing.getServerPricing("real-sim");
  expect(fetches === 1, `fresh cache expected still 1 fetch, got ${fetches}`);
  now += 2 * 60 * 1000; // past TTL
  await pricing.getServerPricing("real-sim");
  expect(fetches === 2, `TTL expiry expected 2 fetches, got ${fetches}`);
});

await test("same provider serving two servers shares one price fetch", async () => {
  let fetches = 0;
  const icksms = mockProvider({ listPrices: async () => { fetches++; return [waEntry(2)]; } });
  const simulated = mockProvider({ id: "simulated", real: false, listPrices: async () => [] });
  const pricing = new PricingService({
    providerForServer: (id) => (id === "real-sim" || id === "area-code" ? icksms : simulated),
  });
  const all = await pricing.getAllServerPricing();
  expect(fetches === 1, `expected 1 shared fetch, got ${fetches}`);
  expect(all.find((p) => p.serverId === "real-sim").source === "live", "real-sim live");
  expect(all.find((p) => p.serverId === "global").source === "static", "global static");
});

await test("stale cache served when refresh fails after TTL", async () => {
  let now = 1_000_000;
  let fail = false;
  const provider = mockProvider({
    listPrices: async () => {
      if (fail) throw new Error("provider down");
      return [waEntry(2)];
    },
  });
  const pricing = new PricingService({ now: () => now, providerForServer: () => provider });
  const first = await pricing.getServerPricing("real-sim");
  expect(first.prices.get("WhatsApp|US").customerPrice === 2.4, "first price $2.40 at default 20% markup");
  now += 6 * 60 * 1000;
  fail = true;
  const second = await pricing.getServerPricing("real-sim");
  expect(second.available && second.stale && second.source === "live", "stale cache must be served");
  expect(second.prices.get("WhatsApp|US").customerPrice === 2.4, "stale price unchanged");
});

await test("configured provider failing with no cache: unavailable + buy blocked (503), cooldown stops refetch", async () => {
  let now = 1_000_000;
  let fetches = 0;
  const provider = mockProvider({
    listPrices: async () => { fetches++; throw new Error("provider down"); },
  });
  const pricing = new PricingService({ now: () => now, providerForServer: () => provider });
  const state = await pricing.getServerPricing("real-sim");
  expect(state.source === "unavailable" && state.available === false && state.prices.size === 0, "must be unavailable, no fake prices");
  let threw = null;
  try {
    await pricing.quoteBuyPrice({ service: service("WhatsApp"), country: country("US"), server: server("real-sim") });
  } catch (e) { threw = e; }
  expect(threw && threw.status === 503, `buy must be blocked with 503, got ${threw?.status}`);
  expect(fetches === 1, `cooldown must prevent refetch, got ${fetches} fetches`);
  now += 61 * 1000; // past failure cooldown
  await pricing.getServerPricing("real-sim");
  expect(fetches === 2, `after cooldown it may retry, got ${fetches} fetches`);
});

await test("unconfigured real provider: static catalog prices, provider never called", async () => {
  let fetches = 0;
  const provider = mockProvider({ configured: false, listPrices: async () => { fetches++; return [waEntry(2)]; } });
  const pricing = new PricingService({ providerForServer: () => provider });
  const state = await pricing.getServerPricing("real-sim");
  expect(state.source === "static" && state.available, "static state");
  // WhatsApp base $0.25 x Real Sim 2.4 x US 1.0 = $0.60 (existing static list)
  expect(state.prices.get("WhatsApp|US").customerPrice === 0.6, `got ${state.prices.get("WhatsApp|US").customerPrice}`);
  expect(fetches === 0, "unconfigured provider must not be called");
});

await test("simulated provider: static catalog prices", async () => {
  const provider = mockProvider({ id: "simulated", real: false, listPrices: async () => [] });
  const pricing = new PricingService({ providerForServer: () => provider });
  const quote = await pricing.quoteBuyPrice({ service: service("WhatsApp"), country: country("US"), server: server("global") });
  expect(quote.price === 0.25 && quote.source === "static", `got ${JSON.stringify(quote)}`);
});

// --- Catalog response + buy quote consistency ---

await test("catalog price equals buy quote; missing combo is null; no cost/markup exposed", async () => {
  const provider = mockProvider({ listPrices: async () => [waEntry(2)] });
  const pricing = new PricingService({
    markupPercent: 50,
    providerForServer: (id) => (id === "real-sim" ? provider : mockProvider({ id: "simulated", real: false, listPrices: async () => [] })),
  });
  const catalog = await pricing.buildCatalogResponse();
  const shown = catalog.pricing.servers["real-sim"].prices["WhatsApp"]["US"];
  expect(shown === 3, `catalog WhatsApp US Real Sim expected $3.00, got ${shown}`);
  expect(catalog.pricing.servers["real-sim"].prices["Telegram"]["US"] === null, "missing combo must be null");
  expect(catalog.pricing.currency === "USD", "currency USD");
  const quote = await pricing.quoteBuyPrice({ service: service("WhatsApp"), country: country("US"), server: server("real-sim") });
  expect(quote.price === shown, `buy quote ${quote.price} must equal catalog price ${shown}`);
  const json = JSON.stringify(catalog.pricing);
  expect(!json.includes("providerPrice") && !json.includes("markup") && !json.includes("icksms"), "pricing block must not expose cost/markup/provider");
});

await test("live provider with no offer for combo: buy blocked with 409 no-stock", async () => {
  const provider = mockProvider({ listPrices: async () => [waEntry(2)] });
  const pricing = new PricingService({ providerForServer: () => provider });
  let threw = null;
  try {
    await pricing.quoteBuyPrice({ service: service("Telegram"), country: country("US"), server: server("real-sim") });
  } catch (e) { threw = e; }
  expect(threw && threw.status === 409, `expected 409, got ${threw?.status}`);
});

await test("api.cc live pricing: CNY converted then markup (10 CNY -> $2.10 at 50%/0.14)", async () => {
  const provider = mockProvider({ id: "apicc", listPrices: async () => [waEntry(10, "CNY")] });
  const pricing = new PricingService({ markupPercent: 50, apiccCnyUsdRate: 0.14, providerForServer: () => provider });
  const quote = await pricing.quoteBuyPrice({ service: service("WhatsApp"), country: country("US"), server: server("global") });
  expect(quote.price === 2.1 && quote.source === "live", `got ${JSON.stringify(quote)}`);
});

console.log(`\nPricing tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.log(`Failures: ${failures.join("; ")}`);
  process.exit(1);
}
