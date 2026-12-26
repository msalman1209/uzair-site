// Mocked tests for IckSmsProvider — NO real network calls, NO key, NO purchases.
// Run: npm run test:provider   (loads the TS provider via `node --import tsx`)
// Every test stubs global fetch, so nothing ever reaches icksms.com.
//
// The provider is tested against the REAL icksms customer API shapes from
// https://icksms.com/app/apidoc (2026-12-05): balance via /api/open/stock,
// market via /api/v1/projects/market, buy via /api/open/buy, code via
// /api/open/code, numbers via /api/open/numbers. There is NO cancel endpoint.
import { IckSmsProvider, toServiceSlug, ENDPOINTS } from "../src/providers/icksms.ts";
import { ProviderError } from "../src/providers/types.ts";

const FAKE_KEY = "test-key-abc123";
let passed = 0;
let failed = 0;
const failures = [];

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

let fetchCalls = [];
let fetchHandler = null;
globalThis.fetch = async (url, opts) => {
  fetchCalls.push({ url: String(url), opts });
  if (!fetchHandler) throw new Error("fetch called with no handler set");
  return fetchHandler(url, opts);
};

function provider() {
  return new IckSmsProvider("https://icksms.com", FAKE_KEY);
}

async function test(name, fn) {
  fetchCalls = [];
  fetchHandler = null;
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

function parseUrl(call) {
  return new URL(call.url);
}

/** Market payload in the REAL live shape (verify-provider, 2026-12-26):
 * tier price/available_count/min_days/max_days/label, carrier countries. */
function marketPayload() {
  return {
    ok: true,
    total: 6,
    rows: [
      {
        item_key: "wa-usa", name: "WhatsApp", description: "WhatsApp OTP",
        country: "USA T-Mobile", days_label: "2-30 days", available_count: 10, unit_price: 0.45,
        price_tiers: [
          { item_key: "wa-usa-2d", label: "2-10 days", price: 0.45, available_count: 4, min_days: 2, max_days: 10 },
          { item_key: "wa-usa-7d", label: "11-20 days", price: 0.9, available_count: 6, min_days: 11, max_days: 20 },
          { item_key: "wa-usa-30d", label: "21-30 days", price: 0.2, available_count: 0, min_days: 21, max_days: 30 },
        ],
      },
      {
        item_key: "tg-usa", name: "Telegram", description: "Telegram OTP",
        country: "USA Verizon", days_label: "2-30 days", available_count: 5, unit_price: 0.3,
        price_tiers: [
          { item_key: "tg-usa-2d", label: "2-10 days", price: 0.3, available_count: 5, min_days: 2, max_days: 10 },
        ],
      },
      {
        item_key: "wa-gb", name: "WhatsApp", description: "WhatsApp OTP",
        country: "UK-3UK", days_label: "2-30 days", available_count: 3, unit_price: 0.6,
        price_tiers: [
          { item_key: "wa-gb-2d", label: "2-10 days", price: 0.6, available_count: 3, min_days: 2, max_days: 10 },
        ],
      },
      {
        item_key: "chatgpt-usa", name: "OpenAI/ChatGPT", description: "ChatGPT OTP",
        country: "USA T-Mobile", days_label: "2-30 days", available_count: 14336, unit_price: 0.15,
        price_tiers: [
          { item_key: "chatgpt-usa-2d", label: "2-10 days", price: 0.15, available_count: 14336, min_days: 2, max_days: 10 },
          { item_key: "chatgpt-usa-20d", label: "11-20 days", price: 0.2, available_count: 8816, min_days: 11, max_days: 20 },
        ],
      },
      {
        item_key: "gmail-usa", name: "Gmail/Google/Youtube", description: "Google OTP",
        country: "USA T-Mobile", days_label: "2-30 days", available_count: 100, unit_price: 0.38,
        price_tiers: [
          { item_key: "gmail-usa-2d", label: "2-10 days", price: 0.38, available_count: 100, min_days: 2, max_days: 10 },
        ],
      },
      {
        item_key: "temu-id", name: "Temu", description: "Temu OTP",
        country: "印度尼西亚", days_label: "2-30 days", available_count: 50, unit_price: 0.15,
        price_tiers: [
          { item_key: "temu-id-2d", label: "2-10 days", price: 0.15, available_count: 50, min_days: 2, max_days: 10 },
        ],
      },
    ],
  };
}

function buyPayload(overrides = {}) {
  return {
    ok: true,
    order_id: "ord-987",
    client_request_id: "ick-xyz",
    idempotent_replay: false,
    numbers: [
      {
        number: "+15715550100",
        number_str: "15715550100",
        item_key: "wa-usa-2d",
        sms_link: "https://icksms.com/app/sms/ord-987",
        expires_at: "2026-12-09T12:00:00Z",
        expires_at_ts: 1765272000,
        status: "active",
        created_at: "2026-12-07T12:00:00Z",
      },
    ],
    balance_usdt: 1.16,
    charged_amount_usdt: 0.45,
    unit_price: 0.45,
    count: 1,
    total_cost: 0.45,
    ...overrides,
  };
}

console.log("IckSmsProvider mocked tests (no real network):");

// 1. Balance comes from GET /api/open/stock as balance_usdt
await test("getBalance reads balance_usdt from /api/open/stock", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, balance_usdt: 1.16 });
  const b = await provider().getBalance();
  expect(b === 1.16, `expected 1.16, got ${b}`);
  expect(parseUrl(fetchCalls[0]).pathname === "/api/open/stock", `path=${fetchCalls[0].url}`);
});

