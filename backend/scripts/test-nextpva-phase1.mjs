// Mocked Phase 1 nextpva-parity backend tests — NO real network, NO keys,
// NO purchases. Run: npm run test:provider (node --import tsx).
// Covers server scopes/mapping, env fallback/defaults, variants/durations/
// card types, All-in-One aggregation, surcharges, quantity partial fulfilment,
// combo, multiple, specific check/no-charge, prefix parsing/enrichment,
// expiry, live FX chain, expectedTotal price integrity, no cost exposure.
import { ApiCcProvider } from "../src/providers/apicc.ts";
import { IckSmsProvider } from "../src/providers/icksms.ts";
import { parseProviderPrefixes } from "../src/providers/prefixParse.ts";
import { providerIdForServer } from "../src/providers/registry.ts";
import { SimulatedNumberProvider } from "../src/providers/simulated.ts";
import { activationExpiryMs } from "../src/services/activations.ts";
import { executeBuy } from "../src/services/buy.ts";
import { ApiccFxService } from "../src/services/fx.ts";
import { PricingService } from "../src/services/pricing.ts";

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

function offer(overrides = {}) {
  return {
    serviceId: "whatsapp",
    serviceName: "WhatsApp",
    countryCode: "US",
    countryName: "United States",
    providerPrice: 1,
    currency: "USDT",
    stock: 10,
    providerItemRef: "item-wa",
    validityLabel: null,
    minDays: null,
    maxDays: null,
    carrierLabel: null,
    numberType: "unknown",
    operatorLabel: null,
    cardType: null,
    durationLabel: null,
    ...overrides,
  };
}

function mockProvider({ id = "icksms", offers = [], rentNumbers, listPrefixes } = {}) {
  const provider = {
    id,
    name: id,
    isReal: id !== "simulated",
    isConfigured: () => true,
    getBalance: async () => 100,
    listServices: async () => [],
    listCountries: async () => [],
    listCatalogOffers: async () => offers,
    rentNumber: async (input) => (await provider.rentNumbers({ ...input, quantity: 1 }))[0],
    rentNumbers:
      rentNumbers ??
      (async (input) =>
        Array.from({ length: input.comboProviderItemRefs?.length ? 1 : (input.quantity ?? 1) }, (_, i) => ({
          providerActivationId: `${id}-act-${i}`,
          number: `+1262555010${i}`,
          expiresAt: Date.now() + 7 * 24 * 3600 * 1000,
          price: input.expectedProviderPrice ?? null,
        }))),
    getSms: async () => ({ code: null, status: "waiting" }),
    cancelActivation: async () => {
      throw new Error("no cancel");
    },
  };
  if (listPrefixes) provider.listPrefixes = listPrefixes;
  return provider;
}

function pricingWith(map, options = {}) {
  return new PricingService({
    apiccCnyUsdRate: 0.14,
    providerForServer: (id) => map[id] ?? map.default ?? new SimulatedNumberProvider(),
    ...options,
  });
}

// --- Env resolution / defaults / legacy ---

await test("env: server defaults when nothing set (ltr1/global apicc, ltr2/str icksms)", () => {
  const env = {};
  expect(providerIdForServer("ltr1", env) === "apicc", "ltr1 default");
  expect(providerIdForServer("ltr2", env) === "icksms", "ltr2 default");
  expect(providerIdForServer("str1", env) === "icksms", "str1 default");
  expect(providerIdForServer("str2", env) === "icksms", "str2 default");
  expect(providerIdForServer("global", env) === "apicc", "global default");
});

await test("env: explicit SMS_PROVIDER applies everywhere without overrides", () => {
  const env = { smsProvider: "simulated", smsProviderExplicit: true };
  for (const s of ["ltr1", "ltr2", "str1", "str2", "global"]) {
    expect(providerIdForServer(s, env) === "simulated", `${s} explicit simulated`);
  }
  const unset = { smsProvider: "simulated", smsProviderExplicit: false };
  expect(providerIdForServer("ltr1", unset) === "apicc", "unset SMS_PROVIDER must not force simulated");
});

