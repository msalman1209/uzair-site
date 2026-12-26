// Mocked tests for dynamic provider catalog + live pricing — NO real network
// calls, NO keys, NO purchases. Run: npm run test:provider (node --import tsx).
// Covers markup math at 20%, CNY conversion, the $0.10 floor, REAL live
// payload shapes (icksms price/available_count tiers + carrier countries;
// api.cc Chinese categories + name_en apps), variant retention + exact-variant dedupe,
// exact provider item refs, 5-minute single-flight cache, stale/unavailable
// honesty, simulated synthesis, dynamic catalog shape, no cost exposure, and
// that the buy quote equals the catalog price shown to the customer.
import { ApiCcProvider } from "../src/providers/apicc.ts";
import { IckSmsProvider } from "../src/providers/icksms.ts";
import { normalizeCountry, normalizeService } from "../src/providers/catalogNormalize.ts";
import { SimulatedNumberProvider } from "../src/providers/simulated.ts";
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

function mockProvider({ id = "icksms", configured = true, real = true, listCatalogOffers }) {
  return { id, name: id, isReal: real, isConfigured: () => configured, listCatalogOffers };
}

const waOffer = (providerPrice, currency = "USDT", countryCode = "US") => ({
  serviceId: "whatsapp",
  serviceName: "WhatsApp",
  countryCode,
  countryName: countryCode === "US" ? "United States" : countryCode,
  providerPrice,
  currency,
  stock: 5,
  providerItemRef: "secret-item-ref",
});

// --- Pricing math ---

await test("markup math: 20% default ($1.00 -> $1.20, $2.00 -> $2.40, 1.50 USDT -> $1.80)", () => {
  expect(customerPriceFromUsd(1, 20) === 1.2, `got ${customerPriceFromUsd(1, 20)}`);
  expect(customerPriceFromUsd(2, 20) === 2.4, `got ${customerPriceFromUsd(2, 20)}`);
  expect(customerPriceForProviderPrice({ providerPrice: 1.5, currency: "USDT" }, 20, 0.14) === 1.8, "icksms 1.50 USDT -> $1.80");
});

await test("markup math: custom percent", () => {
  expect(customerPriceFromUsd(2, 30) === 2.6, `got ${customerPriceFromUsd(2, 30)}`);
  expect(customerPriceFromUsd(2, 0) === 2, `got ${customerPriceFromUsd(2, 0)}`);
});

await test("CNY conversion: 10 CNY x 0.14 = $1.40, +20% = $1.68; USDT/USD 1:1", () => {
  expect(Math.abs(providerPriceToUsd(10, "CNY", 0.14) - 1.4) < 1e-9, `got ${providerPriceToUsd(10, "CNY", 0.14)}`);
  expect(customerPriceForProviderPrice({ providerPrice: 10, currency: "CNY" }, 20, 0.14) === 1.68, "CNY customer price");
  expect(providerPriceToUsd(2.5, "USDT", 0.14) === 2.5, "USDT must not be converted");
  expect(providerPriceToUsd(2.5, "USD", 0.14) === 2.5, "USD must not be converted");
});

await test("minimum price floor: tiny provider price still costs $0.10", () => {
  expect(customerPriceFromUsd(0.01, 20) === 0.1, `got ${customerPriceFromUsd(0.01, 20)}`);
  expect(customerPriceForProviderPrice({ providerPrice: 0.1, currency: "CNY" }, 20, 0.14) === 0.1, "CNY floor");
});

// --- Real live payload normalization (mocked fetch) ---