// 2. ok:false + 402 -> insufficient_provider_balance with the detail message
await test("402 + {ok:false,detail} -> insufficient_provider_balance", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "insufficient funds" }, 402);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError, "not a ProviderError");
    expect(e.kind === "insufficient_provider_balance", `kind=${e.kind}`);
    expect(e.status === 402, `status=${e.status}`);
    expect(e.message.includes("insufficient funds"), `message=${e.message}`);
  }
});

// 3. 401 -> auth, 403 -> forbidden
await test("401 -> auth error", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "bad api key" }, 401);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "auth" && e.status === 401, `kind=${e.kind} status=${e.status}`);
  }
});
await test("403 -> forbidden error", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "risk control pause" }, 403);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "forbidden" && e.status === 403, `kind=${e.kind} status=${e.status}`);
  }
});

// 4. 429 + Retry-After -> rate_limited with retryAfterMs
await test("429 + Retry-After: 5 -> rate_limited, retryAfterMs 5000", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "slow down" }, 429, { "Retry-After": "5" });
  try {
    await provider().listServices();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "rate_limited", `kind=${e.kind}`);
    expect(e.retryAfterMs === 5000, `retryAfterMs=${e.retryAfterMs}`);
  }
});

// 5. 409 -> no_stock
await test("409 -> no_stock", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "insufficient stock" }, 409);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock" && e.status === 409, `kind=${e.kind} status=${e.status}`);
  }
});

// 6. rentNumber: market first, then buy the cheapest available tier
await test("rentNumber fetches market then buys cheapest available tier", async () => {
  let sentBody = null;
  fetchHandler = async (url, opts) => {
    if (String(url).includes("/api/v1/projects/market")) return jsonResponse(marketPayload());
    sentBody = JSON.parse(opts.body);
    return jsonResponse(buyPayload());
  };
  const r = await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
  expect(fetchCalls.length === 2, `expected 2 calls, got ${fetchCalls.length}`);
  expect(parseUrl(fetchCalls[0]).pathname === "/api/v1/projects/market", `first call=${fetchCalls[0].url}`);
  expect(parseUrl(fetchCalls[1]).pathname === "/api/open/buy", `second call=${fetchCalls[1].url}`);
  expect(sentBody.item_key === "wa-usa-2d", `item_key=${sentBody.item_key} (cheapest available tier)`);
  expect(sentBody.quantity === 1, `quantity=${sentBody.quantity}`);
  expect(typeof sentBody.client_request_id === "string" && /^[A-Za-z0-9._:-]{8,64}$/.test(sentBody.client_request_id), `client_request_id=${sentBody.client_request_id}`);
  expect(r.providerActivationId === "ord-987", `id=${r.providerActivationId}`);
  expect(r.number === "+15715550100", `number=${r.number}`);
  expect(r.price === 0.45, `price=${r.price}`);
  expect(r.expiresAt === 1765272000 * 1000, `expiresAt=${r.expiresAt}`);
});