await test("env: legacy vars fall back, new vars win, legacy server ids canonicalize", () => {
  const legacy = {
    providerRealSim: "icksms",
    providerApi: "apicc",
    providerAreaCode: "icksms",
    providerGlobal: "apicc",
    smsProvider: "simulated",
    smsProviderExplicit: true,
  };
  expect(providerIdForServer("ltr2", legacy) === "icksms", "ltr2 <- REAL_SIM");
  expect(providerIdForServer("ltr1", legacy) === "apicc", "ltr1 <- API");
  expect(providerIdForServer("str1", legacy) === "icksms", "str1 <- AREA_CODE");
  expect(providerIdForServer("str2", legacy) === "icksms", "str2 <- AREA_CODE");
  expect(providerIdForServer("real-sim", legacy) === "icksms", "legacy real-sim id");
  expect(providerIdForServer("api", legacy) === "apicc", "legacy api id");
  expect(providerIdForServer("area-code", legacy) === "icksms", "legacy area-code id");
  const both = { ...legacy, providerLtr2: "simulated", providerStr2: "apicc" };
  expect(providerIdForServer("ltr2", both) === "simulated", "new LTR2 wins over legacy");
  expect(providerIdForServer("str2", both) === "apicc", "new STR2 wins over legacy AREA_CODE");
  expect(providerIdForServer("str1", both) === "icksms", "str1 still legacy AREA_CODE");
});

// --- Scopes / mapping / aggregation / capabilities ---

const icksmsOffers = [
  offer({ providerItemRef: "wa-tmo-7", carrierLabel: "T-Mobile", operatorLabel: "T-Mobile", numberType: "physical", durationLabel: "7 days", minDays: 7, maxDays: 7, providerPrice: 1 }),
  offer({ providerItemRef: "wa-vzw-7", carrierLabel: "Verizon", operatorLabel: "Verizon", numberType: "physical", durationLabel: "7 days", minDays: 7, maxDays: 7, providerPrice: 1.1 }),
  offer({ providerItemRef: "wa-gb", countryCode: "GB", countryName: "United Kingdom", carrierLabel: "3UK", operatorLabel: "3UK", numberType: "physical", durationLabel: "7 days", providerPrice: 0.6 }),
  offer({ serviceId: "telegram", serviceName: "Telegram", providerItemRef: "tg-vzw", carrierLabel: "Verizon", operatorLabel: "Verizon", numberType: "physical", durationLabel: "7 days", providerPrice: 0.8 }),
];
const apiccOffers = [
  offer({ providerItemRef: "101", currency: "CNY", providerPrice: 10, numberType: "physical", operatorLabel: "United States (physical)", cardType: "first-time" }),
  offer({ providerItemRef: "102", currency: "CNY", providerPrice: 8, numberType: "physical", operatorLabel: "United States (physical)", cardType: "renewal" }),
  offer({ providerItemRef: "201", currency: "CNY", providerPrice: 7, numberType: "virtual", operatorLabel: "United States (virtual)", cardType: "first-time" }),
  offer({ providerItemRef: "301", currency: "CNY", providerPrice: 5, countryCode: "GB", countryName: "United Kingdom", numberType: "unknown", operatorLabel: "United Kingdom", cardType: "first-time" }),
  offer({ serviceId: "telegram", serviceName: "Telegram", providerItemRef: "401", currency: "CNY", providerPrice: 10, numberType: "physical", operatorLabel: "United States (physical)", cardType: "first-time" }),
];

