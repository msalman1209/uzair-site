// Mocked tests for ApiCcProvider — NO real network calls, NO token, NO purchases.
// Run: npm run test:provider   (loads the TS provider via `node --import tsx`)
// Every test stubs global fetch, so nothing ever reaches api.cc.
//
// The provider is tested against the REAL api.cc API v1 shapes from
// https://api.cc/user/account/apiDocs: envelope {code, msg, time, data}
// with code 1 = success (HTTP status is usually 200 even on errors),
// balance via /api/v1/profile/info, categories via /api/v1/app/cate,
// services via /api/v1/app/list, buy via /api/v1/buy/create, SMS via
// /api/record?token=<per-number token>, order records via
// /api/v1/order/api. There is NO cancel endpoint.
import { ApiCcProvider, ENDPOINTS, encodeActivationId, decodeActivationId } from "../src/providers/apicc.ts";
import { ProviderError } from "../src/providers/types.ts";

const FAKE_TOKEN = "test-token-xyz789";
let passed = 0;
let failed = 0;
const failures = [];

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

/** api.cc envelope: code 1 = success, 0 = failure, 401/429 special. */
function envelope(data, code = 1, msg = "ok") {
  return { code, msg, time: 1765272000, data };
}

let fetchCalls = [];
let fetchHandler = null;
globalThis.fetch = async (url, opts) => {
  fetchCalls.push({ url: String(url), opts });
  if (!fetchHandler) throw new Error("fetch called with no handler set");
  return fetchHandler(url, opts);
};

function provider() {
  return new ApiCcProvider("https://api.cc", FAKE_TOKEN);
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

function categoriesPayload() {
  return envelope({
    list: [
      { id: 8, name: "澳大利亚" },
      { id: 7, name: "印尼" },
      { id: 6, name: "英国" },
      { id: 4, name: "香港" },
      { id: 3, name: "加拿大" },
      { id: 5, name: "美国(实卡)" },
      { id: 2, name: "美国(虚拟卡)" },
    ],
    total: 7,
  });
}

function appsPayload() {
  return envelope({
    list: [
      { id: 101, cate_id: 2, name: "WhatsApp（无售后 可接语音 验证码）", name_en: "WhatsApp", price: 3.5, num: 10 },
      { id: 102, cate_id: 2, name: "WhatsApp（无售后）", name_en: "WhatsApp", price: 2.8, num: 4 },
      { id: 103, cate_id: 2, name: "WhatsApp（无售后）", name_en: "WhatsApp", price: 1.9, num: 0 },
      { id: 104, cate_id: 2, name: "Telegram飞机（不来码无售后）", name_en: "Telegram", price: 1.2, num: 7 },
    ],
    total: 4,
  });
}

function buyPayload(overrides = {}) {
  return envelope({
    ordernum: "ORD20261224001",
    api_count: 1,
    url_list: ["https://api.cc/api/record?token=tok-abc"],
    list: [
      {
        tel: "+15715550100",
        token: "tok-abc",
        end_time: "2026-12-25 12:00:00",
        api: "https://api.cc/api/record?token=tok-abc",
      },
    ],
    ...overrides,
  });
}

/** Route the three rentNumber calls (cate -> app/list -> buy/create). */
function rentHandler({ apps = appsPayload(), buy = buyPayload(), onList = null, onBuy = null } = {}) {
  return async (url, opts) => {
    const path = parseUrl({ url }).pathname;
    if (path === "/api/v1/app/cate") return jsonResponse(categoriesPayload());
    if (path === "/api/v1/app/list") {
      if (onList) onList(JSON.parse(opts.body));
      return jsonResponse(apps);
    }
    if (path === "/api/v1/buy/create") {
      if (onBuy) onBuy(JSON.parse(opts.body));
      return jsonResponse(buy);
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
}

console.log("ApiCcProvider mocked tests (no real network):");

// 1. Balance comes from GET /api/v1/profile/info as data.money
await test("getBalance reads data.money from /api/v1/profile/info", async () => {
  fetchHandler = async () => jsonResponse(envelope({ username: "op", nickname: "Op", avatar: "", money: 88.5 }));
  const b = await provider().getBalance();
  expect(b === 88.5, `expected 88.5, got ${b}`);
  expect(parseUrl(fetchCalls[0]).pathname === "/api/v1/profile/info", `path=${fetchCalls[0].url}`);
});

// 2. Auth: raw token in Authorization header, never in the URL
await test("requests send raw Authorization token, never in the URL", async () => {
  fetchHandler = async () => jsonResponse(envelope({ money: 1 }));
  await provider().getBalance();
  const call = fetchCalls[0];
  expect(call.opts.headers["Authorization"] === FAKE_TOKEN, "Authorization header missing/wrong");
  expect(!call.url.includes(FAKE_TOKEN), "token leaked into URL!");
});

// 3. HTTP 200 + code 0 is still an error (envelope code rules)
await test("HTTP 200 + code 0 stock message -> no_stock", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "insufficient stock"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock" && e.status === 409, `kind=${e.kind} status=${e.status}`);
    expect(e.message.includes("insufficient stock"), `message=${e.message}`);
  }
});
await test("HTTP 200 + code 0 balance message -> insufficient_provider_balance", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "insufficient balance"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "insufficient_provider_balance" && e.status === 402, `kind=${e.kind} status=${e.status}`);
  }
});