// 7. rentNumber picks the GB tier for country GB (country matching)
await test("rentNumber matches country (GB -> United Kingdom row)", async () => {
  let sentBody = null;
  fetchHandler = async (url, opts) => {
    if (String(url).includes("/api/v1/projects/market")) return jsonResponse(marketPayload());
    sentBody = JSON.parse(opts.body);
    return jsonResponse(buyPayload({ numbers: [{ number: "+447700900123", number_str: "447700900123", item_key: "wa-gb-2d", expires_at_ts: 1765272000, status: "active" }] }));
  };
  const r = await provider().rentNumber({ service: "WhatsApp", countryCode: "GB", serverId: "global" });
  expect(sentBody.item_key === "wa-gb-2d", `item_key=${sentBody.item_key}`);
  expect(r.number === "+447700900123", `number=${r.number}`);
});

// 8. rentNumber with no matching service/country -> no_stock, buy never called
await test("rentNumber with unknown service -> no_stock, no buy call", async () => {
  fetchHandler = async () => jsonResponse(marketPayload());
  try {
    await provider().rentNumber({ service: "NoSuchApp", countryCode: "US", serverId: "global" });
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock", `kind=${e.kind}`);
    expect(fetchCalls.length === 1, `expected only the market call, got ${fetchCalls.length}`);
  }
});

// 9. rentNumber with matching row but no available tier -> no_stock
await test("rentNumber with no available tier -> no_stock", async () => {
  const payload = marketPayload();
  payload.rows = payload.rows.map((r) => ({
    ...r,
    price_tiers: r.price_tiers.map((t) => ({ ...t, available_count: 0 })),
  }));
  fetchHandler = async () => jsonResponse(payload);
  try {
    await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock", `kind=${e.kind}`);
    expect(fetchCalls.length === 1, `expected only the market call, got ${fetchCalls.length}`);
  }
});

// 10. getSms via /api/open/code with order_id + wait, code field -> received
await test("getSms polls /api/open/code?order_id=&wait= and returns code", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, has_sms: true, code: "123456" });
  const sms = await provider().getSms("ord-987");
  expect(sms.status === "received" && sms.code === "123456", JSON.stringify(sms));
  const u = parseUrl(fetchCalls[0]);
  expect(u.pathname === "/api/open/code", `path=${u.pathname}`);
  expect(u.searchParams.get("order_id") === "ord-987", `order_id=${u.searchParams.get("order_id")}`);
  expect(u.searchParams.get("wait") === "5", `wait=${u.searchParams.get("wait")}`);
});

// 11. getSms reads latest_code and extracts a code from latest_sms text
await test("getSms reads latest_code field", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, has_sms: true, latest_code: "654321" });
  const sms = await provider().getSms("ord-987");
  expect(sms.status === "received" && sms.code === "654321", JSON.stringify(sms));
});
await test("getSms extracts code from latest_sms text", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, has_sms: true, latest_sms: "Your WhatsApp code is 789012. Do not share it." });
  const sms = await provider().getSms("ord-987");
  expect(sms.status === "received" && sms.code === "789012", JSON.stringify(sms));
});

// 12. getSms without an SMS -> waiting
await test("getSms with has_sms false -> waiting", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, has_sms: false });
  const sms = await provider().getSms("ord-987");
  expect(sms.status === "waiting" && sms.code === null, JSON.stringify(sms));
});

// 13. getNumber looks the order up in /api/open/numbers
await test("getNumber finds order in /api/open/numbers list", async () => {
  fetchHandler = async () =>
    jsonResponse({ ok: true, items: [{ order_id: "ord-987", number: "+15715550100", latest_sms: null, latest_code: null, has_sms: false, status: "active" }] });
  const item = await provider().getNumber("ord-987");
  expect(item.order_id === "ord-987", `order_id=${item.order_id}`);
  expect(parseUrl(fetchCalls[0]).pathname === "/api/open/numbers", `path=${fetchCalls[0].url}`);
});
await test("getNumber with unknown order -> not_found", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, items: [] });
  try {
    await provider().getNumber("ord-nope");
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "not_found", `kind=${e.kind}`);
  }
});