await test("scopes: ltr1 physical US + other, global virtual US + other, ltr2 all countries, str carrier split", async () => {
  const map = {
    ltr1: mockProvider({ id: "apicc", offers: apiccOffers }),
    global: mockProvider({ id: "apicc", offers: apiccOffers }),
    ltr2: mockProvider({ id: "icksms", offers: icksmsOffers }),
    str1: mockProvider({ id: "icksms", offers: icksmsOffers }),
    str2: mockProvider({ id: "icksms", offers: icksmsOffers }),
  };
  const catalog = await pricingWith(map).buildCatalogResponse();
  const s = catalog.catalog.servers;
  expect(catalog.servers.map((x) => x.id).join(",") === "all-in-one,ltr1,ltr2,str1,str2,global", "server defs order/ids");
  expect(catalog.servers[1].name === "LTR 1 - LowRate Line" && catalog.servers[4].name === "STR 2 - USA Carrier 2", "server names");
  expect(s.ltr1.offers.every((o) => o.countryCode !== "US" || o.numberType === "physical"), "ltr1 US physical only");
  expect(s.ltr1.offers.some((o) => o.countryCode === "GB"), "ltr1 keeps other countries");
  expect(s.global.offers.every((o) => o.countryCode !== "US" || o.numberType === "virtual"), "global US virtual only");
  expect(s.global.offers.some((o) => o.countryCode === "GB"), "global keeps other countries");
  expect(s.ltr2.offers.some((o) => o.countryCode === "GB"), "ltr2 keeps provider countries");
  expect(s.str1.offers.length === 1 && s.str1.offers[0].carrierLabel === "T-Mobile", `str1=${JSON.stringify(s.str1.offers)}`);
  expect(s.str2.offers.length === 2 && s.str2.offers.every((o) => o.carrierLabel === "Verizon"), "str2 Verizon only");
  // All-in-One merged with badges.
  expect(s["all-in-one"].offerCount === s.ltr1.offerCount + s.ltr2.offerCount + s.str1.offerCount + s.str2.offerCount + s.global.offerCount, "all-in-one merges five servers");
  expect(s["all-in-one"].offers.every((o) => o.serverId && o.serverName && o.offerId), "all-in-one badges");
  // Capabilities.
  expect(s.ltr1.capabilities.combo === true && s.ltr1.capabilities.cardTypes.length === 2, "ltr1 combo+card types");
  expect(s.ltr1.capabilities.validityOptions[1].surchargePercent === 10, "ltr1 validity +10");
  expect(s.ltr2.capabilities.durationPicker === true && s.ltr2.capabilities.cardTypes.length === 0, "ltr2 duration, no card picker");
  expect(s.str1.capabilities.targeting === true && s.str1.capabilities.targetingSurcharges.statePercent === 20, "str1 targeting +20");
  expect(s.str2.capabilities.orderTypes.join(",") === "single,multiple,specific", "str2 order types");
  expect(s.global.capabilities.operatorPicker === true && s.global.capabilities.countryPicker === true, "global operator/country pickers");
  expect(s["all-in-one"].capabilities.quantityMax === 20 && s["all-in-one"].capabilities.combo === true, "all-in-one capabilities");
  // Honest refundable: real providers false.
  expect(catalog.servers.every((x) => x.refundable === false), "real-provider servers non-refundable");
  // No cost exposure.
  const json = JSON.stringify(catalog);
  for (const banned of ["providerPrice", "providerItemRef", "item-wa", "markup", "icksms", "apicc", "CNY", "USDT", "fxRate"]) {
    expect(!json.includes(banned), `catalog must not expose ${banned}`);
  }
});

await test("variants: durations + card types retained, exact variant deduped cheapest", async () => {
  const offers = [
    offer({ providerItemRef: "a", carrierLabel: "T-Mobile", numberType: "physical", durationLabel: "1 day", minDays: 1, maxDays: 1, providerPrice: 0.5 }),
    offer({ providerItemRef: "b", carrierLabel: "T-Mobile", numberType: "physical", durationLabel: "1 day", minDays: 1, maxDays: 1, providerPrice: 0.4 }),
    offer({ providerItemRef: "c", carrierLabel: "T-Mobile", numberType: "physical", durationLabel: "30 days", minDays: 30, maxDays: 30, providerPrice: 2 }),
  ];
  const pricing = pricingWith({ ltr2: mockProvider({ offers }) });
  const ltr2 = await pricing.getServerPricing("ltr2");
  expect(ltr2.offers.length === 2, `exact dedupe keeps 2 durations, got ${ltr2.offers.length}`);
  expect(ltr2.offers.find((o) => o.durationLabel === "1 day").providerItemRef === "b", "cheapest exact variant wins");
});

await test("simulated: every server has demo offers, refundable, capabilities sane", async () => {
  const pricing = pricingWith({ default: new SimulatedNumberProvider() });
  const catalog = await pricing.buildCatalogResponse();
  for (const id of ["all-in-one", "ltr1", "ltr2", "str1", "str2", "global"]) {
    expect(catalog.catalog.servers[id].offerCount > 0, `${id} demo offers`);
    expect(catalog.catalog.servers[id].source === "simulated", `${id} labelled simulated`);
  }
  expect(catalog.servers.every((x) => x.refundable === true), "simulated refundable");
  expect(catalog.catalog.servers.ltr1.capabilities.cardTypes.length === 2, "simulated card types labelled demo");
  expect(catalog.catalog.servers.ltr2.offers.some((o) => o.durationLabel === "30 days"), "simulated durations");
});

// --- Surcharges / quantity / partial ---

