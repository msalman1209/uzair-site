// Phase 2 nextpva-parity backend tests — in-memory MongoDB, simulated
// provider only, fake wallet addresses, fake local SMTP server. NO real
// network/provider calls, NO purchases, NO real secrets.
// Run: npm run test:phase2 (also part of test:provider).
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";

// Env must be set before importing the app (config reads env at import;
// dotenv never overrides already-set vars, so backend/.env cannot leak in).
const dbPath = fs.mkdtempSync(path.join(os.homedir(), ".cache", "mongodb-mem-phase2-"));
const mongod = await MongoMemoryServer.create({ instance: { dbPath } });
Object.assign(process.env, {
  MONGODB_URI: mongod.getUri(),
  JWT_SECRET: "phase2-test-jwt-secret",
  SMS_PROVIDER: "simulated",
  SMS_PROVIDER_LTR1: "simulated",
  SMS_PROVIDER_LTR2: "simulated",
  SMS_PROVIDER_STR1: "simulated",
  SMS_PROVIDER_STR2: "simulated",
  SMS_PROVIDER_GLOBAL: "simulated",
  SMS_PROVIDER_REAL_SIM: "simulated",
  SMS_PROVIDER_API: "simulated",
  SMS_PROVIDER_AREA_CODE: "simulated",
  APICC_FX_LIVE: "0",
  ICKSMS_API_KEY: "",
  APICC_API_KEY: "",
  WALLET_USDT_TRC20_ADDRESS: "TTestFakeAddressForPhase2Only123",
  WALLET_USDT_BEP20_ADDRESS: "",
  WALLET_USDC_BEP20_ADDRESS: "",
  WALLET_BTC_ADDRESS: "",
  WALLET_ETH_ADDRESS: "",
  WALLET_LTC_ADDRESS: "",
  WALLET_SOL_ADDRESS: "",
  ADMIN_API_KEY: "test-admin-key-phase2",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASS: "",
  SMTP_FROM: "",
  SMTP_SECURE: "",
  DASHBOARD_BANNER_TEXT: "Phase2 test banner",
  SUPPORT_TELEGRAM_URL: "https://t.me/example-support",
  FRONTEND_URL: "http://localhost:3000",
  BACKEND_PUBLIC_URL: "http://localhost:4000",
  TWO_FACTOR_ENCRYPTION_KEY: "phase2-test-2fa-passphrase",
});

const { default: app } = await import("../src/index.ts");
const { connectDb, disconnectDb, User, Activation } = await import("../src/db.ts");
const { config } = await import("../src/config.ts");
const { totpCode } = await import("../src/services/totp.ts");

