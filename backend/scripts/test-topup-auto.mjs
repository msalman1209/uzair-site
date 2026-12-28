// Automatic top-up detection tests — in-memory MongoDB, mocked blockchain
// responses, fake wallet addresses. NO live chain calls (chain base URLs
// point at a dead local port; matching uses injected fake fetchers), NO
// real payments, NO real secrets.
// Run: npm run test:topup-auto (also part of test:provider).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";

const TRC20_ADDR = "TAutoDetectTestAddress111111111111"; // 34 chars, base58 shape
const BEP20_ADDR = "0x1111111111111111111111111111111111111111";
console.assert(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(TRC20_ADDR), "test TRC20 address shape");

const dbPath = fs.mkdtempSync(path.join(os.homedir(), ".cache", "mongodb-mem-topup-"));
const mongod = await MongoMemoryServer.create({ instance: { dbPath } });
Object.assign(process.env, {
  MONGODB_URI: mongod.getUri(),
  JWT_SECRET: "topup-auto-test-secret",
  SMS_PROVIDER: "simulated",
  SMS_PROVIDER_LTR1: "simulated",
  SMS_PROVIDER_LTR2: "simulated",
  SMS_PROVIDER_STR1: "simulated",
  SMS_PROVIDER_STR2: "simulated",
  SMS_PROVIDER_GLOBAL: "simulated",
  APICC_FX_LIVE: "0",
  ICKSMS_API_KEY: "",
  APICC_API_KEY: "",
  WALLET_USDT_TRC20_ADDRESS: TRC20_ADDR,
  WALLET_USDT_BEP20_ADDRESS: BEP20_ADDR,
  WALLET_USDC_BEP20_ADDRESS: BEP20_ADDR,
  WALLET_BTC_ADDRESS: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq",
  WALLET_ETH_ADDRESS: BEP20_ADDR,
  WALLET_LTC_ADDRESS: BEP20_ADDR,
  WALLET_SOL_ADDRESS: BEP20_ADDR,
  ADMIN_API_KEY: "topup-auto-test-admin",
  TOPUP_AUTO_DETECT: "1",
  TOPUP_EXPIRY_MINUTES: "120",
  // Dead local endpoints: any accidental default-fetcher call fails fast
  // and offline instead of touching a real chain API.
  TRONGRID_BASE_URL: "http://127.0.0.1:9",
  BSC_RPC_URL: "http://127.0.0.1:9",
  FRONTEND_URL: "http://localhost:3000",
  BACKEND_PUBLIC_URL: "http://localhost:4000",
});

const { default: app } = await import("../src/index.ts");
const { connectDb, disconnectDb, TopUp, User } = await import("../src/db.ts");
const watcher = await import("../src/services/topupWatcher.ts");