// 14. listCountries derives distinct countries from the market rows
await test("listCountries derives distinct countries from market", async () => {
  fetchHandler = async () => jsonResponse(marketPayload());
  const countries = await provider().listCountries();
  expect(Array.isArray(countries) && countries.length === 3, `countries=${JSON.stringify(countries)}`);
  expect(countries.some((c) => c.code === "US" && c.name === "United States"), `countries=${JSON.stringify(countries)}`);
  expect(countries.some((c) => c.code === "GB" && c.name === "United Kingdom"), `countries=${JSON.stringify(countries)}`);
  expect(countries.some((c) => c.code === "ID" && c.name === "Indonesia"), `countries=${JSON.stringify(countries)}`);
});

// 15. cancelActivation: no endpoint — throws not_supported WITHOUT any fetch call
await test("cancelActivation throws not_supported and makes no network call", async () => {
  fetchHandler = async () => jsonResponse({ ok: true });
  try {
    await provider().cancelActivation("ord-987");
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "not_supported", `kind=${e.kind}`);
    expect(fetchCalls.length === 0, `expected 0 fetch calls, got ${fetchCalls.length}`);
  }
});

// 16. Network failure -> unavailable, key never in the message
await test("network failure -> unavailable, key never leaked in message", async () => {
  fetchHandler = async () => {
    throw new Error("ECONNREFUSED");
  };
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "unavailable", `kind=${e.kind}`);
    expect(!e.message.includes(FAKE_KEY), "key leaked into error message!");
  }
});

// 17. Auth header is sent, key never in URL
await test("requests send X-Api-Key header and never put the key in the URL", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, balance_usdt: 1 });
  await provider().getBalance();
  const call = fetchCalls[0];
  expect(call.opts.headers["X-Api-Key"] === FAKE_KEY, "X-Api-Key header missing/wrong");
  expect(!call.url.includes(FAKE_KEY), "key leaked into URL!");
});

// 18. Service slug mapping
await test("toServiceSlug mapping", async () => {
  expect(toServiceSlug("WhatsApp") === "whatsapp", "WhatsApp");
  expect(toServiceSlug("Telegram") === "telegram", "Telegram");
  expect(toServiceSlug("X (Twitter)") === "twitter", "X (Twitter)");
  expect(toServiceSlug("Cash App") === "cash-app", "Cash App");
  expect(toServiceSlug("Epic Games") === "epic-games", "Epic Games");
  expect(toServiceSlug("OpenAI") === "openai", "OpenAI");
});

// 19. isConfigured honours the key
await test("isConfigured: no key -> false, key -> true", async () => {
  expect(new IckSmsProvider("https://icksms.com", "").isConfigured() === false, "empty key should be unconfigured");
  expect(new IckSmsProvider("https://icksms.com", FAKE_KEY).isConfigured() === true, "key should be configured");
});

// 20. Throttle: back-to-back calls are spaced ~100ms
await test("throttle spaces calls by ~100ms", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, balance_usdt: 1 });
  const p = provider();
  const t0 = Date.now();
  await p.getBalance();
  await p.getBalance();
  const elapsed = Date.now() - t0;
  expect(elapsed >= 80, `two calls took only ${elapsed}ms, expected >= ~100ms gap`);
});

// 21. ENDPOINTS map uses the real paths (and has no cancel entry)
await test("ENDPOINTS map uses real icksms paths, no cancel", async () => {
  expect(ENDPOINTS.balance === "/api/open/stock", `balance=${ENDPOINTS.balance}`);
  expect(ENDPOINTS.services === "/api/v1/projects/market", `services=${ENDPOINTS.services}`);
  expect(ENDPOINTS.rentNumber === "/api/open/buy", `rentNumber=${ENDPOINTS.rentNumber}`);
  expect(ENDPOINTS.getSms === "/api/open/code", `getSms=${ENDPOINTS.getSms}`);
  expect(ENDPOINTS.getNumber === "/api/open/numbers", `getNumber=${ENDPOINTS.getNumber}`);
  expect(!("cancelNumber" in ENDPOINTS) && !("cancel" in ENDPOINTS), "cancel must not be in ENDPOINTS");
});