await test("surcharges: ltr1 validity +10%, STR state+area stack +40%, shown = charged", async () => {
  const map = {
    ltr1: mockProvider({ id: "apicc", offers: apiccOffers }),
    str1: mockProvider({ id: "icksms", offers: icksmsOffers }),
  };
  const pricing = pricingWith(map);
  // WhatsApp physical first-time: 10 CNY * 0.14 * 1.2 = $1.68; +10% = $1.85.
  const ltr1Quote = await pricing.quoteOffer({ serverId: "ltr1", serviceId: "whatsapp", countryCode: "US", cardType: "first-time", validity: "15-30" });
  expect(ltr1Quote.unitPrice === 1.85 && ltr1Quote.surchargePercent === 10, `ltr1 quote=${ltr1Quote.unitPrice}`);
  // STR1 WhatsApp $1.20 base; state WI + area 262 = +40% => $1.68.
  const strQuote = await pricing.quoteOffer({ serverId: "str1", serviceId: "whatsapp", countryCode: "US", state: "WI", areaCodes: ["262"] });
  expect(strQuote.unitPrice === 1.68 && strQuote.surchargePercent === 40, `str quote=${strQuote.unitPrice}`);
  const areaOnly = await pricing.quoteOffer({ serverId: "str1", serviceId: "whatsapp", countryCode: "US", areaCodes: ["262"] });
  expect(areaOnly.unitPrice === 1.44 && areaOnly.surchargePercent === 20, "area only +20");
  let threw = null;
  try {
    await pricing.quoteOffer({ serverId: "str1", serviceId: "whatsapp", countryCode: "US", validity: "15-30" });
  } catch (e) { threw = e; }
  expect(threw && threw.status === 400, "validity on STR rejected honestly");
});

await test("quantity partial: charge only fulfilled, partialFailure honest; zero fulfilled = error", async () => {
  const partial = mockProvider({
    offers: icksmsOffers,
    rentNumbers: async (input) => [
      { providerActivationId: "a1", number: "+12625550101", expiresAt: null, price: 1 },
      { providerActivationId: "a2", number: "+12625550102", expiresAt: null, price: 1 },
    ],
  });
  const map = { ltr2: partial };
  const result = await executeBuy(
    { serverId: "ltr2", serviceId: "whatsapp", countryCode: "US", quantity: 3 },
    { pricing: pricingWith(map), providerForServer: (id) => map[id] },
  );
  expect(result.requestedQuantity === 3 && result.fulfilledQuantity === 2, "partial counts");
  expect(result.chargedTotal === round2(result.unitPrice * 2), `charged only fulfilled: ${result.chargedTotal}`);
  expect(result.partialFailure && result.partialFailure.includes("2 of 3"), `partialFailure=${result.partialFailure}`);

  const empty = mockProvider({ offers: icksmsOffers, rentNumbers: async () => [] });
  let threw = null;
  try {
    await executeBuy(
      { serverId: "ltr2", serviceId: "whatsapp", countryCode: "US", quantity: 2 },
      { pricing: pricingWith({ ltr2: empty }), providerForServer: () => empty },
    );
  } catch (e) { threw = e; }
  expect(threw && threw.status === 409 && threw.message.includes("not charged"), `zero fulfilled: ${threw?.message}`);
});

function round2(n) { return Math.round(n * 100) / 100; }

// --- Combo / multiple / specific ---

await test("combo: sum costs markup once + validity, one number, exact app ids", async () => {
  let rentInput = null;
  const apicc = mockProvider({
    id: "apicc",
    offers: apiccOffers,
    rentNumbers: async (input) => {
      rentInput = input;
      return [{ providerActivationId: "combo-1", number: "+12625550199", expiresAt: null, price: input.expectedProviderPrice }];
    },
  });
  const map = { ltr1: apicc };
  const deps = { pricing: pricingWith(map), providerForServer: (id) => map[id] };
  // WhatsApp 10 + Telegram 10 CNY = 20 * 0.14 * 1.2 = $3.36; validity +10% = $3.70.
  const result = await executeBuy(
    { serverId: "all-in-one", orderType: "combo", comboServiceIds: ["whatsapp", "telegram"], countryCode: "US", cardType: "first-time", validity: "15-30" },
    deps,
  );
  expect(result.fulfilledQuantity === 1 && result.chargedTotal === 3.7, `combo total=${result.chargedTotal}`);
  expect(rentInput.comboProviderItemRefs.join(",") === "101,401", `combo refs=${rentInput.comboProviderItemRefs}`);
  expect(result.items[0].providerPrice === 20, "combo provider cost recorded summed");
  expect(result.items[0].serviceLabel === "WhatsApp + Telegram", "combo label");

  for (const [body, label] of [
    [{ serverId: "str1", orderType: "combo", comboServiceIds: ["whatsapp", "telegram"] }, "combo on str1"],
    [{ serverId: "ltr1", orderType: "combo", comboServiceIds: ["whatsapp", "telegram"], quantity: 2 }, "combo quantity 2"],
    [{ serverId: "ltr1", orderType: "combo", comboServiceIds: ["whatsapp"] }, "combo one service"],
  ]) {
    let threw = null;
    try { await executeBuy(body, deps); } catch (e) { threw = e; }
    expect(threw && threw.status === 400, `${label} rejected pre-charge`);
  }
});