await connectDb();
const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name} — ${e.message}`);
  }
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function req(p, { method = "GET", token, adminKey, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (adminKey) headers["X-Admin-Key"] = adminKey;
  const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function register(name = "Topup User") {
  seq++;
  const email = `topup-${Date.now()}-${seq}@example.com`;
  const r = await req("/api/auth/register", { method: "POST", body: { name, email, password: "topup-pass-123" } });
  expect(r.status === 201, `register ${r.status} ${r.text}`);
  return { email, token: r.json.token, user: r.json.user };
}
const adminKey = process.env.ADMIN_API_KEY;
const balanceOf = async (userId) => (await User.findOne({ id: userId }).lean()).balance;
const transfer = (exact, txHash, confirmed = true, timestampMs = Date.now()) => ({
  txHash,
  to: TRC20_ADDR,
  units4: watcher.exactToUnits4(exact),
  timestampMs,
  confirmations: confirmed ? 20 : 1,
  confirmed,
});
const fakeFetcher = (transfers) => async () => transfers;

const user = await register();

await test("auto invoice gets unique exact amount + expiry, second differs", async () => {
  const a = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 10, method: "USDT_TRC20" } });
  expect(a.status === 201, a.text);
  expect(a.json.autoDetect === true, JSON.stringify(a.json));
  expect(/^10\.00\d\d$/.test(a.json.exactAmount) && a.json.exactAmount !== "10.0000", a.json.exactAmount);
  expect(a.json.expiresAt > Date.now() + 100 * 60000, String(a.json.expiresAt));
  const b = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 10, method: "USDT_TRC20" } });
  expect(b.json.exactAmount !== a.json.exactAmount, `${a.json.exactAmount} vs ${b.json.exactAmount}`);
  user.invoiceA = a.json;
  user.invoiceB = b.json;
});

await test("methods list is USDT only, both auto-detect", async () => {
  const r = await req("/api/wallet/methods", { token: user.token });
  expect(r.json.methods.map((m) => m.id).join(",") === "USDT_BEP20,USDT_TRC20", r.text);
  const byId = Object.fromEntries(r.json.methods.map((m) => [m.id, m]));
  expect(byId.USDT_TRC20.autoDetect === true, JSON.stringify(byId.USDT_TRC20));
  expect(byId.USDT_BEP20.autoDetect === true, JSON.stringify(byId.USDT_BEP20));
});

await test("wrong amount transfer does not auto-credit", async () => {
  const s = await watcher.checkPendingTopups({
    force: true,
    fetcher: fakeFetcher([transfer("10.0000", "tx-wrong-amount")]),
  });
  expect(s.credited === 0, JSON.stringify(s));
  expect((await balanceOf(user.user.id)) === 0, "balance changed");
  const row = await TopUp.findOne({ id: user.invoiceA.id }).lean();
  expect(row.status === "pending", row.status);
});

await test("unconfirmed exact transfer marks detected, no credit yet", async () => {
  const s = await watcher.checkPendingTopups({
    force: true,
    fetcher: fakeFetcher([transfer(user.invoiceA.exactAmount, "tx-a", false)]),
  });
  expect(s.detected === 1 && s.credited === 0, JSON.stringify(s));
  const row = await TopUp.findOne({ id: user.invoiceA.id }).lean();
  expect(row.status === "detected" && row.tx_hash === "tx-a", JSON.stringify(row));
  expect((await balanceOf(user.user.id)) === 0, "balance changed");
});

await test("confirmed exact transfer credits requested USD once", async () => {
  const s = await watcher.checkPendingTopups({
    force: true,
    fetcher: fakeFetcher([transfer(user.invoiceA.exactAmount, "tx-a", true)]),
  });
  expect(s.credited === 1, JSON.stringify(s));
  expect((await balanceOf(user.user.id)) === 10, "balance not 10");
  const row = await TopUp.findOne({ id: user.invoiceA.id }).lean();
  expect(row.status === "confirmed" && row.confirmed_at, JSON.stringify(row));
  // Replay the same chain state: no second credit.
  const s2 = await watcher.checkPendingTopups({
    force: true,
    fetcher: fakeFetcher([transfer(user.invoiceA.exactAmount, "tx-a", true)]),
  });
  expect(s2.credited === 0 && (await balanceOf(user.user.id)) === 10, JSON.stringify(s2));
});

await test("same tx hash cannot credit a second invoice", async () => {
  const s = await watcher.checkPendingTopups({
    force: true,
    fetcher: fakeFetcher([transfer(user.invoiceB.exactAmount, "tx-a", true)]),
  });
  expect(s.credited === 0, JSON.stringify(s));
  expect((await balanceOf(user.user.id)) === 10, "double credit");
  const row = await TopUp.findOne({ id: user.invoiceB.id }).lean();
  expect(row.status === "pending", row.status);
});

await test("admin approval race with auto-credit credits only once", async () => {
  const [auto, admin] = await Promise.all([
    watcher.checkPendingTopups({
      force: true,
      fetcher: fakeFetcher([transfer(user.invoiceB.exactAmount, "tx-b", true)]),
    }),
    req(`/api/wallet/topup/${user.invoiceB.id}/approve`, { method: "POST", adminKey }),
  ]);
  expect((await balanceOf(user.user.id)) === 20, `balance ${(await balanceOf(user.user.id))} auto=${JSON.stringify(auto)} admin=${admin.status}`);
  const row = await TopUp.findOne({ id: user.invoiceB.id }).lean();
  expect(row.status === "confirmed", row.status);
});

await test("expired invoice: suffix released, late payment manual-only, admin can still credit", async () => {
  const c = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 5, method: "USDT_TRC20" } });
  const inv = c.json;
  await TopUp.updateOne({ id: inv.id }, { $set: { expires_at: Date.now() - 1000 } });
  const s = await watcher.checkPendingTopups({
    force: true,
    fetcher: fakeFetcher([transfer(inv.exactAmount, "tx-late", true, Date.now())]),
  });
  expect(s.expired >= 1 && s.credited === 0, JSON.stringify(s));
  let row = await TopUp.findOne({ id: inv.id }).lean();
  expect(row.status === "expired", row.status);
  expect((await balanceOf(user.user.id)) === 20, "late payment auto-credited");
  // Suffix reuse safety: same exact amount may now be held by a new invoice,
  // but two ACTIVE invoices may never share it (partial unique index).
  const reuse = {
    id: `tp-reuse-${Date.now()}`, user_id: user.user.id, amount: 5, method: "USDT_TRC20",
    address: TRC20_ADDR, status: "pending", tx_ref: null, created_at: Date.now(),
    confirmed_at: null, exact_amount: inv.exactAmount, auto_detect: true,
    expires_at: Date.now() + 3600000, tx_hash: null, detected_at: null, confirmations: null,
  };
  await TopUp.create(reuse);
  let dupCode = null;
  try {
    await TopUp.create({ ...reuse, id: `tp-reuse2-${Date.now()}` });
  } catch (e) { dupCode = e.code; }
  expect(dupCode === 11000, `duplicate active exact amount allowed (code ${dupCode})`);
  await TopUp.deleteOne({ id: reuse.id });
  // Manual queue still holds the expired invoice; admin approval credits it.
  const queue = await req("/api/wallet/topups/pending", { adminKey });
  expect(queue.json.pending.some((t) => t.id === inv.id && t.status === "expired"), JSON.stringify(queue.json.pending.map((t) => t.status)));
  const approve = await req(`/api/wallet/topup/${inv.id}/approve`, { method: "POST", adminKey });
  expect(approve.status === 200 && (await balanceOf(user.user.id)) === 25, approve.text);
  row = await TopUp.findOne({ id: inv.id }).lean();
  expect(row.status === "confirmed", row.status);
});

await test("status endpoint + check-payments admin endpoint", async () => {
  const d = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 7, method: "USDT_BEP20" } });
  expect(d.json.autoDetect === true && /^7\.00\d\d$/.test(d.json.exactAmount), JSON.stringify(d.json));
  const st = await req(`/api/wallet/topup/${d.json.id}`, { token: user.token });
  expect(st.status === 200 && st.json.status === "pending" && st.json.exactAmount === d.json.exactAmount, st.text);
  const noKey = await req("/api/wallet/check-payments", { method: "POST" });
  expect(noKey.status === 401 || noKey.status === 403, `no-key status ${noKey.status}`);
  const cron = await req("/api/wallet/check-payments", { method: "POST", adminKey });
  expect(cron.status === 200 && cron.json.ok === true && cron.json.credited === 0, cron.text);
  user.invoiceD = d.json;
});

await test("BEP20 fetcher: confirmation threshold via mocked RPC", async () => {
  const exact = user.invoiceD.exactAmount;
  const units = watcher.exactToUnits4(exact);
  const value = "0x" + (units * 10n ** 14n).toString(16);
  const paddedTo = "0x" + BEP20_ADDR.slice(2).toLowerCase().padStart(64, "0");
  let latest = 1000;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const result = body.method === "eth_blockNumber"
      ? "0x" + latest.toString(16)
      : [{ transactionHash: "0xbep-tx", blockNumber: "0x" + (990).toString(16), data: value, topics: ["0xtopic", "0xfrom", paddedTo] }];
    return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
  };
  try {
    // 11 confirmations (1000-990+1) < default 15 -> detected only.
    let s = await watcher.checkPendingTopups({ force: true });
    expect(s.credited === 0, JSON.stringify(s));
    let row = await TopUp.findOne({ id: user.invoiceD.id }).lean();
    expect(row.status === "detected" && row.confirmations === 11, JSON.stringify(row));
    // Chain advances past the threshold -> credited.
    latest = 1010;
    s = await watcher.checkPendingTopups({ force: true });
    expect(s.credited === 1, JSON.stringify(s));
    row = await TopUp.findOne({ id: user.invoiceD.id }).lean();
    expect(row.status === "confirmed" && row.tx_hash === "bep-tx" /* normalized: 0x stripped */, JSON.stringify(row));
    expect((await balanceOf(user.user.id)) === 32, "balance not 32");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await test("TronGrid fetcher parsing via mocked HTTP (confirmed flag + 6dp value)", async () => {
  const e = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 3, method: "USDT_TRC20" } });
  const units = watcher.exactToUnits4(e.json.exactAmount);
  const item = {
    transaction_id: "tron-tx-1",
    block_timestamp: Date.now(),
    from: "TSomeSenderAddress1111111111111111",
    to: TRC20_ADDR,
    value: (units * 100n).toString(),
    token_info: { address: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", decimals: 6, symbol: "USDT" },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () => ({ data: String(url).includes("only_confirmed=true") ? [item] : [item] }),
  });
  try {
    const s = await watcher.checkPendingTopups({ force: true });
    expect(s.credited === 1, JSON.stringify(s));
    expect((await balanceOf(user.user.id)) === 35, "balance not 35");
  } finally {
    globalThis.fetch = realFetch;
  }
});


const payments = await import("../src/services/payments.ts");

await test("address format matrix per network (0x for LTC/SOL rejected)", async () => {
  const v = (m, a) => payments.validateAddress(m, a).valid;
  const evm = "0x33cc5a5853ba841e7de72bc5f2680fd4cc78a66b";
  expect(v("USDT_BEP20", evm) && v("USDC_BEP20", evm) && v("ETH", evm), "EVM ok");
  expect(!v("LTC", evm) && !v("SOL", evm) && !v("BTC", evm) && !v("USDT_TRC20", evm), "0x rejected elsewhere");
  expect(v("USDT_TRC20", TRC20_ADDR) && !v("USDT_TRC20", "TTestFakeAddressForSmokeOnly123"), "TRC20 shape");
  expect(v("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"), "BTC bech32");
  expect(v("BTC", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"), "BTC legacy 1");
  expect(v("BTC", "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy"), "BTC legacy 3");
  expect(!v("BTC", "bc1qtestfakeaddressforautotopup"), "BTC bad bech32 charset");
  expect(v("LTC", "ltc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"), "LTC bech32");
  expect(v("LTC", "LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhZqY"), "LTC L");
  expect(v("LTC", "MZ3X7n8m2kqJ5vR4tY6wP9sD1fG3hK5jL7"), "LTC M shape");
  expect(v("SOL", "4Nd1mPzK8vQ2xR7tY3wS6dF9gH2jK5LM8nB3vC6xZ1a"), "SOL base58");
  expect(!v("SOL", "0OIl111111111111111111111111111111"), "SOL non-base58");
  expect(!v("USDT_BEP20", "0x1234"), "short EVM rejected");
  const reason = payments.validateAddress("LTC", evm).reason;
  expect(/EVM/.test(reason) && /lost/.test(reason), reason);
  expect(payments.maskAddress(evm) === "0x33cc…a66b", payments.maskAddress(evm));
});

await test("non-USDT methods not offered even when env addresses exist", async () => {
  const r = await req("/api/wallet/methods", { token: user.token });
  for (const id of ["USDC_BEP20", "BTC", "ETH", "LTC", "SOL", "CARD"]) {
    expect(!r.json.methods.some((m) => m.id === id), `${id} listed`);
    const t = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 10, method: id } });
    expect(t.status === 400 && /only usdt/i.test(t.json.error), `${id} topup: ${t.text}`);
  }
  const byId = Object.fromEntries(r.json.methods.map((m) => [m.id, m]));
  expect(byId.USDT_BEP20.available && byId.USDT_BEP20.address === BEP20_ADDR, "USDT BEP20 offered");
});

await test("admin wallet status: USDT only, masked, no full address", async () => {
  const r = await req("/api/providers/admin", { adminKey });
  expect(r.status === 200, r.text);
  expect(r.json.walletMethods.map((m) => m.id).join(",") === "USDT_BEP20,USDT_TRC20", r.text);
  const byId = Object.fromEntries(r.json.walletMethods.map((m) => [m.id, m]));
  expect(byId.USDT_BEP20.formatValid && byId.USDT_BEP20.autoDetect, "USDT BEP20 auto");
  expect(byId.USDT_BEP20.addressMasked === "0x1111…1111", JSON.stringify(byId.USDT_BEP20));
  expect(byId.USDT_TRC20.formatValid && byId.USDT_TRC20.autoDetect, "USDT TRC20 auto");
  expect(!r.text.includes(BEP20_ADDR) && !r.text.includes(TRC20_ADDR), "full address leaked in admin payload");
  expect(payments.walletAddressWarnings().length === 0, "no warnings for valid USDT / ignored non-USDT env");
});

await test("BEP20 default fetcher uses per-token contract, 18 decimals both", async () => {
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    let result;
    if (body.method === "eth_blockNumber") result = "0x3e8";
    else {
      seen.push(body.params[0].address);
      const units = watcher.exactToUnits4("10.0037");
      result = [{
        transactionHash: "0xusdc-tx", blockNumber: "0x3d0",
        data: "0x" + (units * 10n ** 14n).toString(16),
        topics: ["0xtopic", "0xfrom", "0x" + BEP20_ADDR.slice(2).padStart(64, "0")],
      }];
    }
    return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
  };
  try {
    const usdt = await watcher.defaultTransferFetcher("USDT_BEP20", BEP20_ADDR, Date.now() - 3600e3);
    const usdc = await watcher.defaultTransferFetcher("USDC_BEP20", BEP20_ADDR, Date.now() - 3600e3);
    expect(seen[0] === "0x55d398326f99059fF775485246999027B3197955", `USDT contract ${seen[0]}`);
    expect(seen[1] === "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", `USDC contract ${seen[1]}`);
    expect(usdt[0].units4 === watcher.exactToUnits4("10.0037"), "USDT 18dp scaling");
    expect(usdc[0].units4 === watcher.exactToUnits4("10.0037"), "USDC 18dp scaling");
  } finally { globalThis.fetch = realFetch; }
});

await test("USDT BEP20 payment auto-credits the invoice", async () => {
  const u = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount: 4, method: "USDT_BEP20" } });
  expect(u.json.autoDetect, u.text);
  const tr = { txHash: "0xusdt-only", to: BEP20_ADDR, units4: watcher.exactToUnits4(u.json.exactAmount), timestampMs: Date.now(), confirmations: 20, confirmed: true };
  const s = await watcher.checkPendingTopups({ force: true, fetcher: async (method) => (method === "USDT_BEP20" ? [tr] : []) });
  expect(s.credited === 1, JSON.stringify(s));
  expect((await TopUp.findOne({ id: u.json.id }).lean()).status === "confirmed", "USDT invoice credited");
  expect((await balanceOf(user.user.id)) === 39, "balance not 39");
});

console.log(`\nTop-up auto-detect tests: ${passed} passed, ${failed} failed`);
server.close();
await disconnectDb();
await mongod.stop();
process.exit(failed ? 1 : 0);
