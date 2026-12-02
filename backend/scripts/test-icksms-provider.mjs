// Mocked tests for IckSmsProvider — NO real network calls, NO key, NO purchases.
// Run: npm run test:provider   (loads the TS provider via `node --import tsx`)
// Every test stubs global fetch, so nothing ever reaches icksms.com.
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

console.log("IckSmsProvider mocked tests (no real network):");

// 1. Balance parses {ok:true, balance}
await test("getBalance returns USDT number on ok:true", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, balance: 12.5 });
  const b = await provider().getBalance();
  expect(b === 12.5, `expected 12.5, got ${b}`);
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

// 3. 401 -> auth
await test("401 -> auth error", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "bad api key" }, 401);
  try {
    await provider().getBalance();
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "auth" && e.status === 401, `kind=${e.kind} status=${e.status}`);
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

// 5. 404 on rent -> not_found
await test("404 on rent -> not_found", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "no numbers" }, 404);
  try {
    await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.kind === "not_found", `kind=${e.kind}`);
  }
});

// 6. rentNumber parses id/number/price and sends slug + ISO country
await test("rentNumber sends slug/country and parses the response", async () => {
  let sentBody = null;
  fetchHandler = async (_url, opts) => {
    sentBody = JSON.parse(opts.body);
    return jsonResponse({ ok: true, id: "ick-123", number: "+1 571 555 0100", price: 0.4, expires_at: 1767225600 });
  };
  const r = await provider().rentNumber({ service: "WhatsApp", countryCode: "US", serverId: "global" });
  expect(r.providerActivationId === "ick-123", `id=${r.providerActivationId}`);
  expect(r.number === "+1 571 555 0100", `number=${r.number}`);
  expect(r.price === 0.4, `price=${r.price}`);
  expect(r.expiresAt === 1767225600 * 1000, `expiresAt=${r.expiresAt}`);
  expect(sentBody.service === "whatsapp", `service slug=${sentBody.service}`);
  expect(sentBody.country === "US", `country=${sentBody.country}`);
});

// 7. getSms with a code -> received
await test("getSms with code -> received", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, code: "123456" });
  const sms = await provider().getSms("ick-123");
  expect(sms.status === "received" && sms.code === "123456", JSON.stringify(sms));
});

// 8. getSms without a code -> waiting
await test("getSms without code -> waiting", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, status: "waiting" });
  const sms = await provider().getSms("ick-123");
  expect(sms.status === "waiting" && sms.code === null, JSON.stringify(sms));
});

// 9. Network failure -> unavailable, key never in the message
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

// 10. Cancel ok:true -> true; ok:false -> throws with detail
await test("cancelActivation ok:true -> true", async () => {
  fetchHandler = async () => jsonResponse({ ok: true });
  expect((await provider().cancelActivation("ick-123")) === true, "expected true");
});
await test("cancelActivation ok:false -> throws with detail", async () => {
  fetchHandler = async () => jsonResponse({ ok: false, detail: "already used" }, 400);
  try {
    await provider().cancelActivation("ick-123");
    throw new Error("should have thrown");
  } catch (e) {
    expect(e instanceof ProviderError && e.message.includes("already used"), `message=${e.message}`);
  }
});

// 11. Auth header is sent, key never in URL
await test("requests send X-Api-Key header and never put the key in the URL", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, balance: 1 });
  await provider().getBalance();
  const call = fetchCalls[0];
  expect(call.opts.headers["X-Api-Key"] === FAKE_KEY, "X-Api-Key header missing/wrong");
  expect(!call.url.includes(FAKE_KEY), "key leaked into URL!");
});

// 12. Service slug mapping
await test("toServiceSlug mapping", async () => {
  expect(toServiceSlug("WhatsApp") === "whatsapp", "WhatsApp");
  expect(toServiceSlug("Telegram") === "telegram", "Telegram");
  expect(toServiceSlug("X (Twitter)") === "twitter", "X (Twitter)");
  expect(toServiceSlug("Cash App") === "cash-app", "Cash App");
  expect(toServiceSlug("Epic Games") === "epic-games", "Epic Games");
  expect(toServiceSlug("OpenAI") === "openai", "OpenAI");
});

// 13. isConfigured honours the key
await test("isConfigured: no key -> false, key -> true", async () => {
  expect(new IckSmsProvider("https://icksms.com", "").isConfigured() === false, "empty key should be unconfigured");
  expect(new IckSmsProvider("https://icksms.com", FAKE_KEY).isConfigured() === true, "key should be configured");
});

// 14. Throttle: back-to-back calls are spaced ~100ms
await test("throttle spaces calls by ~100ms", async () => {
  fetchHandler = async () => jsonResponse({ ok: true, balance: 1 });
  const p = provider();
  const t0 = Date.now();
  await p.getBalance();
  await p.getBalance();
  const elapsed = Date.now() - t0;
  expect(elapsed >= 80, `two calls took only ${elapsed}ms, expected >= ~100ms gap`);
});

// 15. Endpoint map uses /api/v1 paths
await test("ENDPOINTS map uses /api/v1 paths", async () => {
  for (const [k, v] of Object.entries(ENDPOINTS)) {
    expect(v.startsWith("/api/v1/"), `${k} = ${v}`);
  }
});

console.log(`\n${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.log("Failed: " + failures.join(", "));
  process.exit(1);
}