await test("icksms real shape: price/available_count tiers + carrier/Chinese countries -> offers > 0", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({
      ok: true, total: 4,
      rows: [
        { item_key: "chatgpt", name: "OpenAI/ChatGPT", country: "USA T-Mobile", days_label: "2-30 days", available_count: 14336, unit_price: 0.15,
          price_tiers: [
            { item_key: "chatgpt-2d", label: "2-10 days", price: 0.15, available_count: 14336, min_days: 2, max_days: 10 },
            { item_key: "chatgpt-20d", label: "11-20 days", price: 0.2, available_count: 8816, min_days: 11, max_days: 20 },
          ] },
        { item_key: "gmail", name: "Gmail/Google/Youtube", country: "UK-3UK", days_label: "2-30 days", available_count: 100, unit_price: 0.3,
          price_tiers: [{ item_key: "gmail-gb-2d", label: "2-10 days", price: 0.3, available_count: 100, min_days: 2, max_days: 10 }] },
        { item_key: "temu", name: "Temu", country: "印度尼西亚", days_label: "2-30 days", available_count: 50, unit_price: 0.15,
          price_tiers: [{ item_key: "temu-id-2d", label: "2-10 days", price: 0.15, available_count: 50, min_days: 2, max_days: 10 }] },
        { item_key: "brandnew", name: "BrandNewApp", country: "Canada", days_label: "2-30 days", available_count: 9, unit_price: 0.5,
          price_tiers: [{ item_key: "brandnew-ca-2d", label: "2-10 days", price: 0.5, available_count: 9, min_days: 2, max_days: 10 }] },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  try {
    const offers = await new IckSmsProvider("https://icksms.com", "test-key").listCatalogOffers();
    expect(offers.length === 5, `expected 5 variant offers (2 chatgpt duration tiers + 3, unknown service kept), got ${offers.length}`);
    const chatgpt = offers.filter((o) => o.serviceId === "openai-chatgpt").sort((a, b) => a.providerPrice - b.providerPrice)[0];
    expect(offers.filter((o) => o.serviceId === "openai-chatgpt").length === 2, "both duration tiers retained");
    expect(chatgpt.carrierLabel === "T-Mobile" && chatgpt.numberType === "physical" && chatgpt.cardType === null, `carrier/type/card: ${JSON.stringify(chatgpt)}`);
    expect(chatgpt && chatgpt.countryCode === "US" && chatgpt.providerPrice === 0.15 && chatgpt.providerItemRef === "chatgpt-2d", `chatgpt=${JSON.stringify(chatgpt)}`);
    expect(offers.some((o) => o.serviceId === "gmail-google-youtube" && o.countryCode === "GB"), "UK-3UK -> GB");
    expect(offers.some((o) => o.serviceId === "temu" && o.countryCode === "ID"), "印度尼西亚 -> ID");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test("api.cc real shape: Chinese categories + name_en/suffixed apps -> offers > 0, support listing excluded", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const envelope = (data) => new Response(JSON.stringify({ code: 1, msg: "ok", time: 1, data }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
    if (String(url).includes("/api/v1/app/cate")) {
      return envelope({ list: [
        { id: 8, name: "澳大利亚" }, { id: 7, name: "印尼" }, { id: 6, name: "英国" },
        { id: 5, name: "美国(实卡)" }, { id: 2, name: "美国(虚拟卡)" },
      ], total: 5 });
    }
    const cateId = JSON.parse(opts.body).cate_id;
    if (cateId === 8) return envelope({ list: [
      { id: 2119, cate_id: 8, name: "WhatsApp（无售后 可接语音 验证码）", name_en: "WhatsApp", price: 11, num: 26 },
      { id: 2494, cate_id: 8, name: "澳卡价格问题可联系客服", price: 9999, num: 1823 },
    ], total: 2 });
    if (cateId === 7) return envelope({ list: [
      { id: 1074, cate_id: 7, name: "WhatsApp（无售后）", price: 0.03, num: 12899 },
    ], total: 1 });
    if (cateId === 6) return envelope({ list: [
      { id: 751, cate_id: 6, name: "WhatsApp-英国卡（无售后）", price: 0.8, num: 45215 },
      { id: 754, cate_id: 6, name: "PayPal-英国卡", price: 0.4, num: 563 },
    ], total: 2 });
    return envelope({ list: [
      { id: 101, cate_id: cateId, name: "WhatsApp（无售后）", name_en: "WhatsApp", price: cateId === 5 ? 3.5 : 2.8, num: 4 },
    ], total: 1 });
  };
  try {
    const offers = await new ApiCcProvider("https://api.cc", "test-token").listCatalogOffers();
    expect(offers.length > 0, "offers must not be empty");
    expect(offers.some((o) => o.serviceId === "whatsapp" && o.countryCode === "AU" && o.providerPrice === 11), "澳大利亚 -> AU");
    expect(offers.some((o) => o.serviceId === "whatsapp" && o.countryCode === "ID" && o.providerPrice === 0.03), "印尼 -> ID");
    expect(offers.some((o) => o.serviceId === "whatsapp" && o.countryCode === "GB" && o.providerPrice === 0.8), "英国 -> GB");
    const waUsPhysical = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "US" && o.numberType === "physical" && o.cardType === "first-time");
    const waUsVirtual = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "US" && o.numberType === "virtual" && o.cardType === "renewal");
    expect(waUsPhysical && waUsPhysical.providerPrice === 3.5, `physical US variant: ${JSON.stringify(waUsPhysical)}`);
    expect(waUsVirtual && waUsVirtual.providerPrice === 2.8, `virtual US renewal variant: ${JSON.stringify(waUsVirtual)}`);
    expect(!offers.some((o) => o.providerPrice === 9999), "support listing excluded");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test("country normalization: Australia is AU not US; carrier + Chinese aliases", () => {
  expect(normalizeCountry("Australia").code === "AU", "Australia -> AU");
  expect(normalizeCountry("USA T-Mobile").code === "US", "USA T-Mobile -> US");
  expect(normalizeCountry("USA Verizon").code === "US", "USA Verizon -> US");
  expect(normalizeCountry("UK-3UK").code === "GB", "UK-3UK -> GB");
  expect(normalizeCountry("印度尼西亚").code === "ID", "印度尼西亚 -> ID");
  expect(normalizeCountry("美国(实卡)").code === "US", "美国(实卡) -> US");
  expect(normalizeCountry("香港").code === "HK", "香港 -> HK");
});


await test("service names: Chinese-only / punctuation name_en never yields punctuation display names", () => {
  const meaningful = (n) => n && /\p{L}/u.test(n.name) && !/^[^\p{L}\p{N}]+$/u.test(n.name);
  // Live screenshot regression: stripping Chinese left "++++" / ":".
  expect(normalizeService("抖音+汽水音乐+抖加+随变+AI抖音（不售后不来码）", "").name === "TikTok", "Douyin combo -> TikTok");
  const kuaishou = normalizeService("快手+极速版（无售后）", "");
  expect(meaningful(kuaishou) && kuaishou.name === "快手+极速版", `Chinese-only kept as-is, got ${JSON.stringify(kuaishou)}`);
  const punctEn = normalizeService("快手极速版", "+");
  expect(meaningful(punctEn) && punctEn.name === "快手极速版", `punctuation name_en ignored, got ${JSON.stringify(punctEn)}`);
  expect(kuaishou.id === punctEn.id, "variants differing only by punctuation/notes merge into one service id");
  expect(normalizeService("某某", "++").name === "某某", "raw Chinese beats punctuation name_en");
  expect(normalizeService("++", ":") === null, "punctuation-only listing excluded, never displayed");
  expect(normalizeService("QQ音乐", "").name === "QQ音乐", "tiny Latin fragment does not replace the real name");
  expect(normalizeService("SomeApp中文", "").name === "SomeApp", "dominant Latin name cleaned");
  expect(normalizeService("某某应用（无售后）", "Some App").id === normalizeService("某某应用", "SomeApp").id,
    "name_en spacing variants merge");
  expect(normalizeService("RCS【google chat】").name === "RCS", "icksms bracket note stripped");
});

await test("api.cc grouping + ordering: service variants merge, card variants retained, popular first", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const envelope = (data) => new Response(JSON.stringify({ code: 1, msg: "ok", time: 1, data }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
    if (String(url).includes("/api/v1/app/cate")) {
      return envelope({ list: [{ id: 2, name: "美国(虚拟卡)" }, { id: 5, name: "美国(实卡)" }], total: 2 });
    }
    const cateId = JSON.parse(opts.body).cate_id;
    if (cateId === 2) return envelope({ list: [
      { id: 1, cate_id: 2, name: "WhatsApp（无售后）", name_en: "WhatsApp", price: 3, num: 5 },
      { id: 2, cate_id: 2, name: "Telegram飞机（无售后）", name_en: "Telegram", price: 2, num: 5 },
      { id: 3, cate_id: 2, name: "Google谷歌（无售后）", name_en: "Google", price: 1, num: 1 },
      { id: 4, cate_id: 2, name: "快手+极速版（无售后）", name_en: "", price: 0.05, num: 999999 },
      { id: 5, cate_id: 2, name: "快手极速版", name_en: "+", price: 0.04, num: 888888 },
      { id: 6, cate_id: 2, name: "++", name_en: ":", price: 0.01, num: 9999999 },
      { id: 7, cate_id: 2, name: "某某应用", name_en: "Unknown App", price: 0.06, num: 500000 },
    ], total: 7 });
    return envelope({ list: [
      { id: 8, cate_id: 5, name: "WhatsApp（无售后）", name_en: "WhatsApp", price: 2.5, num: 3 },
      { id: 9, cate_id: 5, name: "快手极速版", price: 0.03, num: 777 },
    ], total: 2 });
  };
  try {
    const apicc = new ApiCcProvider("https://api.cc", "test-token");
    const pricing = new PricingService({ apiccCnyUsdRate: 0.14, providerForServer: () => apicc });
    const catalog = await pricing.buildCatalogResponse();
    const global = catalog.catalog.servers.global;
    const us = global.offers.filter((o) => o.countryCode === "US");
    expect(global.serviceCount === 5, `variants merged + punctuation excluded: serviceCount=${global.serviceCount}`);
    expect(us.every((o) => /\p{L}/u.test(o.serviceName)), `all names meaningful: ${JSON.stringify(us.map((o) => o.serviceName))}`);
    expect(us[0].serviceId === "whatsapp", `popular first, got ${us.map((o) => o.serviceId).join(",")}`);
    expect(us.every((o) => o.numberType === "virtual"), "global scope is virtual US only");
    expect(new Set(us.map((o) => o.cardType)).size === 2, "both card types retained on global");
    const wa = us.filter((o) => o.serviceId === "whatsapp").sort((a, b) => a.price - b.price)[0];
    expect(wa.price === 0.5 && wa.stock === 5, `virtual WhatsApp price: ${JSON.stringify(wa)}`);
    const ks = us.filter((o) => o.serviceName === "快手极速版").sort((a, b) => a.price - b.price)[0];
    expect(ks.stock === 888888, `cheapest exact Chinese variant wins: ${JSON.stringify(ks)}`);
    expect(global.services[0].id === "whatsapp", "services list also popular-first");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// --- Cache / fallback behaviour ---

await test("cache: concurrent requests single-flight, fresh cache reused, TTL expiry refetches", async () => {
  let now = 1_000_000;
  let fetches = 0;
  const provider = mockProvider({
    listCatalogOffers: async () => {
      fetches++;
      await new Promise((r) => setTimeout(r, 20));
      return [waOffer(2)];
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
  now += 4 * 60 * 1000;
  await pricing.getServerPricing("real-sim");
  expect(fetches === 1, `fresh cache expected still 1 fetch, got ${fetches}`);
  now += 2 * 60 * 1000;
  await pricing.getServerPricing("real-sim");
  expect(fetches === 2, `TTL expiry expected 2 fetches, got ${fetches}`);
});

await test("same provider serving two servers shares one catalog fetch", async () => {
  let fetches = 0;
  const icksms = mockProvider({ listCatalogOffers: async () => { fetches++; return [waOffer(2)]; } });
  const simulated = new SimulatedNumberProvider();
  const pricing = new PricingService({
    providerForServer: (id) => (id === "ltr2" || id === "str1" ? icksms : simulated),
  });
  const all = await pricing.getAllServerPricing();
  expect(fetches === 1, `expected 1 shared fetch, got ${fetches}`);
  expect(all.find((p) => p.serverId === "ltr2").source === "live", "ltr2 live");
  expect(all.length === 5, "five purchasable servers");
  expect(all.find((p) => p.serverId === "global").source === "simulated", "global simulated");
});

await test("stale cache served when refresh fails after TTL", async () => {
  let now = 1_000_000;
  let fail = false;
  const provider = mockProvider({
    listCatalogOffers: async () => {
      if (fail) throw new Error("provider down");
      return [waOffer(2)];
    },
  });
  const pricing = new PricingService({ now: () => now, providerForServer: () => provider });
  const first = await pricing.getServerPricing("real-sim");
  expect(first.offers[0].customerPrice === 2.4, "first price $2.40 at 20% markup");
  now += 6 * 60 * 1000;
  fail = true;
  const second = await pricing.getServerPricing("real-sim");
  expect(second.available && second.stale && second.source === "live", "stale cache must be served");
  expect(second.offers[0].customerPrice === 2.4, "stale price unchanged");
});

await test("configured provider failing with no cache: unavailable + buy blocked 503, cooldown stops refetch", async () => {
  let now = 1_000_000;
  let fetches = 0;
  const provider = mockProvider({
    listCatalogOffers: async () => { fetches++; throw new Error("provider down"); },
  });
  const pricing = new PricingService({ now: () => now, providerForServer: () => provider });
  const state = await pricing.getServerPricing("real-sim");
  expect(state.source === "unavailable" && state.available === false && state.offers.length === 0, "must be unavailable, no fake offers");
  let threw = null;
  try {
    await pricing.quoteBuyPrice({ serverId: "real-sim", serviceId: "whatsapp", countryCode: "US" });
  } catch (e) { threw = e; }
  expect(threw && threw.status === 503, `buy must be blocked with 503, got ${threw?.status}`);
  expect(fetches === 1, `cooldown must prevent refetch, got ${fetches} fetches`);
  now += 61 * 1000;
  await pricing.getServerPricing("real-sim");
  expect(fetches === 2, `after cooldown it may retry, got ${fetches} fetches`);
});

await test("unconfigured real provider: honestly unavailable, provider never called, no static fallback", async () => {
  let fetches = 0;
  const provider = mockProvider({ configured: false, listCatalogOffers: async () => { fetches++; return [waOffer(2)]; } });
  const pricing = new PricingService({ providerForServer: () => provider });
  const state = await pricing.getServerPricing("real-sim");
  expect(state.source === "unavailable" && state.available === false && state.offers.length === 0, "unavailable, no static prices");
  expect(fetches === 0, "unconfigured provider must not be called");
});

await test("simulated provider: synthesized demo offers through same interface", async () => {
  const pricing = new PricingService({ providerForServer: () => new SimulatedNumberProvider() });
  const quote = await pricing.quoteBuyPrice({ serverId: "global", serviceId: "whatsapp", countryCode: "US" });
  expect(quote.source === "simulated" && quote.price > 0, `got ${JSON.stringify(quote)}`);
  expect(quote.offer.serviceName === "WhatsApp" && quote.offer.countryName === "United States", "demo offer identity");
});

// --- Catalog response + buy quote consistency ---

await test("dynamic catalog shape; price equals buy quote; exact item ref internal; no cost exposure", async () => {
  const provider = mockProvider({ listCatalogOffers: async () => [waOffer(2)] });
  const pricing = new PricingService({
    markupPercent: 20,
    providerForServer: (id) => (id === "ltr2" ? provider : new SimulatedNumberProvider()),
  });
  const catalog = await pricing.buildCatalogResponse();
  expect(Array.isArray(catalog.servers) && catalog.servers.length === 6, "six server products incl all-in-one");
  expect(Object.keys(catalog.catalog.servers).length === 6, "catalog covers all six servers");
  expect(catalog.catalog.servers["all-in-one"].offerCount > 0, "all-in-one aggregate offers");
  const serverCatalog = catalog.catalog.servers["ltr2"];
  expect(serverCatalog.available && serverCatalog.source === "live", "ltr2 live");
  expect(serverCatalog.serviceCount === 1 && serverCatalog.countryCount === 1 && serverCatalog.offerCount === 1, "dynamic counts");
  const shown = serverCatalog.offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "US");
  expect(shown && shown.price === 2.4 && shown.stock === 5 && shown.offerId && shown.serverId === "ltr2", `shown=${JSON.stringify(shown)}`);
  const quote = await pricing.quoteBuyPrice({ serverId: "real-sim", serviceId: "whatsapp", countryCode: "US" });
  expect(quote.price === shown.price, `buy quote ${quote.price} must equal catalog price ${shown.price}`);
  expect(quote.offer.providerItemRef === "secret-item-ref", "quote carries exact internal item ref");
  const json = JSON.stringify(catalog);
  expect(!json.includes("providerPrice") && !json.includes("providerItemRef") && !json.includes("secret-item-ref"), "catalog must not expose cost/item ref");
  expect(!json.includes("markup") && !json.includes("USDT") && !json.includes("icksms") && !json.includes("apicc"), "catalog must not expose markup/currency/provider");
});

await test("live provider with no offer for combo: buy blocked with 409 no-stock", async () => {
  const provider = mockProvider({ listCatalogOffers: async () => [waOffer(2)] });
  const pricing = new PricingService({ providerForServer: () => provider });
  let threw = null;
  try {
    await pricing.quoteBuyPrice({ serverId: "real-sim", serviceId: "telegram", countryCode: "US" });
  } catch (e) { threw = e; }
  expect(threw && threw.status === 409, `expected 409, got ${threw?.status}`);
});

await test("api.cc live pricing: CNY converted then 20% markup (10 CNY -> $1.68 at 0.14)", async () => {
  const provider = mockProvider({ id: "apicc", listCatalogOffers: async () => [{ ...waOffer(10, "CNY"), numberType: "virtual", cardType: "first-time", operatorLabel: "United States (virtual)" }] });
  const pricing = new PricingService({ markupPercent: 20, apiccCnyUsdRate: 0.14, providerForServer: () => provider });
  const quote = await pricing.quoteBuyPrice({ serverId: "global", serviceId: "whatsapp", countryCode: "US" });
  expect(quote.price === 1.68 && quote.source === "live", `got ${JSON.stringify(quote)}`);
});

console.log(`\nPricing tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.log(`Failures: ${failures.join("; ")}`);
  process.exit(1);
}