// 4. code 401 (body) and HTTP 401 -> auth
await test("body code 401 -> auth error", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 401, "invalid token"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "auth" && e.status === 401, `kind=${e.kind} status=${e.status}`);
  }
});
await test("HTTP 401 -> auth error", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 401, "invalid token"), 401);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "auth" && e.status === 401, `kind=${e.kind} status=${e.status}`);
  }
});

// 5. Rate limiting: body code 429 + data.retry_after, and X-Response-Code header
await test("code 429 + data.retry_after 30 -> rate_limited, retryAfterMs 30000", async () => {
  fetchHandler = async () => jsonResponse(envelope({ retry_after: 30 }, 429, "too many requests"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "rate_limited" && e.status === 429, `kind=${e.kind} status=${e.status}`);
    expect(e.retryAfterMs === 30000, `retryAfterMs=${e.retryAfterMs}`);
  }
});
await test("X-Response-Code: 429 header -> rate_limited", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "slow down"), 200, { "X-Response-Code": "429" });
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "rate_limited", `kind=${e.kind}`);
  }
});

// 6. Duplicate-submit protection -> rate_limited with 60s retry hint
await test("code 0 do-not-resubmit -> rate_limited, retryAfterMs 60000", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "do not resubmit order"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "rate_limited", `kind=${e.kind}`);
    expect(e.retryAfterMs === 60000, `retryAfterMs=${e.retryAfterMs}`);
  }
});

// 7. Param-ish code 0 -> bad_request; unknown code 0 -> unavailable; HTTP 500 -> unavailable
await test("code 0 project ID empty -> bad_request", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "project ID empty"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "bad_request" && e.status === 400, `kind=${e.kind} status=${e.status}`);
  }
});
await test("code 0 unknown message -> unavailable with msg", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "system busy, try later"), 200);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "unavailable" && e.status === 502, `kind=${e.kind} status=${e.status}`);
    expect(e.message.includes("system busy"), `message=${e.message}`);
  }
});
await test("HTTP 500 -> unavailable", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "server error"), 500);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "unavailable" && e.status === 502, `kind=${e.kind} status=${e.status}`);
  }
});

// 8. listCountries maps Chinese categories to dynamic country identities
await test("listCountries maps Chinese categories to ISO codes", async () => {
  fetchHandler = async () => jsonResponse(categoriesPayload());
  const countries = await provider().listCountries();
  expect(Array.isArray(countries) && countries.length === 6, `countries=${JSON.stringify(countries)}`);
  const byCode = Object.fromEntries(countries.map((c) => [c.code, c]));
  expect(byCode.US.name === "United States", `US=${JSON.stringify(byCode.US)}`);
  expect(byCode.CA.name === "Canada", `CA=${JSON.stringify(byCode.CA)}`);
  expect(byCode.GB.name === "United Kingdom", `GB=${JSON.stringify(byCode.GB)}`);
  expect(byCode.AU.name === "Australia", `AU=${JSON.stringify(byCode.AU)}`);
  expect(byCode.ID.name === "Indonesia", `ID=${JSON.stringify(byCode.ID)}`);
  expect(byCode.HK.name === "Hong Kong", `HK=${JSON.stringify(byCode.HK)}`);
  expect(parseUrl(fetchCalls[0]).pathname === "/api/v1/app/cate", `path=${fetchCalls[0].url}`);
});