await test("combo unsupported provider: honest pre-charge error, no rent call", async () => {
  let rents = 0;
  const icksms = mockProvider({
    id: "icksms",
    offers: [offer({ numberType: "physical", cardType: null }), offer({ serviceId: "telegram", serviceName: "Telegram", numberType: "physical" })],
    rentNumbers: async () => { rents++; return []; },
  });
  let threw = null;
  try {
    await executeBuy(
      { serverId: "ltr1", orderType: "combo", comboServiceIds: ["whatsapp", "telegram"], countryCode: "US" },
      { pricing: pricingWith({ ltr1: icksms }), providerForServer: () => icksms },
    );
  } catch (e) { threw = e; }
  expect(threw && threw.status === 400 && rents === 0, `unsupported combo: ${threw?.message}, rents=${rents}`);
});

await test("multiple str2: quantity per service, cap 20, partial honesty", async () => {
  const str2 = mockProvider({
    offers: icksmsOffers,
    rentNumbers: async (input) => {
      if (input.serviceId === "telegram") throw new Error("no stock");
      return Array.from({ length: input.quantity }, (_, i) => ({
        providerActivationId: `m-${i}`, number: `+1262555010${i}`, expiresAt: null, price: 1.1,
      }));
    },
  });
  const map = { str2 };
  const deps = { pricing: pricingWith(map), providerForServer: (id) => map[id] };
  const result = await executeBuy(
    { serverId: "str2", orderType: "multiple", serviceIds: ["whatsapp", "telegram"], quantity: 2, countryCode: "US" },
    deps,
  );
  expect(result.requestedQuantity === 4 && result.fulfilledQuantity === 2, "multiple counts");
  expect(result.partialFailure && result.partialFailure.includes("Telegram"), `partial=${result.partialFailure}`);
  expect(result.chargedTotal === round2(result.items[0].unitPrice * 2), "charged fulfilled only");

  let threw = null;
  try {
    await executeBuy(
      { serverId: "str2", orderType: "multiple", serviceIds: ["whatsapp", "telegram"], quantity: 11 },
      deps,
    );
  } catch (e) { threw = e; }
  expect(threw && threw.status === 400, "multiple cap 20 enforced");
  threw = null;
  try {
    await executeBuy({ serverId: "ltr2", orderType: "multiple", serviceIds: ["whatsapp", "telegram"] }, deps);
  } catch (e) { threw = e; }
  expect(threw && threw.status === 400, "multiple only on str2");
});

await test("specific buy: 400, never rents; check-specific reports prefix stock, no guarantee", async () => {
  let rents = 0;
  const str2 = mockProvider({
    offers: icksmsOffers,
    rentNumbers: async () => { rents++; return []; },
    listPrefixes: async () => [
      { prefix: "1262", areaCode: "262", city: null, state: null, zipPrefixes: [], stock: 147 },
      { prefix: "1414", areaCode: "414", city: null, state: null, zipPrefixes: [], stock: 20 },
    ],
  });
  const map = { str2 };
  const pricing = pricingWith(map);
  let threw = null;
  try {
    await executeBuy(
      { serverId: "str2", orderType: "specific", specificNumber: "+12625550100", serviceId: "whatsapp" },
      { pricing, providerForServer: (id) => map[id] },
    );
  } catch (e) { threw = e; }
  expect(threw && threw.status === 400 && rents === 0, "specific buy rejected, no rent");

  const check = await pricing.checkSpecificNumber({
    serverId: "str2", phone: "+1 (262) 555-0100", serviceId: "whatsapp", countryCode: "US",
  });
  expect(check.canGuarantee === false && check.exactAvailable === null, "no guarantee");
  expect(check.areaCode === "262" && check.prefixStock === 147, `prefix stock=${JSON.stringify(check)}`);
});

// --- Prefixes ---