await connectDb();
const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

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
async function req(p, { method = "GET", token, apiKey, adminKey, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (apiKey) headers["X-API-Key"] = apiKey;
  if (adminKey) headers["X-Admin-Key"] = adminKey;
  const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
let seq = 0;
async function register(name = "Phase2 User", extra = {}) {
  seq++;
  const email = `phase2-${Date.now()}-${seq}@example.com`;
  const password = "phase2-pass-123";
  const r = await req("/api/auth/register", { method: "POST", body: { name, email, password, ...extra } });
  expect(r.status === 201, `register ${r.status} ${r.text}`);
  return { email, password, token: r.json.token, user: r.json.user };
}
async function fund(userId, amount) {
  await User.updateOne({ id: userId }, { $inc: { balance: amount } });
}
async function buyWhatsapp(token) {
  const r = await req("/api/numbers/buy", {
    method: "POST", token,
    body: { serverId: "global", serviceId: "whatsapp", countryCode: "US" },
  });
  expect(r.status === 201, `buy ${r.status} ${r.text}`);
  return r.json;
}
const adminKey = process.env.ADMIN_API_KEY;

// --- Site config + publicUser shape ---
await test("site-config returns banner + support url from env", async () => {
  const r = await req("/api/site-config");
  expect(r.status === 200 && r.json.bannerText === "Phase2 test banner", r.text);
  expect(r.json.supportTelegramUrl === "https://t.me/example-support", r.text);
});

const main = await register("Main User");
await test("publicUser has notifications + twoFactorEnabled=false", async () => {
  expect(main.user.notifications && typeof main.user.notifications.sms === "boolean", JSON.stringify(main.user));
  expect(main.user.twoFactorEnabled === false, JSON.stringify(main.user));
});

// --- Wallet methods gating / mins / card ---
await test("wallet methods lists all 8 with honest availability", async () => {
  const r = await req("/api/wallet/methods", { token: main.token });
  expect(r.status === 200 && r.json.methods.length === 8, r.text);
  const byId = Object.fromEntries(r.json.methods.map((m) => [m.id, m]));
  expect(byId.USDT_TRC20.available && byId.USDT_TRC20.configured && byId.USDT_TRC20.address, "trc20 available");
  for (const id of ["USDT_BEP20", "USDC_BEP20", "BTC", "ETH", "LTC", "SOL"]) {
    expect(byId[id].available === false && byId[id].configured === false && byId[id].address === null, `${id} unavailable`);
    expect(byId[id].unavailableReason, `${id} reason`);
  }
  expect(byId.CARD.available === false && /not set up|coming soon/i.test(byId.CARD.unavailableReason), "card reason");
  expect(byId.USDT_TRC20.minAmount === 1 && byId.BTC.minAmount === 5 && byId.ETH.minAmount === 5, "mins stable/btc/eth");
  expect(byId.LTC.minAmount === 2 && byId.SOL.minAmount === 2 && byId.USDC_BEP20.minAmount === 1, "mins ltc/sol/usdc");
  for (const m of r.json.methods) {
    expect(m.label && m.asset && m.network && m.note && m.eta, `method fields ${m.id}`);
  }
});

await test("topup rejects card, unconfigured method, and below-min amounts", async () => {
  const card = await req("/api/wallet/topup", { method: "POST", token: main.token, body: { amount: 10, method: "CARD" } });
  expect(card.status === 400 && /card/i.test(card.json.error), `card ${card.status} ${card.text}`);
  const btc = await req("/api/wallet/topup", { method: "POST", token: main.token, body: { amount: 10, method: "BTC" } });
  expect(btc.status === 400 && /not set up/i.test(btc.json.error), `btc ${btc.status} ${btc.text}`);
  const low = await req("/api/wallet/topup", { method: "POST", token: main.token, body: { amount: 0.5, method: "USDT_TRC20" } });
  expect(low.status === 400 && /at least/i.test(low.json.error), `low ${low.status} ${low.text}`);
  const lowBtc = await req("/api/wallet/topup", { method: "POST", token: main.token, body: { amount: 1, method: "BTC" } });
  expect(lowBtc.status === 400 && /at least \$5/i.test(lowBtc.json.error), `lowBtc ${lowBtc.text}`);
});

await test("configuring a BEP20 address makes that method available", async () => {
  config.walletUsdtBep20Address = "0xFakeBep20AddressForPhase2";
  try {
    const r = await req("/api/wallet/methods", { token: main.token });
    const bep = r.json.methods.find((m) => m.id === "USDT_BEP20");
    expect(bep.available && bep.address === "0xFakeBep20AddressForPhase2", JSON.stringify(bep));
    const top = await req("/api/wallet/topup", { method: "POST", token: main.token, body: { amount: 2, method: "USDT_BEP20" } });
    expect(top.status === 201 && top.json.methodLabel === "USDT (BEP20)", top.text);
  } finally {
    config.walletUsdtBep20Address = "";
  }
});

// --- Wallet history / pending / approve / reject / no double ---
const walletUser = await register("Wallet User");
let approvedTopupId;
await test("pending topup appears in history/topups + admin pending with methodLabel/status", async () => {
  const top = await req("/api/wallet/topup", { method: "POST", token: walletUser.token, body: { amount: 20, method: "USDT_TRC20" } });
  expect(top.status === 201, top.text);
  approvedTopupId = top.json.id;
  const confirm = await req(`/api/wallet/topup/${approvedTopupId}/confirm`, { method: "POST", token: walletUser.token, body: { txRef: "fake-tx-ref" } });
  expect(confirm.status === 200 && confirm.json.status === "pending", confirm.text);
  const w = await req("/api/wallet", { token: walletUser.token });
  expect(w.json.balance === 0, `balance before approve ${w.json.balance}`);
  const hist = w.json.history.find((h) => h.id === approvedTopupId);
  expect(hist && hist.type === "topup" && hist.status === "pending" && hist.detail && hist.desc, JSON.stringify(hist));
  const row = w.json.topups.find((t) => t.id === approvedTopupId);
  expect(row && row.methodLabel === "USDT (TRC20)" && row.status === "pending" && row.txRef === "fake-tx-ref" && row.address, JSON.stringify(row));
  const pending = await req("/api/wallet/topups/pending", { adminKey });
  const prow = pending.json.pending.find((t) => t.id === approvedTopupId);
  expect(prow && prow.methodLabel === "USDT (TRC20)" && prow.status === "pending", JSON.stringify(prow));
});

await test("approve credits once (history shows confirmed topup once) + notification", async () => {
  const r = await req(`/api/wallet/topup/${approvedTopupId}/approve`, { method: "POST", adminKey });
  expect(r.status === 200 && r.json.balance === 20, r.text);
  const again = await req(`/api/wallet/topup/${approvedTopupId}/approve`, { method: "POST", adminKey });
  expect(again.status === 400, `double approve ${again.status}`);
  const w = await req("/api/wallet", { token: walletUser.token });
  expect(w.json.balance === 20, `balance ${w.json.balance}`);
  const topupEntries = w.json.history.filter((h) => h.type === "topup" && h.amount === 20);
  expect(topupEntries.length === 1 && topupEntries[0].status === "completed", JSON.stringify(topupEntries));
  expect(w.json.transactions[0].detail && w.json.transactions[0].status === "completed", "tx detail/status");
  const n = await req("/api/notifications", { token: walletUser.token });
  expect(n.json.notifications.some((x) => x.type === "topup_approved"), JSON.stringify(n.json));
  expect(n.json.unreadCount >= 1, "unread count");
});

await test("reject credits nothing, history shows rejected + notification, no double-decide", async () => {
  const top = await req("/api/wallet/topup", { method: "POST", token: walletUser.token, body: { amount: 5, method: "USDT_TRC20" } });
  const rej = await req(`/api/wallet/topup/${top.json.id}/reject`, { method: "POST", adminKey });
  expect(rej.status === 200 && rej.json.status === "rejected", rej.text);
  const again = await req(`/api/wallet/topup/${top.json.id}/reject`, { method: "POST", adminKey });
  expect(again.status === 400, `double reject ${again.status}`);
  const approveRejected = await req(`/api/wallet/topup/${top.json.id}/approve`, { method: "POST", adminKey });
  expect(approveRejected.status === 400, `approve rejected ${approveRejected.status}`);
  const w = await req("/api/wallet", { token: walletUser.token });
  expect(w.json.balance === 20, `balance ${w.json.balance}`);
  const hist = w.json.history.find((h) => h.id === top.json.id);
  expect(hist && hist.status === "rejected", JSON.stringify(hist));
  const n = await req("/api/notifications", { token: walletUser.token });
  expect(n.json.notifications.some((x) => x.type === "topup_rejected"), "reject notification");
});

// --- API keys lifecycle ---
const keyUser = await register("Key User");
let generatedKey;
await test("new user has no API key; generate creates, generate again returns existing", async () => {
  const g = await req("/api/api-keys", { token: keyUser.token });
  expect(g.status === 200 && g.json.key === null && g.json.hasKey === false && g.json.masked === null && g.json.prefix === null, g.text);
  const gen = await req("/api/api-keys/generate", { method: "POST", token: keyUser.token });
  expect(gen.status === 200 && gen.json.key?.startsWith("npk_") && gen.json.hasKey === true, gen.text);
  generatedKey = gen.json.key;
  const gen2 = await req("/api/api-keys/generate", { method: "POST", token: keyUser.token });
  expect(gen2.json.key === generatedKey, "generate returns existing");
});

await test("regenerate replaces (old key fails), revoke clears (key fails)", async () => {
  const ok = await req("/api/v1/balance", { apiKey: generatedKey });
  expect(ok.status === 200 && ok.json.currency === "USD", ok.text);
  const regen = await req("/api/api-keys/regenerate", { method: "POST", token: keyUser.token });
  expect(regen.json.key && regen.json.key !== generatedKey, regen.text);
  const oldFails = await req("/api/v1/balance", { apiKey: generatedKey });
  expect(oldFails.status === 401, `old key ${oldFails.status}`);
  const revoke = await req("/api/api-keys/revoke", { method: "POST", token: keyUser.token });
  expect(revoke.json.key === null && revoke.json.hasKey === false, revoke.text);
  const revokedFails = await req("/api/v1/balance", { apiKey: regen.json.key });
  expect(revokedFails.status === 401, `revoked key ${revokedFails.status}`);
  const g = await req("/api/api-keys", { token: keyUser.token });
  expect(g.json.key === null && g.json.hasKey === false, g.text);
});

// --- Public API ---
const pub = await register("Public User");
await fund(pub.user.id, 50);
const pubKey = (await req("/api/api-keys/generate", { method: "POST", token: pub.token })).json.key;

await test("public balance/servers/services with no cost exposure", async () => {
  const bal = await req("/api/v1/balance", { apiKey: pubKey });
  expect(bal.json.balance === 50 && bal.json.currency === "USD", bal.text);
  const servers = await req("/api/v1/servers", { apiKey: pubKey });
  expect(servers.json.servers.length === 6, servers.text);
  const ltr1 = servers.json.servers.find((s) => s.id === "ltr1");
  expect(ltr1 && typeof ltr1.available === "boolean" && ltr1.serviceCount > 0 && ltr1.countryCount > 0, JSON.stringify(ltr1));
  const services = await req("/api/v1/services?server=ltr1", { apiKey: pubKey });
  expect(services.json.server === "ltr1" && services.json.services.length > 0 && services.json.offers.length > 0, services.text.slice(0, 200));
  expect(services.json.offers[0].price > 0, "customer price present");
  for (const forbidden of ["providerPrice", "providerItemRef", "provider_price", "markup", "fxRate", "currency\":\"CNY", "currency\":\"USDT"]) {
    expect(!services.text.includes(forbidden), `services leaks ${forbidden}`);
    expect(!servers.text.includes(forbidden), `servers leaks ${forbidden}`);
  }
  const unknown = await req("/api/v1/services?server=nope", { apiKey: pubKey });
  expect(unknown.status === 400, `unknown server ${unknown.status}`);
});

await test("public orders create/get/cancel (waiting status, refunded flag)", async () => {
  const created = await req("/api/v1/orders", {
    method: "POST", apiKey: pubKey,
    body: { serverId: "global", serviceId: "whatsapp", countryCode: "US" },
  });
  expect(created.status === 201, created.text);
  expect(created.json.order.status === "waiting" && created.json.order.rawStatus === "listening", JSON.stringify(created.json.order));
  expect(created.json.orders.length === 1 && created.json.chargedTotal > 0, created.text);
  expect(created.json.order.refunded === false, "refunded false");
  const got = await req(`/api/v1/orders/${created.json.order.id}`, { apiKey: pubKey });
  expect(got.json.order.id === created.json.order.id && got.json.order.status === "waiting", got.text);
  const balBefore = (await req("/api/v1/balance", { apiKey: pubKey })).json.balance;
  const cancelled = await req(`/api/v1/orders/${created.json.order.id}/cancel`, { method: "POST", apiKey: pubKey });
  expect(cancelled.status === 200 && cancelled.json.order.status === "cancelled" && cancelled.json.order.refunded === true, cancelled.text);
  expect(Math.abs(cancelled.json.balance - (balBefore + created.json.chargedTotal)) < 0.001, "refund credited");
  const numbers = await req("/api/v1/numbers", { apiKey: pubKey });
  expect(numbers.json.numbers.length >= 1 && numbers.json.numbers[0].refunded === true, numbers.text.slice(0, 200));
  const sms = await req(`/api/v1/numbers/${created.json.order.id}/sms`, { apiKey: pubKey });
  expect(sms.status === 200 && sms.json.id === created.json.order.id, sms.text);
});

// --- Transfer ---
const sender = await register("Sender User");
const recipient = await register("Recipient User");
await fund(sender.user.id, 50);
await test("transfer rules: self/nonexistent/ambiguous phone rejected", async () => {
  const first = (await buyWhatsapp(sender.token)).activation;
  const second = (await buyWhatsapp(sender.token)).activation;
  sender._first = first;
  sender._second = second;
  const self = await req(`/api/numbers/${first.id}/transfer`, { method: "POST", token: sender.token, body: { email: sender.email } });
  expect(self.status === 400, `self ${self.status} ${self.text}`);
  const ghost = await req(`/api/numbers/${first.id}/transfer`, { method: "POST", token: sender.token, body: { email: "nobody-here@example.com" } });
  expect(ghost.status === 404, `ghost ${ghost.status} ${ghost.text}`);
  // Force an ambiguous phone match, then transfer by phone must refuse.
  await Activation.updateOne({ id: second.id }, { $set: { number: first.number } });
  const ambiguous = await req("/api/numbers/transfer", {
    method: "POST", token: sender.token,
    body: { phoneNumber: first.number, email: recipient.email },
  });
  expect(ambiguous.status === 409, `ambiguous ${ambiguous.status} ${ambiguous.text}`);
});

await test("transfer by id rotates api link, audit tx + notifications both sides", async () => {
  const first = sender._first;
  const oldToken = first.apiLink.split("/a/")[1];
  const r = await req(`/api/numbers/${first.id}/transfer`, { method: "POST", token: sender.token, body: { email: recipient.email } });
  expect(r.status === 200 && r.json.transferred.recipientEmail === recipient.email && r.json.transferred.number === first.number, r.text);
  const senderList = await req("/api/numbers", { token: sender.token });
  expect(!senderList.json.activations.some((a) => a.id === first.id), "sender no longer owns it");
  const recipientList = await req("/api/numbers", { token: recipient.token });
  const moved = recipientList.json.activations.find((a) => a.id === first.id);
  expect(moved && moved.apiLink !== first.apiLink, "recipient owns it with rotated link");
  const oldLink = await req(`/a/${oldToken}`);
  expect(oldLink.status === 404, `old link ${oldLink.status}`);
  const newLink = await req(`/a/${moved.apiLink.split("/a/")[1]}`);
  expect(newLink.status === 200 && newLink.json.number === first.number, newLink.text);
  const senderWallet = await req("/api/wallet", { token: sender.token });
  expect(senderWallet.json.transactions.some((t) => t.type === "transfer" && t.amount === 0), "sender audit tx");
  const recipientWallet = await req("/api/wallet", { token: recipient.token });
  expect(recipientWallet.json.transactions.some((t) => t.type === "transfer" && t.amount === 0), "recipient audit tx");
  const sn = await req("/api/notifications", { token: sender.token });
  expect(sn.json.notifications.some((n) => n.type === "transfer_sent"), "sender notification");
  const rn = await req("/api/notifications", { token: recipient.token });
  expect(rn.json.notifications.some((n) => n.type === "transfer_received"), "recipient notification");
});

await test("transfer by phone works when unambiguous; expired cannot transfer", async () => {
  const second = sender._second;
  const r = await req("/api/numbers/transfer", {
    method: "POST", token: sender.token,
    body: { phoneNumber: sender._first.number, email: recipient.email }, // second was renumbered to this above
  });
  expect(r.status === 200 && r.json.transferred.id === second.id, r.text);
  const expiredId = `act-expired-${Date.now()}`;
  await Activation.create({
    id: expiredId, user_id: sender.user.id, service: "WhatsApp", country: "United States",
    country_code: "US", server: "global", server_name: "Global OTP", number: "+12625550999",
    price: 1, status: "expired", code: null, created_at: Date.now() - 100000,
    expires_at: Date.now() - 1000, api_link: "http://localhost:4000/a/expiredtok",
    api_token: `expiredtok-${Date.now()}`, refundable: 1, refunded: false,
    provider: "simulated", provider_activation_id: null, provider_price: null, provider_expires_at: null,
  });
  const expired = await req(`/api/numbers/${expiredId}/transfer`, { method: "POST", token: sender.token, body: { email: recipient.email } });
  expect(expired.status === 400, `expired ${expired.status} ${expired.text}`);
});

// --- Referrals ---
await test("referral history records per-purchase earning + notification", async () => {
  const referrer = await register("Referrer User");
  const code = (await req("/api/referrals", { token: referrer.token })).json.code;
  const friend = await register("Friend User", { referralCode: code });
  await fund(friend.user.id, 50);
  const bought = await buyWhatsapp(friend.token);
  const refs = await req("/api/referrals", { token: referrer.token });
  expect(refs.json.commissionRate === 0.05 && refs.json.stats.invited === 1, refs.text);
  expect(refs.json.history.length === 1, JSON.stringify(refs.json.history));
  const h = refs.json.history[0];
  expect(h.friend === "Friend User" && Math.abs(h.purchase - bought.chargedTotal) < 0.001, JSON.stringify(h));
  expect(Math.abs(h.earned - Math.round(bought.chargedTotal * 0.05 * 100) / 100) < 0.001, JSON.stringify(h));
  expect(h.date, "history date");
  expect(refs.json.invited[0].name === "Friend User", JSON.stringify(refs.json.invited));
  const n = await req("/api/notifications", { token: referrer.token });
  expect(n.json.notifications.some((x) => x.type === "referral_earned"), "referral notification");
});

// --- Notifications: code received, dedupe, toggle, read ---
await test("code-received notification deduped, read + read-all, sms toggle respected", async () => {
  const u = await register("Notify User");
  await fund(u.user.id, 50);
  const bought = await buyWhatsapp(u.token);
  const sim = await req(`/api/numbers/${bought.activation.id}/simulate-sms`, { method: "POST", token: u.token });
  expect(sim.status === 200 && sim.json.activation.code, sim.text);
  await req("/api/numbers", { token: u.token }); // refresh must not duplicate
  let n = await req("/api/notifications", { token: u.token });
  const codeNotes = n.json.notifications.filter((x) => x.type === "code_received");
  expect(codeNotes.length === 1 && codeNotes[0].href, JSON.stringify(n.json.notifications));
  expect(n.json.unreadCount === 1, `unread ${n.json.unreadCount}`);
  const read = await req(`/api/notifications/${codeNotes[0].id}/read`, { method: "POST", token: u.token });
  expect(read.status === 200 && read.json.unreadCount === 0, read.text);
  // Toggle validation + sms off suppresses the next code notification.
  const badToggle = await req("/api/auth/me", { method: "PATCH", token: u.token, body: { notifications: { sms: "yes" } } });
  expect(badToggle.status === 400, `bad toggle ${badToggle.status}`);
  const patched = await req("/api/auth/me", { method: "PATCH", token: u.token, body: { name: "Notify Renamed", notifications: { sms: false } } });
  expect(patched.status === 200 && patched.json.user.name === "Notify Renamed" && patched.json.user.notifications.sms === false, patched.text);
  expect(patched.json.user.notifications.email === true, "notification merge keeps other toggles");
  const bought2 = await buyWhatsapp(u.token);
  await req(`/api/numbers/${bought2.activation.id}/simulate-sms`, { method: "POST", token: u.token });
  n = await req("/api/notifications", { token: u.token });
  expect(n.json.notifications.filter((x) => x.type === "code_received").length === 1, "sms toggle suppresses");
  const readAll = await req("/api/notifications/read-all", { method: "POST", token: u.token });
  expect(readAll.status === 200 && readAll.json.unreadCount === 0, readAll.text);
});

// --- Sessions: change password + sign out everywhere ---
await test("change-password invalidates other sessions, returns fresh token", async () => {
  const u = await register("Session User");
  const other = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password } });
  const changed = await req("/api/auth/change-password", {
    method: "POST", token: u.token,
    body: { currentPassword: u.password, newPassword: "phase2-pass-456" },
  });
  expect(changed.status === 200 && changed.json.token, changed.text);
  const stale = await req("/api/auth/me", { token: other.json.token });
  expect(stale.status === 401, `other session ${stale.status}`);
  const fresh = await req("/api/auth/me", { token: changed.json.token });
  expect(fresh.status === 200, `fresh token ${fresh.status}`);
  const relogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: "phase2-pass-456" } });
  expect(relogin.status === 200, relogin.text);
  u._token = changed.json.token;
  u._password = "phase2-pass-456";
  globalThis._sessionUser = u;
});