// 9. listServices derives dynamic services from live offers
await test("listServices derives dynamic services from offers", async () => {
  fetchHandler = async (url, opts) => {
    const path = parseUrl({ url }).pathname;
    if (path === "/api/v1/app/cate") return jsonResponse(categoriesPayload());
    const body = JSON.parse(opts.body);
    if (body.cate_id === 2) return jsonResponse(appsPayload());
    return jsonResponse(envelope({ list: [], total: 0 }));
  };
  const services = await provider().listServices();
  expect(Array.isArray(services) && services.length === 2, `services=${JSON.stringify(services)}`);
  const wa = services.find((s) => s.id === "whatsapp");
  expect(wa && wa.name === "WhatsApp" && wa.countries.includes("US"), `wa=${JSON.stringify(wa)}`);
  const tg = services.find((s) => s.id === "telegram");
  expect(tg && tg.name === "Telegram", `tg=${JSON.stringify(tg)}`);
});

// 10. rentNumber happy path: cate -> app/list -> buy/create, cheapest in-stock app
await test("rentNumber buys cheapest in-stock app and encodes ordernum:token", async () => {
  let buyBody = null;
  fetchHandler = rentHandler({ onBuy: (b) => (buyBody = b) });
  const r = await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
  const paths = fetchCalls.map((c) => parseUrl(c).pathname);
  expect(paths.join(",") === "/api/v1/app/cate,/api/v1/app/list,/api/v1/app/list,/api/v1/buy/create", `paths=${paths.join(",")}`);
  expect(buyBody.num === 1 && buyBody.app_id === 102 && buyBody.type === 1, `buyBody=${JSON.stringify(buyBody)}`);
  expect(r.providerActivationId === "ORD20261224001:tok-abc", `id=${r.providerActivationId}`);
  expect(r.number === "+15715550100", `number=${r.number}`);
  expect(r.price === 2.8, `price=${r.price} (app price; buy response has no charged amount)`);
  expect(typeof r.expiresAt === "number" && r.expiresAt > 0, `expiresAt=${r.expiresAt}`);
});

// 11. rentNumber matches suffixed/Chinese app names from the full list
await test("rentNumber matches Chinese-suffixed app names", async () => {
  let listCalls = 0;
  fetchHandler = async (url, opts) => {
    const path = parseUrl({ url }).pathname;
    if (path === "/api/v1/app/cate") return jsonResponse(categoriesPayload());
    if (path === "/api/v1/app/list") { listCalls++; return jsonResponse(appsPayload()); }
    if (path === "/api/v1/buy/create") return jsonResponse(buyPayload());
    throw new Error(`unexpected fetch: ${url}`);
  };
  const r = await provider().rentNumber({ serviceId: "whatsapp", service: "WhatsApp", countryCode: "US", serverId: "global" });
  expect(listCalls === 2, `expected app/list for both US categories, got ${listCalls}`);
  expect(r.number === "+15715550100", `number=${r.number}`);
  expect(r.price === 2.8, `price=${r.price}`);
});

// 12. rentNumber with no category for the country -> no_stock, no buy call
await test("rentNumber with unknown country -> no_stock, no buy call", async () => {
  fetchHandler = rentHandler();
  try {
    await provider().rentNumber({ service: "WhatsApp", countryCode: "PK", serverId: "global" });
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock", `kind=${e.kind}`);
    expect(fetchCalls.length === 1, `expected only the cate call, got ${fetchCalls.length}`);
  }
});

// 13. rentNumber with no in-stock matching app -> no_stock, no buy call
await test("rentNumber with no in-stock app -> no_stock, no buy call", async () => {
  const apps = appsPayload();
  apps.data.list = apps.data.list.map((a) => ({ ...a, num: 0 }));
  fetchHandler = rentHandler({ apps });
  try {
    await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock", `kind=${e.kind}`);
    expect(!fetchCalls.some((c) => c.url.includes("/api/v1/buy/create")), "buy must not be called");
  }
});