// 22. debugPriceSample: raw field names/values for matching diagnosis, no key
await test("debugPriceSample shows raw market shape without leaking the key", async () => {
  fetchHandler = async () =>
    jsonResponse({
      ok: true,
      rows: [
        {
          item_key: "wa-us",
          name: "WhatsApp",
          project: "whatsapp",
          country: "USA T-Mobile",
          days_label: "2-10 days",
          available_count: 10,
          unit_price: 1.5,
          price_tiers: [{ item_key: "wa-us-2d", label: "2-10 days", price: 1.5, available_count: 10, min_days: 2, max_days: 10 }],
        },
      ],
    });
  const sample = await provider().debugPriceSample();
  expect(sample.includes("market payload top-level keys: ok, rows"), sample);
  expect(sample.includes("1 raw in payload.rows, 1 survive parseMarketRows()"), sample);
  expect(sample.includes("country=USA T-Mobile"), sample);
  expect(sample.includes("name=WhatsApp"), sample);
  expect(sample.includes("normalized dynamic offers: 1"), sample);
  expect(sample.includes("offer WhatsApp (US) price=1.5 USDT stock=10"), sample);
  expect(!sample.includes(FAKE_KEY), "debug sample must never contain the API key");
});

await test("listCatalogOffers: real live shape yields dynamic offers > 0", async () => {
  fetchHandler = async () => jsonResponse(marketPayload());
  const offers = await provider().listCatalogOffers();
  expect(offers.length === 8, `variant offers=${JSON.stringify(offers)}`);
  const wa = offers.filter((o) => o.serviceId === "whatsapp" && o.countryCode === "US").sort((a, b) => a.providerPrice - b.providerPrice)[0];
  expect(wa.carrierLabel === "T-Mobile" && wa.numberType === "physical" && wa.durationLabel === "2-10 days", `wa variant=${JSON.stringify(wa)}`);
  expect(offers.some((o) => o.carrierLabel === "Verizon"), "Verizon row retained for STR 2");
  expect(wa && wa.providerPrice === 0.45 && wa.stock === 4 && wa.providerItemRef === "wa-usa-2d", `wa=${JSON.stringify(wa)}`);
  const chatgpt = offers.find((o) => o.serviceId === "openai-chatgpt" && o.countryCode === "US");
  expect(chatgpt && chatgpt.serviceName === "OpenAI / ChatGPT" && chatgpt.providerPrice === 0.15, `chatgpt=${JSON.stringify(chatgpt)}`);
  const gmail = offers.find((o) => o.serviceId === "gmail-google-youtube");
  expect(gmail && gmail.countryCode === "US", `gmail=${JSON.stringify(gmail)}`);
  const temu = offers.find((o) => o.serviceId === "temu");
  expect(temu && temu.countryCode === "ID" && temu.countryName === "Indonesia", `temu=${JSON.stringify(temu)}`);
});

await test("rentNumber with exact providerItemRef buys that tier without market fetch", async () => {
  let sentBody = null;
  fetchHandler = async (url, opts) => {
    sentBody = JSON.parse(opts.body);
    return jsonResponse(buyPayload({ charged_amount_usdt: 0.9, unit_price: 0.9, total_cost: 0.9 }));
  };
  const r = await provider().rentNumber({
    serviceId: "whatsapp", service: "WhatsApp", countryCode: "US", serverId: "real-sim",
    providerItemRef: "wa-usa-7d", expectedProviderPrice: 0.9,
  });
  expect(fetchCalls.length === 1 && parseUrl(fetchCalls[0]).pathname === "/api/open/buy", `calls=${fetchCalls.map((c) => c.url)}`);
  expect(sentBody.item_key === "wa-usa-7d", `item_key=${sentBody.item_key}`);
  expect(r.price === 0.9, `price=${r.price}`);
});

console.log(`\n${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.log("Failed: " + failures.join(", "));
  process.exit(1);
}