await test("prefix parsing: loose shapes, stock only as reported", () => {
  const a = parseProviderPrefixes({ prefixes: [{ prefix: "1262", available_count: 147 }, "1414"] });
  expect(a.length === 2 && a[0].stock === 147 && a[0].areaCode === "262" && a[1].stock === null, JSON.stringify(a));
  const b = parseProviderPrefixes({ data: { list: [{ area_code: "262", num: 5, city: "Racine", state: "WI" }] } });
  expect(b[0].prefix === "262" && b[0].stock === 5 && b[0].city === "Racine", JSON.stringify(b));
  const c = parseProviderPrefixes({ "1262": 147, "1414": { stock: 3 } });
  expect(c.length === 2 && c.find((p) => p.prefix === "1414").stock === 3, JSON.stringify(c));
});

await test("prefix endpoint logic: enrichment from reference, unknown stays null", async () => {
  const str1 = mockProvider({
    offers: icksmsOffers,
    listPrefixes: async () => [
      { prefix: "1262", areaCode: "262", city: null, state: null, zipPrefixes: [], stock: 147 },
      { prefix: "1999", areaCode: "999", city: null, state: null, zipPrefixes: [], stock: null },
    ],
  });
  const pricing = pricingWith({ str1 });
  const result = await pricing.getPrefixes({ serverId: "str1", serviceId: "whatsapp", countryCode: "US" });
  expect(result.supported === true && result.note === null, "supported");
  const racine = result.prefixes.find((p) => p.areaCode === "262");
  expect(racine.city === "Racine" && racine.state === "WI" && racine.zipPrefixes.length > 0 && racine.stock === 147, JSON.stringify(racine));
  const unknown = result.prefixes.find((p) => p.areaCode === "999");
  expect(unknown.city === null && unknown.state === null && unknown.zipPrefixes.length === 0 && unknown.stock === null, "unknown not invented");
  const noOffer = await pricing.getPrefixes({ serverId: "all-in-one" });
  expect(noOffer.supported === false && noOffer.prefixes.length === 0, "all-in-one without offer unsupported honestly");
});

// --- Provider rent/prefix wire shapes (mocked fetch) ---