// 14. Buy rejected with code 0 stock message -> no_stock
await test("buy/create code 0 stock -> no_stock", async () => {
  fetchHandler = rentHandler({ buy: envelope(null, 0, "insufficient stock") });
  try {
    await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "no_stock", `kind=${e.kind}`);
  }
});

// 15. getSms extracts the OTP from the SMS text; no account auth header sent
await test("getSms extracts OTP from /api/record SMS text, no account auth", async () => {
  fetchHandler = async () =>
    jsonResponse(envelope({ code: "Your WhatsApp code is 482916. Do not share it.", code_time: "2026-12-24 13:00:00", expired_date: "2026-12-25 12:00:00" }));
  const sms = await provider().getSms("ORD20261224001:tok-abc");
  expect(sms.status === "received" && sms.code === "482916", JSON.stringify(sms));
  const call = fetchCalls[0];
  const u = parseUrl(call);
  expect(u.pathname === "/api/record", `path=${u.pathname}`);
  expect(u.searchParams.get("token") === "tok-abc", `token=${u.searchParams.get("token")}`);
  expect(!("Authorization" in call.opts.headers), "account Authorization must not be sent to /api/record");
});

// 16. getSms waiting states: empty code text, and code-0 envelope
await test("getSms with empty SMS text -> waiting", async () => {
  fetchHandler = async () => jsonResponse(envelope({ code: "", code_time: null, expired_date: "2026-12-25 12:00:00" }));
  const sms = await provider().getSms("ORD20261224001:tok-abc");
  expect(sms.status === "waiting" && sms.code === null, JSON.stringify(sms));
});
await test("getSms with code 0 envelope -> waiting (undocumented empty shape)", async () => {
  fetchHandler = async () => jsonResponse(envelope(null, 0, "no sms yet"), 200);
  const sms = await provider().getSms("ORD20261224001:tok-abc");
  expect(sms.status === "waiting" && sms.code === null, JSON.stringify(sms));
});
await test("getSms reads json3-style data.sms text", async () => {
  fetchHandler = async () =>
    jsonResponse(envelope({ tel: "+15715550100", sms: "Telegram code: 13579", sms_time: "2026-12-24 13:00:00", expired_date: "2026-12-25 12:00:00" }));
  const sms = await provider().getSms("ORD20261224001:tok-abc");
  expect(sms.status === "received" && sms.code === "13579", JSON.stringify(sms));
});

// 17. getNumber picks the record matching our token; empty list -> not_found
await test("getNumber finds record by token via /api/v1/order/api", async () => {
  let sentBody = null;
  fetchHandler = async (url, opts) => {
    sentBody = JSON.parse(opts.body);
    return jsonResponse(
      envelope({
        url_list: [],
        list: [
          { id: 1, app_id: 102, cate_id: 2, type: 1, tel: "+10000000000", token: "tok-other", end_time: "2026-12-25 12:00:00", sms_count: 0, voice_count: 0, remark: "", status: 0, renew: 0, api: "" },
          { id: 2, app_id: 102, cate_id: 2, type: 1, tel: "+15715550100", token: "tok-abc", end_time: "2026-12-25 12:00:00", sms_count: 1, voice_count: 0, remark: "", status: 0, renew: 0, api: "" },
        ],
        total: 2,
      }),
    );
  };
  const item = await provider().getNumber("ORD20261224001:tok-abc");
  expect(item.tel === "+15715550100" && item.status === 0, `item=${JSON.stringify(item)}`);
  expect(sentBody.ordernum === "ORD20261224001", `ordernum=${sentBody.ordernum}`);
  expect(parseUrl(fetchCalls[0]).pathname === "/api/v1/order/api", `path=${fetchCalls[0].url}`);
});
await test("getNumber with unknown order -> not_found", async () => {
  fetchHandler = async () => jsonResponse(envelope({ url_list: [], list: [], total: 0 }));
  try {
    await provider().getNumber("ORD-nope:tok-abc");
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "not_found", `kind=${e.kind}`);
  }
});