await test("sign-out-everywhere invalidates current token too", async () => {
  const u = globalThis._sessionUser;
  const out = await req("/api/auth/sign-out-everywhere", { method: "POST", token: u._token });
  expect(out.status === 200, out.text);
  const me = await req("/api/auth/me", { token: u._token });
  expect(me.status === 401, `me after sign-out ${me.status}`);
  const relogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u._password } });
  expect(relogin.status === 200 && relogin.json.token, relogin.text);
});

// --- 2FA ---
await test("2FA setup/verify/login gating/disable", async () => {
  const u = await register("Two Factor User");
  const wrongPw = await req("/api/auth/2fa/setup", { method: "POST", token: u.token, body: { password: "wrong-password" } });
  expect(wrongPw.status === 401, `setup wrong pw ${wrongPw.status}`);
  const setup = await req("/api/auth/2fa/setup", { method: "POST", token: u.token, body: { password: u.password } });
  expect(setup.status === 200 && setup.json.secret && setup.json.otpauthUrl.includes("otpauth://totp/"), setup.text);
  const secret = setup.json.secret;
  const wrongCode = totpCode(secret) === "000000" ? "111111" : "000000";
  const badVerify = await req("/api/auth/2fa/verify", { method: "POST", token: u.token, body: { code: wrongCode } });
  expect(badVerify.status === 400, `bad verify ${badVerify.status}`);
  const verify = await req("/api/auth/2fa/verify", { method: "POST", token: u.token, body: { code: totpCode(secret) } });
  expect(verify.status === 200 && verify.json.user.twoFactorEnabled === true, verify.text);
  expect(!verify.text.includes(secret), "secret not returned after setup");
  const noCode = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password } });
  expect(noCode.status === 401 && noCode.json.code === "two_factor_required", noCode.text);
  const badLogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password, code: wrongCode } });
  expect(badLogin.status === 401 && badLogin.json.code === "two_factor_required", badLogin.text);
  const goodLogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password, code: totpCode(secret) } });
  expect(goodLogin.status === 200 && goodLogin.json.user.twoFactorEnabled === true, goodLogin.text);
  const badDisable = await req("/api/auth/2fa/disable", { method: "POST", token: goodLogin.json.token, body: { password: u.password, code: wrongCode } });
  expect(badDisable.status === 400, `bad disable ${badDisable.status}`);
  const disable = await req("/api/auth/2fa/disable", { method: "POST", token: goodLogin.json.token, body: { password: u.password, code: totpCode(secret) } });
  expect(disable.status === 200 && disable.json.user.twoFactorEnabled === false, disable.text);
  const plainLogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password } });
  expect(plainLogin.status === 200, plainLogin.text);
});