await test("icksms rentNumbers: quantity+prefixes+min_quantity body, multiple parsed, price split", async () => {
  const originalFetch = globalThis.fetch;
  let sent = null;
  globalThis.fetch = async (url, opts) => {
    sent = { url: String(url), body: JSON.parse(opts.body) };
    return new Response(JSON.stringify({
      ok: true, order_id: "ord-1", charged_amount_usdt: 3,
      numbers: [
        { number: "+12625550101", expires_at_ts: 1893456000 },
        { number: "+12625550102", expires_at_ts: 1893456000 },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const provider = new IckSmsProvider("https://icksms.com", "test-key");
    const rented = await provider.rentNumbers({
      service: "WhatsApp", countryCode: "US", serverId: "str1",
      providerItemRef: "wa-tmo-7", quantity: 3, areaCodes: ["262", "1414"],
    });
    expect(sent.body.quantity === 3 && sent.body.min_quantity === 1, JSON.stringify(sent.body));
    expect(sent.body.prefixes.join(",") === "1262,1414", `prefixes=${sent.body.prefixes}`);
    expect(rented.length === 2 && rented[0].price === 1.5, "partial parse + price split");
    expect(rented[0].providerActivationId === "+12625550101", "multi polls by number");
    expect(rented[0].expiresAt === 1893456000000, "expiry parsed");
  } finally { globalThis.fetch = originalFetch; }
});

await test("icksms listPrefixes: prefix-options endpoint with item_key", async () => {
  const originalFetch = globalThis.fetch;
  let url = "";
  globalThis.fetch = async (u) => {
    url = String(u);
    return new Response(JSON.stringify({ ok: true, prefixes: [{ prefix: "1262", available_count: 147 }] }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const prefixes = await new IckSmsProvider("https://icksms.com", "test-key")
      .listPrefixes({ providerItemRef: "wa-tmo-7" });
    expect(url.includes("/api/v1/numbers/prefix-options?item_key=wa-tmo-7"), url);
    expect(prefixes[0].stock === 147 && prefixes[0].areaCode === "262", JSON.stringify(prefixes));
  } finally { globalThis.fetch = originalFetch; }
});

await test("api.cc rentNumbers: num/type3/prefix comma/expiry3 + combo app_ids", async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({
      code: 1, msg: "ok", data: {
        ordernum: "ORD1",
        list: [
          { tel: "+12625550101", token: "tok1", end_time: "2027-01-01 00:00:00" },
          { tel: "+12625550102", token: "tok2", end_time: "2027-01-01 00:00:00" },
        ],
      },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const provider = new ApiCcProvider("https://api.cc", "test-token");
    const rented = await provider.rentNumbers({
      service: "WhatsApp", countryCode: "US", serverId: "ltr1",
      providerItemRef: "102", expectedProviderPrice: 8, quantity: 2,
      cardType: "renewal", validity: "15-30", areaCodes: ["262", "414"],
    });
    expect(bodies[0].num === 2 && bodies[0].app_id === 102 && bodies[0].type === 3, JSON.stringify(bodies[0]));
    expect(bodies[0].prefix === "262,414" && bodies[0].expiry === 3, JSON.stringify(bodies[0]));
    expect(rented.length === 2 && rented[0].price === 8 && rented[0].expiresAt > Date.now(), "parsed multiple + expiry");
    await provider.rentNumbers({
      service: "WhatsApp", countryCode: "US", serverId: "ltr1",
      providerItemRef: "101", comboProviderItemRefs: ["101", "401"], quantity: 1,
    });
    expect(bodies[1].app_ids.join(",") === "101,401" && bodies[1].num === 1, JSON.stringify(bodies[1]));
  } finally { globalThis.fetch = originalFetch; }
});

await test("api.cc listPrefixes: buy/prefix body {app_id,type,expiry}", async () => {
  const originalFetch = globalThis.fetch;
  let sent = null;
  globalThis.fetch = async (url, opts) => {
    sent = { url: String(url), body: JSON.parse(opts.body) };
    return new Response(JSON.stringify({ code: 1, msg: "ok", data: { list: [{ prefix: "262", num: 147 }] } }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const prefixes = await new ApiCcProvider("https://api.cc", "test-token")
      .listPrefixes({ providerItemRef: "101", cardType: "renewal", validity: "15-30" });
    expect(sent.url.includes("/api/v1/buy/prefix"), sent.url);
    expect(sent.body.app_id === 101 && sent.body.type === 3 && sent.body.expiry === 3, JSON.stringify(sent.body));
    expect(prefixes[0].stock === 147, JSON.stringify(prefixes));
  } finally { globalThis.fetch = originalFetch; }
});

// --- Expiry ---

await test("expiry: provider end time wins when future, else 20-minute fallback", () => {
  const now = 1_700_000_000_000;
  expect(activationExpiryMs(now + 7 * 24 * 3600 * 1000, now) === now + 7 * 24 * 3600 * 1000, "future provider expiry");
  expect(activationExpiryMs(now - 1000, now) === now + 20 * 60 * 1000, "past provider expiry falls back");
  expect(activationExpiryMs(null, now) === now + 20 * 60 * 1000, "simulated fallback");
});

// --- FX ---

await test("fx: primary Frankfurter success + 6h cache single-flight", async () => {
  let now = 1_000_000;
  let calls = 0;
  const fx = new ApiccFxService({
    liveEnabled: true,
    now: () => now,
    fetchFn: async (url) => {
      calls++;
      expect(String(url).includes("api.frankfurter.app"), `primary first: ${url}`);
      return new Response(JSON.stringify({ rates: { USD: 0.137 } }), { status: 200 });
    },
  });
  const [a, b] = await Promise.all([fx.getRate(), fx.getRate()]);
  expect(a.rate === 0.137 && a.source === "frankfurter" && a.fetchedAt, JSON.stringify(a));
  expect(b.rate === 0.137 && calls === 1, "single-flight");
  now += 5 * 3600 * 1000;
  await fx.getRate();
  expect(calls === 1, "cached within 6h");
  now += 2 * 3600 * 1000;
  await fx.getRate();
  expect(calls === 2, "refetch after TTL");
});

await test("fx: fallback chain to open.er-api, then stale-on-error, env before any success", async () => {
  let now = 1_000_000;
  let mode = "fallback";
  const fx = new ApiccFxService({
    liveEnabled: true,
    now: () => now,
    envRate: 0.14,
    fetchFn: async (url) => {
      if (String(url).includes("frankfurter")) throw new Error("down");
      if (mode === "down") throw new Error("down");
      return new Response(JSON.stringify({ rates: { USD: 0.138 } }), { status: 200 });
    },
  });
  const first = await fx.getRate();
  expect(first.rate === 0.138 && first.source === "open-er-api", JSON.stringify(first));
  now += 7 * 3600 * 1000;
  mode = "down";
  const stale = await fx.getRate();
  expect(stale.rate === 0.138 && stale.source === "stale" && stale.fetchedAt === first.fetchedAt, JSON.stringify(stale));

  const never = new ApiccFxService({
    liveEnabled: true,
    envRate: 0.14,
    fetchFn: async () => { throw new Error("down"); },
  });
  const env = await never.getRate();
  expect(env.rate === 0.14 && env.source === "env" && env.fetchedAt === null, JSON.stringify(env));
});

await test("fx: APICC_FX_LIVE=0 env-only mode never fetches", async () => {
  let calls = 0;
  const fx = new ApiccFxService({
    liveEnabled: false,
    envRate: 0.15,
    fetchFn: async () => { calls++; throw new Error("must not fetch"); },
  });
  const rate = await fx.getRate();
  expect(rate.rate === 0.15 && rate.source === "env" && rate.liveEnabled === false && calls === 0, JSON.stringify(rate));
});

await test("fx conversion in pricing + expectedTotal price_changed before rent", async () => {
  let rents = 0;
  const apicc = mockProvider({
    id: "apicc",
    offers: apiccOffers,
    rentNumbers: async () => { rents++; return [{ providerActivationId: "x", number: "+12625550101", expiresAt: null, price: 10 }]; },
  });
  const map = { ltr1: apicc };
  // Live rate 0.20: 10 CNY * 0.20 * 1.2 = $2.40.
  const pricing = new PricingService({
    providerForServer: (id) => map[id],
    fx: { getRate: async () => ({ rate: 0.2, source: "frankfurter", fetchedAt: new Date().toISOString(), liveEnabled: true }) },
  });
  const quote = await pricing.quoteOffer({ serverId: "ltr1", serviceId: "whatsapp", countryCode: "US", cardType: "first-time" });
  expect(quote.unitPrice === 2.4, `fx quote=${quote.unitPrice}`);

  let threw = null;
  try {
    await executeBuy(
      { serverId: "ltr1", serviceId: "whatsapp", countryCode: "US", cardType: "first-time", expectedTotal: 1.68 },
      { pricing, providerForServer: (id) => map[id] },
    );
  } catch (e) { threw = e; }
  expect(threw && threw.status === 409 && threw.code === "price_changed" && threw.currentTotal === 2.4, `price_changed: ${JSON.stringify(threw)}`);
  expect(rents === 0, "no rent on price change");

  const ok = await executeBuy(
    { serverId: "ltr1", serviceId: "whatsapp", countryCode: "US", cardType: "first-time", expectedTotal: 2.4 },
    { pricing, providerForServer: (id) => map[id] },
  );
  expect(ok.chargedTotal === 2.4 && rents === 1, "matching expectedTotal buys at current rate");
});

// --- Legacy buy ---

await test("legacy buy serverId real-sim rents from ltr2 scope", async () => {
  const ltr2 = mockProvider({ offers: icksmsOffers });
  const result = await executeBuy(
    { serverId: "real-sim", serviceId: "whatsapp", countryCode: "US" },
    { pricing: pricingWith({ ltr2 }), providerForServer: () => ltr2 },
  );
  expect(result.items[0].serverId === "ltr2" && result.items[0].serverName === "LTR 2 - Real SIM", "canonical stored server");
});


await test("all-in-one validity resolves to LTR1 offer; combo primary via offerId", async () => {
  const apicc = mockProvider({ id: "apicc", offers: apiccOffers });
  const icksms = mockProvider({ id: "icksms", offers: icksmsOffers });
  const map = { ltr1: apicc, global: apicc, ltr2: icksms, str1: icksms, str2: icksms };
  const pricing = pricingWith(map);
  const quote = await pricing.quoteOffer({
    serverId: "all-in-one", serviceId: "whatsapp", countryCode: "US",
    cardType: "first-time", validity: "15-30",
  });
  expect(quote.offer.serverId === "ltr1" && quote.surchargePercent === 10, `all-in-one validity -> ${quote.offer.serverId}`);
  const catalog = await pricing.buildCatalogResponse();
  const primary = catalog.catalog.servers.ltr1.offers.find(
    (o) => o.serviceId === "whatsapp" && o.countryCode === "US" && o.cardType === "first-time",
  );
  const result = await executeBuy(
    { serverId: "all-in-one", orderType: "combo", offerId: primary.offerId, comboServiceIds: ["telegram"] },
    { pricing, providerForServer: (id) => map[id] },
  );
  expect(result.fulfilledQuantity === 1 && result.items[0].serviceLabel === "WhatsApp + Telegram", "combo offerId primary");
});

console.log(`\nPhase 1 tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.log(`Failures: ${failures.join("; ")}`);
  process.exit(1);
}