// 18. cancelActivation: no endpoint — throws not_supported WITHOUT any fetch call
await test("cancelActivation throws not_supported and makes no network call", async () => {
  fetchHandler = async () => jsonResponse(envelope({}));
  try {
    await provider().cancelActivation("ORD20261224001:tok-abc");
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "not_supported", `kind=${e.kind}`);
    expect(fetchCalls.length === 0, `expected 0 fetch calls, got ${fetchCalls.length}`);
  }
});

// 19. Network failure -> unavailable, token never in the message
await test("network failure -> unavailable, token never leaked in message", async () => {
  fetchHandler = async () => {
    throw new Error("ECONNREFUSED");
  };
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "unavailable", `kind=${e.kind}`);
    expect(!e.message.includes(FAKE_TOKEN), "token leaked into error message!");
  }
});

// 20. Activation id encode/decode roundtrip (token may contain colons)
await test("activation id encode/decode roundtrip", async () => {
  expect(encodeActivationId("ORD1", "tok:abc:def") === "ORD1:tok:abc:def", "encode");
  const decoded = decodeActivationId("ORD1:tok:abc:def");
  expect(decoded.ordernum === "ORD1" && decoded.token === "tok:abc:def", `decoded=${JSON.stringify(decoded)}`);
});

// 21. isConfigured honours the token
await test("isConfigured: no token -> false, token -> true", async () => {
  expect(new ApiCcProvider("https://api.cc", "").isConfigured() === false, "empty token should be unconfigured");
  expect(new ApiCcProvider("https://api.cc", FAKE_TOKEN).isConfigured() === true, "token should be configured");
});

// 22. Throttle: back-to-back calls are spaced ~150ms
await test("throttle spaces calls by ~150ms", async () => {
  fetchHandler = async () => jsonResponse(envelope({ money: 1 }));
  const p = provider();
  const t0 = Date.now();
  await p.getBalance();
  await p.getBalance();
  const elapsed = Date.now() - t0;
  expect(elapsed >= 120, `two calls took only ${elapsed}ms, expected >= ~150ms gap`);
});

// 23. ENDPOINTS map uses the real paths (and has no cancel entry)
await test("ENDPOINTS map uses real api.cc paths, no cancel", async () => {
  expect(ENDPOINTS.balance === "/api/v1/profile/info", `balance=${ENDPOINTS.balance}`);
  expect(ENDPOINTS.countries === "/api/v1/app/cate", `countries=${ENDPOINTS.countries}`);
  expect(ENDPOINTS.services === "/api/v1/app/list", `services=${ENDPOINTS.services}`);
  expect(ENDPOINTS.rentNumber === "/api/v1/buy/create", `rentNumber=${ENDPOINTS.rentNumber}`);
  expect(ENDPOINTS.getSms === "/api/record", `getSms=${ENDPOINTS.getSms}`);
  expect(ENDPOINTS.getNumber === "/api/v1/order/api", `getNumber=${ENDPOINTS.getNumber}`);
  expect(!("cancelNumber" in ENDPOINTS) && !("cancel" in ENDPOINTS), "cancel must not be in ENDPOINTS");
});

// 24. debugPriceSample: raw categories/apps + mapping, no token leak
await test("debugPriceSample shows raw categories/apps and mapping without leaking the token", async () => {
  fetchHandler = async (url) => {
    const path = parseUrl({ url: String(url) }).pathname;
    if (path === "/api/v1/app/cate") {
      return jsonResponse(envelope({ list: [{ id: 2, name: "美国" }, { id: 3, name: "Canada" }], total: 2 }));
    }
    return jsonResponse(envelope({ list: [{ id: 11, cate_id: 3, name: "WhatsApp（无售后）", name_en: "WhatsApp", price: 10, num: 5 }], total: 1 }));
  };
  const sample = await provider().debugPriceSample();
  expect(sample.includes("category id=2 name=美国 -> dynamic country: US"), sample);
  expect(sample.includes("category mapping: 美国 -> US, Canada -> CA"), sample);
  expect(sample.includes("name_en=WhatsApp"), sample);
  expect(sample.includes("normalized=WhatsApp (whatsapp) price=10 num=5"), sample);
  expect(!sample.includes(FAKE_TOKEN), "debug sample must never contain the token");
});