// --- Forgot / reset ---
await test("forgot-password unconfigured -> honest 503", async () => {
  const r = await req("/api/auth/forgot-password", { method: "POST", body: { email: main.email } });
  expect(r.status === 503 && /not configured/i.test(r.json.error), r.text);
});

await test("forgot/reset via fake SMTP: hashed single-use token, sessions invalidated", async () => {
  const received = [];
  const smtp = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    let authStage = 0;
    let inData = false;
    let data = "";
    socket.write("220 fake.smtp ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            received.push(data);
            data = "";
            socket.write("250 OK queued\r\n");
          } else {
            data += line + "\n";
          }
          continue;
        }
        if (authStage === 1) { authStage = 2; socket.write("334 UGFzc3dvcmQ6\r\n"); continue; }
        if (authStage === 2) { authStage = 0; socket.write("235 Authentication successful\r\n"); continue; }
        const verb = line.split(" ")[0].toUpperCase();
        if (verb === "EHLO" || verb === "HELO") socket.write("250 fake.smtp\r\n");
        else if (verb === "AUTH") { authStage = 1; socket.write("334 VXNlcm5hbWU6\r\n"); }
        else if (verb === "MAIL" || verb === "RCPT") socket.write("250 OK\r\n");
        else if (verb === "DATA") { inData = true; socket.write("354 End data with <CR><LF>.<CR><LF>\r\n"); }
        else if (verb === "QUIT") { socket.write("221 Bye\r\n"); socket.end(); }
        else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
  const u = await register("Reset User");
  Object.assign(config, {
    smtpHost: "127.0.0.1",
    smtpPort: smtp.address().port,
    smtpUser: "fake-smtp-user",
    smtpPass: "fake-smtp-pass",
    smtpFrom: "NEXTPVA <no-reply@example.com>",
    smtpSecure: "0",
  });
  try {
    const forgot = await req("/api/auth/forgot-password", { method: "POST", body: { email: u.email } });
    expect(forgot.status === 200, forgot.text);
    expect(received.length === 1 && received[0].includes("/reset-password?token="), `mail captured: ${received.length}`);
    const token = decodeURIComponent(received[0].match(/token=([^\s]+)/)[1]);
    const unknown = await req("/api/auth/forgot-password", { method: "POST", body: { email: "ghost@example.com" } });
    expect(unknown.status === 200 && received.length === 1, "generic response, no mail for unknown");
    const badReset = await req("/api/auth/reset-password", { method: "POST", body: { token: "not-a-real-token", newPassword: "phase2-pass-789" } });
    expect(badReset.status === 400, `bad token ${badReset.status}`);
    const reset = await req("/api/auth/reset-password", { method: "POST", body: { token, newPassword: "phase2-pass-789" } });
    expect(reset.status === 200, reset.text);
    const reuse = await req("/api/auth/reset-password", { method: "POST", body: { token, newPassword: "phase2-pass-000" } });
    expect(reuse.status === 400, `token reuse ${reuse.status}`);
    const staleSession = await req("/api/auth/me", { token: u.token });
    expect(staleSession.status === 401, `old session after reset ${staleSession.status}`);
    const oldLogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password } });
    expect(oldLogin.status === 401, `old password ${oldLogin.status}`);
    const newLogin = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: "phase2-pass-789" } });
    expect(newLogin.status === 200, newLogin.text);
  } finally {
    Object.assign(config, { smtpHost: "", smtpUser: "", smtpPass: "", smtpFrom: "", smtpSecure: "" });
    smtp.close();
  }
});

