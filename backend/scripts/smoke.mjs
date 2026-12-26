// End-to-end smoke test for the backend. Run: npm run smoke (backend must be running on PORT, default 4000).
// Exits non-zero on the first failed check. Uses only Node's built-in fetch — no test deps.
const BASE = process.env.SMOKE_BASE || "http://localhost:4000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = 0;
const results = [];
async function check(name, fn) {
  step++;
  try {
    const detail = await fn();
    results.push({ step, name, ok: true, detail });
    console.log(`  [${step}] PASS ${name}${detail ? " — " + detail : ""}`);
  } catch (e) {
    results.push({ step, name, ok: false, detail: e.message });
    console.log(`  [${step}] FAIL ${name} — ${e.message}`);
    console.log(JSON.stringify(results, null, 2));
    process.exit(1);
  }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }
async function req(path, { method = "GET", token, apiKey, adminKey, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (apiKey) headers["X-API-Key"] = apiKey;
  if (adminKey) headers["X-Admin-Key"] = adminKey;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
}

// Wallet top-ups need a configured receiving address + admin key (see
// backend/.env.example): run smoke with e.g.
//   WALLET_USDT_TRC20_ADDRESS=T... ADMIN_API_KEY=smoke-admin-key npm run smoke:mongo
const adminKey = process.env.ADMIN_API_KEY || "";
const walletAddress = process.env.WALLET_USDT_TRC20_ADDRESS || "";
if (!adminKey || !walletAddress) {
  console.error("Smoke needs WALLET_USDT_TRC20_ADDRESS and ADMIN_API_KEY set (see backend/.env.example).");
  process.exit(1);
}

const email = `smoke-${Date.now()}@example.com`;
const password = "smoke-pass-123";
let token, userId, apiKey, num1, num2, num3, topupId, balanceAfterTopup;

console.log(`Smoke test against ${BASE}`);
await check("health", async () => {
  const r = await req("/api/health");
  expect(r.status === 200 && r.json?.status === "ok", `expected 200 {status:"ok"}, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("register (no welcome credit, referral code)", async () => {
  const r = await req("/api/auth/register", { method: "POST", body: { name: "Smoke Test", email, password } });
  expect(r.status === 201, `expected 201, got ${r.status} ${r.text}`);
  expect(r.json?.token, "no token returned");
  expect(r.json?.user?.balance === 0, `expected balance 0, got ${r.json?.user?.balance}`);
  expect(r.json?.user?.referralCode, "no referral code");
  token = r.json.token; userId = r.json.user.id;
  return `HTTP ${r.status}, balance $${r.json.user.balance}, ref=${r.json.user.referralCode}`;
});
await check("register duplicate email -> 409", async () => {
  const r = await req("/api/auth/register", { method: "POST", body: { name: "Dup", email, password } });
  expect(r.status === 409, `expected 409, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("login (wrong password -> 401)", async () => {
  const r = await req("/api/auth/login", { method: "POST", body: { email, password: "wrong-password" } });
  expect(r.status === 401, `expected 401, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("login", async () => {
  const r = await req("/api/auth/login", { method: "POST", body: { email, password } });
  expect(r.status === 200 && r.json?.token, `expected 200 + token, got ${r.status} ${r.text}`);
  token = r.json.token;
  return `HTTP ${r.status}`;
});
await check("me", async () => {
  const r = await req("/api/auth/me", { token });
  expect(r.status === 200 && r.json?.user?.email === email, `expected 200 + user, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}, ${r.json.user.name} <${r.json.user.email}>`;
});
await check("me without token -> 401", async () => {
  const r = await req("/api/auth/me");
  expect(r.status === 401, `expected 401, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("wallet (starts at $0.00)", async () => {
  const r = await req("/api/wallet", { token });
  expect(r.status === 200 && r.json?.balance === 0, `expected balance 0, got ${r.status} ${r.text}`);
  expect(r.json?.transactions?.length === 0, `expected 0 transactions, got ${r.json?.transactions?.length}`);
  return `HTTP ${r.status}, balance $${r.json.balance}`;
});
await check("top-up create (USDT $50, configured address)", async () => {
  const r = await req("/api/wallet/topup", { method: "POST", token, body: { amount: 50, method: "USDT_TRC20" } });
  expect(r.status === 201 && r.json?.address, `expected 201 + address, got ${r.status} ${r.text}`);
  expect(r.json?.status === "pending", `status=${r.json?.status}`);
  expect(r.json?.address === walletAddress, `address should be the configured one, got ${r.json?.address}`);
  topupId = r.json.id;
  return `HTTP ${r.status}, ${r.json.method}, ${r.json.address.slice(0, 12)}…`;
});
await check("top-up create (BTC, unconfigured) -> 400", async () => {
  const r = await req("/api/wallet/topup", { method: "POST", token, body: { amount: 10, method: "BTC" } });
  expect(r.status === 400, `expected 400, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("top-up submit ('I have paid') -> still pending, balance unchanged", async () => {
  const before = await req("/api/wallet", { token });
  const r = await req(`/api/wallet/topup/${topupId}/confirm`, { method: "POST", token, body: { txRef: "smoke-tx-ref-123" } });
  expect(r.status === 200 && r.json?.status === "pending", `expected 200 pending, got ${r.status} ${r.text}`);
  const after = await req("/api/wallet", { token });
  expect(after.json.balance === before.json.balance, `balance must not move on submit: ${before.json.balance} -> ${after.json.balance}`);
  return `HTTP ${r.status}, balance still $${after.json.balance}`;
});
await check("top-up approve without admin key -> 401", async () => {
  const r = await req(`/api/wallet/topup/${topupId}/approve`, { method: "POST", token });
  expect(r.status === 401, `expected 401, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("top-up approve (admin) -> balance +$50", async () => {
  const before = await req("/api/wallet", { token });
  const r = await req(`/api/wallet/topup/${topupId}/approve`, { method: "POST", adminKey });
  expect(r.status === 200 && r.json?.status === "confirmed", `expected 200 confirmed, got ${r.status} ${r.text}`);
  balanceAfterTopup = r.json.balance;
  expect(balanceAfterTopup === before.json.balance + 50, `balance ${before.json.balance} -> ${balanceAfterTopup}`);
  return `HTTP ${r.status}, balance $${balanceAfterTopup}`;
});
await check("top-up approve again -> 400 (no double credit)", async () => {
  const r = await req(`/api/wallet/topup/${topupId}/approve`, { method: "POST", adminKey });
  expect(r.status === 400, `expected 400, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
let waUsOffer = null;
await check("catalog (6 servers incl All in One, dynamic simulated variants)", async () => {
  const r = await req("/api/catalog", { token });
  expect(r.status === 200, `expected 200, got ${r.status} ${r.text}`);
  expect(r.json?.servers?.length === 6, `servers=${r.json?.servers?.length}`);
  expect(r.json.servers[0].id === "all-in-one" && r.json.servers[1].name === "LTR 1 - LowRate Line", "phase1 server defs");
  expect(r.json?.catalog?.currency === "USD", `catalog currency=${r.json?.catalog?.currency}`);
  expect(Object.keys(r.json?.catalog?.servers || {}).length === 6, "catalog must cover 6 servers");
  expect(r.json.catalog.servers["all-in-one"].offerCount > 0, "all-in-one aggregate offers");
  expect(r.json.catalog.servers.ltr1.capabilities.combo === true, "ltr1 combo capability");
  expect(r.json.catalog.servers.str2.capabilities.orderTypes.includes("specific"), "str2 specific capability");
  const globalCatalog = r.json?.catalog?.servers?.global;
  expect(globalCatalog?.available === true && globalCatalog?.source === "simulated", `global source=${globalCatalog?.source}`);
  expect(globalCatalog.serviceCount > 0 && globalCatalog.countryCount > 0 && globalCatalog.offerCount > 0, "dynamic counts must be > 0");
  waUsOffer = globalCatalog.offers.filter((o) => o.serviceId === "whatsapp" && o.countryCode === "US").sort((a, b) => a.price - b.price)[0];
  expect(waUsOffer && waUsOffer.price > 0 && waUsOffer.stock > 0, `WhatsApp US offer=${JSON.stringify(waUsOffer)}`);
  const catalogJson = JSON.stringify(r.json?.catalog || {});
  expect(!catalogJson.includes("providerPrice") && !catalogJson.includes("providerItemRef") && !catalogJson.includes("markup") && !catalogJson.includes("fxRate"), "catalog must not expose provider cost/item/markup/fx");
  return `HTTP ${r.status}, global offers=${globalCatalog.offerCount}, WhatsApp US $${waUsOffer.price}`;
});
await check("providers status (JWT, no provider balance)", async () => {
  const r = await req("/api/providers/status", { token });
  expect(r.status === 200, `expected 200, got ${r.status} ${r.text}`);
  expect(r.json?.providers?.length === 3, `providers=${r.json?.providers?.length}`);
  expect(r.json?.servers?.length === 5, `servers=${r.json?.servers?.length}`);
  expect(!("balance" in (r.json?.icksms || {})), "status must not expose icksms balance");
  expect(!("balance" in (r.json?.apicc || {})), "status must not expose api.cc balance");
  expect(!r.text.includes(adminKey), "status response leaked admin key");
  return `HTTP ${r.status}`;
});
await check("providers admin without/wrong admin key -> 401", async () => {
  const missing = await req("/api/providers/admin");
  expect(missing.status === 401, `missing key expected 401, got ${missing.status} ${missing.text}`);
  const wrong = await req("/api/providers/admin", { adminKey: "wrong-admin-key" });
  expect(wrong.status === 401, `wrong key expected 401, got ${wrong.status} ${wrong.text}`);
  return "HTTP 401/401";
});
await check("providers admin (simulated + icksms + api.cc, no secrets)", async () => {
  const r = await req("/api/providers/admin", { adminKey });
  expect(r.status === 200, `expected 200, got ${r.status} ${r.text}`);
  const byId = Object.fromEntries((r.json?.providers || []).map((p) => [p.id, p]));
  expect(byId.simulated?.configured === true && byId.simulated?.real === false, "simulated provider missing/wrong");
  expect(byId.icksms?.real === true && byId.icksms?.balanceUnit === "USDT", "icksms provider missing/wrong");
  if (!byId.icksms.configured) expect(byId.icksms.balance === null, "unconfigured icksms must not invent a balance");
  expect(byId.apicc?.real === true && byId.apicc?.balanceUnit === "CNY", "api.cc provider missing/wrong");
  if (!byId.apicc.configured) {
    expect(byId.apicc.connected === false && byId.apicc.balance === null, "unconfigured api.cc must not invent a balance");
  }
  expect(r.json?.servers?.length === 5, `servers=${r.json?.servers?.length}`);
  expect(typeof r.json?.pricing?.markupPercent === "number", "admin pricing markupPercent missing");
  expect(typeof r.json?.pricing?.apiccCnyUsdRate === "number", "admin pricing apiccCnyUsdRate missing");
  expect(r.json?.pricing?.apiccFx?.source === "env" && r.json.pricing.apiccFx.liveEnabled === false, `admin fx=${JSON.stringify(r.json?.pricing?.apiccFx)}`);
  expect(!r.text.includes(adminKey), "admin response leaked admin key");
  expect(!/api[_-]?key/i.test(r.text), "admin response contains API-key material/field");
  return `HTTP ${r.status}, providers=${Object.keys(byId).join(",")}`;
});
await check("buy Global OTP WhatsApp US (dynamic catalog price)", async () => {
  const r = await req("/api/numbers/buy", { method: "POST", token, body: { serverId: "global", offerId: waUsOffer.offerId, serviceId: waUsOffer.serviceId, countryCode: "US", expectedTotal: waUsOffer.price } });
  expect(r.status === 201, `expected 201, got ${r.status} ${r.text}`);
  expect(r.json?.activation?.price === waUsOffer.price, `expected catalog price ${waUsOffer.price}, got ${r.json?.activation?.price}`);
  expect(r.json?.activation?.status === "listening", `status=${r.json?.activation?.status}`);
  expect(r.json?.activations?.length === 1 && r.json.chargedTotal === waUsOffer.price && r.json.fulfilledQuantity === 1 && r.json.partialFailure === null, `buy contract=${JSON.stringify(r.json)}`);
  num1 = r.json.activation;
  return `HTTP ${r.status}, ${num1.number}, price $${num1.price}`;
});
await check("buy with unknown dynamic service -> 409", async () => {
  const r = await req("/api/numbers/buy", { method: "POST", token, body: { serviceId: "nope", countryCode: "US", serverId: "global" } });
  expect(r.status === 409, `expected 409, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("numbers list", async () => {
  const r = await req("/api/numbers", { token });
  expect(r.status === 200 && r.json?.activations?.length === 1, `expected 1 activation, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}, ${r.json.activations.length} activation(s)`;
});
await check("wait ~8s, fetch number -> code auto-delivered", async () => {
  await sleep(8000);
  const r = await req(`/api/numbers/${num1.id}`, { token });
  expect(r.status === 200, `expected 200, got ${r.status} ${r.text}`);
  expect(r.json?.activation?.status === "received", `status=${r.json?.activation?.status}`);
  expect(/^\d{6}$/.test(r.json?.activation?.code || ""), `code=${r.json?.activation?.code}`);
  return `HTTP ${r.status}, status=${r.json.activation.status}, code=${r.json.activation.code}`;
});
await check("buy 2nd number (Global OTP Telegram US) + simulate-sms", async () => {
  const b = await req("/api/numbers/buy", { method: "POST", token, body: { serviceId: "telegram", service: "Telegram", countryCode: "US", serverId: "global" } });
  expect(b.status === 201, `buy expected 201, got ${b.status} ${b.text}`);
  num2 = b.json.activation;
  const r = await req(`/api/numbers/${num2.id}/simulate-sms`, { method: "POST", token });
  expect(r.status === 200 && /^\d{6}$/.test(r.json?.activation?.code || ""), `expected 200 + 6-digit code, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}, code=${r.json.activation.code}`;
});
await check("buy 3rd number (refundable) + cancel -> refund", async () => {
  const b = await req("/api/numbers/buy", { method: "POST", token, body: { serviceId: "tiktok", service: "TikTok", countryCode: "US", serverId: "global" } });
  expect(b.status === 201, `buy expected 201, got ${b.status} ${b.text}`);
  num3 = b.json.activation;
  const before = await req("/api/wallet", { token });
  const r = await req(`/api/numbers/${num3.id}/cancel`, { method: "POST", token });
  expect(r.status === 200 && r.json?.activation?.status === "cancelled", `expected 200 cancelled, got ${r.status} ${r.text}`);
  const after = await req("/api/wallet", { token });
  expect(Math.abs(after.json.balance - (before.json.balance + num3.price)) < 0.001, `balance ${before.json.balance} -> ${after.json.balance}, expected +$${num3.price}`);
  return `HTTP ${r.status}, refunded $${num3.price}, balance $${after.json.balance}`;
});
await check("legacy serverId real-sim buy -> stored as ltr2, simulated refundable cancel", async () => {
  const b = await req("/api/numbers/buy", { method: "POST", token, body: { serviceId: "whatsapp", service: "WhatsApp", countryCode: "US", serverId: "real-sim" } });
  expect(b.status === 201, `buy expected 201, got ${b.status} ${b.text}`);
  expect(b.json.activation.server === "ltr2" && b.json.activation.refundable === true, `legacy buy=${JSON.stringify(b.json.activation)}`);
  const r = await req(`/api/numbers/${b.json.activation.id}/cancel`, { method: "POST", token });
  expect(r.status === 200 && r.json?.activation?.status === "cancelled", `simulated cancel expected 200, got ${r.status} ${r.text}`);
  return `HTTP ${r.status} (demo refundable; real providers are non-refundable)`;
});
await check("quantity buy x2 + combo + multiple + specific/price-changed guards", async () => {
  const q = await req("/api/numbers/buy", { method: "POST", token, body: { serverId: "str1", serviceId: "whatsapp", countryCode: "US", quantity: 2, state: "WI", areaCodes: ["262"] } });
  expect(q.status === 201 && q.json.fulfilledQuantity === 2 && q.json.activations.length === 2, `quantity buy=${q.status} ${q.text}`);
  expect(Math.abs(q.json.chargedTotal - q.json.unitPrice * 2) < 0.001, "quantity charged total");
  const combo = await req("/api/numbers/buy", { method: "POST", token, body: { serverId: "all-in-one", orderType: "combo", comboServiceIds: ["whatsapp", "telegram"], countryCode: "US", validity: "15-30" } });
  expect(combo.status === 201 && combo.json.fulfilledQuantity === 1, `combo=${combo.status} ${combo.text}`);
  const multi = await req("/api/numbers/buy", { method: "POST", token, body: { serverId: "str2", orderType: "multiple", serviceIds: ["whatsapp", "telegram"], quantity: 1, countryCode: "US" } });
  expect(multi.status === 201 && multi.json.fulfilledQuantity === 2, `multiple=${multi.status} ${multi.text}`);
  const specific = await req("/api/numbers/buy", { method: "POST", token, body: { serverId: "str2", orderType: "specific", specificNumber: "+12625550100", serviceId: "whatsapp" } });
  expect(specific.status === 400, `specific buy must 400, got ${specific.status} ${specific.text}`);
  const changed = await req("/api/numbers/buy", { method: "POST", token, body: { serverId: "global", offerId: waUsOffer.offerId, expectedTotal: 0.01 } });
  expect(changed.status === 409 && changed.json.code === "price_changed" && changed.json.currentTotal === waUsOffer.price, `price_changed=${changed.status} ${changed.text}`);
  return "quantity/combo/multiple 201, specific 400, price_changed 409";
});
await check("prefixes + check-specific (demo stock unknown, no guarantee)", async () => {
  const p = await req(`/api/catalog/prefixes?serverId=str1&serviceId=whatsapp&countryCode=US`, { token });
  expect(p.status === 200 && p.json.supported === true && p.json.prefixes.length > 0, `prefixes=${p.status} ${p.text.slice(0, 200)}`);
  const racine = p.json.prefixes.find((x) => x.areaCode === "262");
  expect(racine && racine.city === "Racine" && racine.state === "WI" && racine.stock === null, `racine=${JSON.stringify(racine)}`);
  const c = await req("/api/numbers/check-specific", { method: "POST", token, body: { serverId: "str2", phone: "+12625550100", serviceId: "whatsapp", countryCode: "US" } });
  expect(c.status === 200 && c.json.canGuarantee === false && c.json.exactAvailable === null && c.json.areaCode === "262", `check=${c.status} ${c.text}`);
  return `prefixes=${p.json.prefixes.length}, check areaCode=${c.json.areaCode}`;
});
await check("top-up submit again after approval -> 400", async () => {
  const r = await req(`/api/wallet/topup/${topupId}/confirm`, { method: "POST", token });
  expect(r.status === 400, `expected 400, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("api-keys: new user has none -> generate -> regenerate", async () => {
  const g = await req("/api/api-keys", { token });
  expect(g.status === 200 && g.json?.key === null && g.json?.hasKey === false, `expected no key initially, got ${g.status} ${g.text}`);
  const gen = await req("/api/api-keys/generate", { method: "POST", token });
  expect(gen.status === 200 && gen.json?.key?.startsWith("npk_") && gen.json?.hasKey === true, `expected generated npk_ key, got ${gen.status} ${gen.text}`);
  expect(gen.json?.masked?.includes("••"), "expected masked key");
  const r = await req("/api/api-keys/regenerate", { method: "POST", token });
  expect(r.status === 200 && r.json?.key?.startsWith("npk_") && r.json.key !== gen.json.key, `expected new key, got ${r.status} ${r.text}`);
  apiKey = r.json.key;
  return `HTTP ${r.status}, new key ${apiKey.slice(0, 12)}…`;
});
await check("public /api/v1/numbers with API key", async () => {
  const r = await req("/api/v1/numbers", { apiKey });
  expect(r.status === 200 && Array.isArray(r.json?.numbers), `expected 200 + numbers, got ${r.status} ${r.text}`);
  expect(r.json.numbers.length >= 4, `expected >=4 numbers, got ${r.json.numbers.length}`);
  return `HTTP ${r.status}, ${r.json.numbers.length} number(s)`;
});
await check("public /api/v1/numbers/:id/sms with API key", async () => {
  const r = await req(`/api/v1/numbers/${num1.id}/sms`, { apiKey });
  expect(r.status === 200 && r.json?.code, `expected 200 + code, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}, ${r.json.number} -> code ${r.json.code}`;
});
await check("public /api/v1 without key -> 401", async () => {
  const r = await req("/api/v1/numbers");
  expect(r.status === 401, `expected 401, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("per-number API link /a/:token (no auth)", async () => {
  const tokenPart = num1.apiLink.split("/a/")[1];
  const r = await req(`/a/${tokenPart}`);
  expect(r.status === 200 && r.json?.code, `expected 200 + code, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}, code ${r.json.code}`;
});
await check("referrals start empty (real data only)", async () => {
  const r = await req("/api/referrals", { token });
  expect(r.status === 200, `expected 200, got ${r.status} ${r.text}`);
  expect(r.json?.stats?.invited === 0 && r.json?.stats?.earned === 0, `expected empty stats, got ${JSON.stringify(r.json?.stats)}`);
  expect(Array.isArray(r.json?.invited) && r.json.invited.length === 0, "expected empty invited list");
  return `HTTP ${r.status}, code=${r.json.code}`;
});
await check("referral: referred user spends -> referrer earns 5%", async () => {
  // Register a second user with the first user's referral code, then buy.
  const ref = await req("/api/referrals", { token });
  const code = ref.json.code;
  const reg = await req("/api/auth/register", { method: "POST", body: { name: "Referred Friend", email: `ref-${Date.now()}@example.com`, password, referralCode: code } });
  expect(reg.status === 201, `register expected 201, got ${reg.status} ${reg.text}`);
  const apply = await req("/api/referrals/apply", { method: "POST", token: reg.json.token, body: { code } });
  // apply must fail: the code was already applied at register time.
  expect(apply.status === 400, `apply-after-register expected 400, got ${apply.status} ${apply.text}`);
  // Referred users also start at $0.00 — top up before buying.
  const top = await req("/api/wallet/topup", { method: "POST", token: reg.json.token, body: { amount: 1, method: "USDT_TRC20" } });
  expect(top.status === 201, `top-up expected 201, got ${top.status} ${top.text}`);
  const sub = await req(`/api/wallet/topup/${top.json.id}/confirm`, { method: "POST", token: reg.json.token });
  expect(sub.status === 200 && sub.json?.status === "pending", `top-up submit expected 200 pending, got ${sub.status} ${sub.text}`);
  const conf = await req(`/api/wallet/topup/${top.json.id}/approve`, { method: "POST", adminKey });
  expect(conf.status === 200, `top-up approve expected 200, got ${conf.status} ${conf.text}`);
  const buy = await req("/api/numbers/buy", { method: "POST", token: reg.json.token, body: { serviceId: "whatsapp", service: "WhatsApp", countryCode: "US", serverId: "global" } });
  expect(buy.status === 201, `buy expected 201, got ${buy.status} ${buy.text}`);
  const mine = await req("/api/referrals", { token });
  expect(mine.json?.stats?.invited === 1, `invited=${mine.json?.stats?.invited}`);
  const expectedEarned = Math.round(waUsOffer.price * 0.05 * 100) / 100;
  expect(Math.abs(mine.json?.stats?.earned - expectedEarned) < 0.001, `earned=${mine.json?.stats?.earned}, expected ${expectedEarned} (5% of $${waUsOffer.price})`);
  return `HTTP 200, invited=1, earned=$${mine.json.stats.earned}`;
});
await check("forgot-password unconfigured SMTP -> honest 503", async () => {
  const r = await req("/api/auth/forgot-password", { method: "POST", body: { email } });
  expect(r.status === 503 && /not configured/i.test(r.json?.error || ""), `expected 503 not configured, got ${r.status} ${r.text}`);
  return `HTTP ${r.status}`;
});
await check("change-password", async () => {
  const r = await req("/api/auth/change-password", { method: "POST", token, body: { currentPassword: password, newPassword: "smoke-pass-456" } });
  expect(r.status === 200 && r.json?.token, `expected 200 + fresh token, got ${r.status} ${r.text}`);
  token = r.json.token;
  const login = await req("/api/auth/login", { method: "POST", body: { email, password: "smoke-pass-456" } });
  expect(login.status === 200, `re-login expected 200, got ${login.status} ${login.text}`);
  return `HTTP ${r.status}, re-login OK`;
});

const finalWallet = await req("/api/wallet", { token });
console.log(`\nAll ${step} smoke checks passed. User: ${email} (id ${userId}). Final balance: $${finalWallet.json?.balance}.`);