await test("listCatalogOffers: real Chinese categories/apps yield dynamic offers > 0", async () => {
  fetchHandler = async (url, opts) => {
    const path = parseUrl({ url: String(url) }).pathname;
    if (path === "/api/v1/app/cate") return jsonResponse(categoriesPayload());
    const body = JSON.parse(opts.body);
    if (body.cate_id === 8) return jsonResponse(envelope({ list: [
      { id: 2118, cate_id: 8, name: "全码（实卡）可接任何短信没有限制", price: 16, num: 26 },
      { id: 2494, cate_id: 8, name: "澳卡价格问题可联系客服", price: 9999, num: 1823 },
      { id: 2119, cate_id: 8, name: "WhatsApp（无售后 可接语音 验证码）", name_en: "WhatsApp", price: 11, num: 26 },
      { id: 2123, cate_id: 8, name: "Facebook", name_en: "Facebook", price: 0.3, num: 1025 },
    ], total: 4 }));
    if (body.cate_id === 7) return jsonResponse(envelope({ list: [
      { id: 1074, cate_id: 7, name: "WhatsApp（无售后）", price: 0.03, num: 12899 },
      { id: 1075, cate_id: 7, name: "Telegram  谨慎购买 不来码 无售后", price: 0.03, num: 14224 },
      { id: 1078, cate_id: 7, name: "Apple", price: 0.03, num: 15537 },
    ], total: 3 }));
    if (body.cate_id === 6) return jsonResponse(envelope({ list: [
      { id: 751, cate_id: 6, name: "WhatsApp-英国卡（无售后  尝试语音接码）", price: 0.8, num: 45215 },
      { id: 754, cate_id: 6, name: "PayPal-英国卡", price: 0.4, num: 563 },
    ], total: 2 }));
    if (body.cate_id === 2 || body.cate_id === 5) return jsonResponse(appsPayload());
    return jsonResponse(envelope({ list: [], total: 0 }));
  };
  const offers = await provider().listCatalogOffers();
  expect(offers.length > 0, "offers must not be empty");
  const waAu = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "AU");
  expect(waAu && waAu.providerPrice === 11 && waAu.stock === 26 && waAu.providerItemRef === "2119", `waAu=${JSON.stringify(waAu)}`);
  const waId = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "ID");
  expect(waId && waId.providerPrice === 0.03 && waId.countryName === "Indonesia", `waId=${JSON.stringify(waId)}`);
  const waGb = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "GB");
  expect(waGb && waGb.providerPrice === 0.8, `waGb=${JSON.stringify(waGb)}`);
  const waUsPhysical = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "US" && o.numberType === "physical" && o.cardType === "first-time" && o.providerPrice === 2.8);
  const waUsVirtual = offers.find((o) => o.serviceId === "whatsapp" && o.countryCode === "US" && o.numberType === "virtual" && o.cardType === "renewal" && o.providerPrice === 2.8);
  expect(waUsPhysical && waUsPhysical.providerItemRef === "102", `waUsPhysical=${JSON.stringify(waUsPhysical)}`);
  expect(waUsVirtual && waUsVirtual.operatorLabel === "United States (virtual)", `waUsVirtual=${JSON.stringify(waUsVirtual)}`);
  expect(!offers.some((o) => o.providerPrice === 9999), "support listing must be excluded");
});

await test("rentNumber with exact providerItemRef buys that app without list calls", async () => {
  let buyBody = null;
  fetchHandler = async (url, opts) => {
    buyBody = JSON.parse(opts.body);
    return jsonResponse(buyPayload());
  };
  const r = await provider().rentNumber({
    serviceId: "whatsapp", service: "WhatsApp", countryCode: "AU", serverId: "global",
    providerItemRef: "2119", expectedProviderPrice: 11,
  });
  expect(fetchCalls.length === 1 && parseUrl(fetchCalls[0]).pathname === "/api/v1/buy/create", `calls=${fetchCalls.map((c) => c.url)}`);
  expect(buyBody.app_id === 2119, `buyBody=${JSON.stringify(buyBody)}`);
  expect(r.price === 11, `price=${r.price}`);
});

console.log(`\n${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.log("Failed: " + failures.join(", "));
  process.exit(1);
}