// --- Delete account ---
await test("delete account soft-deletes: login/token/API key all refuse, email freed", async () => {
  const u = await register("Delete User");
  await fund(u.user.id, 10);
  const key = (await req("/api/api-keys/generate", { method: "POST", token: u.token })).json.key;
  const badConfirm = await req("/api/auth/delete-account", { method: "POST", token: u.token, body: { password: u.password, confirm: "delete" } });
  expect(badConfirm.status === 400, `bad confirm ${badConfirm.status}`);
  const badPw = await req("/api/auth/delete-account", { method: "POST", token: u.token, body: { password: "wrong-password", confirm: "DELETE" } });
  expect(badPw.status === 401, `bad pw ${badPw.status}`);
  const del = await req("/api/auth/delete-account", { method: "POST", token: u.token, body: { password: u.password, confirm: "DELETE" } });
  expect(del.status === 200, del.text);
  const login = await req("/api/auth/login", { method: "POST", body: { email: u.email, password: u.password } });
  expect(login.status === 401, `login after delete ${login.status}`);
  const me = await req("/api/auth/me", { token: u.token });
  expect(me.status === 401, `token after delete ${me.status}`);
  const api = await req("/api/v1/balance", { apiKey: key });
  expect(api.status === 401, `api key after delete ${api.status}`);
  const reRegister = await req("/api/auth/register", { method: "POST", body: { name: "Delete User Again", email: u.email, password: u.password } });
  expect(reRegister.status === 201, `email freed ${reRegister.status} ${reRegister.text}`);
});

// --- Rate limit (fresh key, last) ---
await test("public API rate limit: 60/min per key, 61st -> 429 + headers", async () => {
  const u = await register("Rate User");
  const key = (await req("/api/api-keys/generate", { method: "POST", token: u.token })).json.key;
  let last;
  for (let i = 1; i <= 61; i++) {
    last = await req("/api/v1/balance", { apiKey: key });
    if (i <= 60) expect(last.status === 200, `request ${i} -> ${last.status}`);
  }
  expect(last.status === 429, `61st -> ${last.status}`);
  expect(last.headers.get("retry-after"), "Retry-After header");
  expect(last.headers.get("x-ratelimit-limit") === "60", "X-RateLimit-Limit header");
  expect(last.headers.get("x-ratelimit-remaining") === "0", "X-RateLimit-Remaining header");
});

console.log(`\nPhase 2: ${passed} passed, ${failed} failed${failures.length ? ` (${failures.join("; ")})` : ""}`);
server.close();
await disconnectDb();
await mongod.stop();
fs.rmSync(dbPath, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
