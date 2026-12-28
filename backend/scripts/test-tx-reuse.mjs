// Tx-hash reuse protection tests — in-memory MongoDB, mocked blockchain
// responses (BSC RPC + TronGrid shapes), fake wallet addresses. NO live
// chain calls (chain URLs point at a dead local port and fetch is mocked
// for them), NO real payments, NO real secrets.
// Run: npm run test:tx-reuse (also part of test:provider).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";

const TRC20_ADDR = "TTxReuseTestAddress111111111111111"; // 34 chars, base58 shape
const BEP20_ADDR = "0x2222222222222222222222222222222222222222";
const OTHER_EVM = "0x3333333333333333333333333333333333333333";
const USDT_BEP20 = "0x55d398326f99059fF775485246999027B3197955";
const OTHER_TOKEN = "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d"; // USDC contract
const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
console.assert(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(TRC20_ADDR), "test TRC20 address shape");

const dbPath = fs.mkdtempSync(path.join(os.homedir(), ".cache", "mongodb-mem-txreuse-"));
const mongod = await MongoMemoryServer.create({ instance: { dbPath } });
Object.assign(process.env, {
  MONGODB_URI: mongod.getUri(),
  JWT_SECRET: "tx-reuse-test-secret",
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
  ADMIN_API_KEY: "tx-reuse-test-admin",
  TOPUP_AUTO_DETECT: "1",
  TOPUP_EXPIRY_MINUTES: "120",
  TRONGRID_BASE_URL: "http://127.0.0.1:9/tron",
  BSC_RPC_URL: "http://127.0.0.1:9/bsc",
  FRONTEND_URL: "http://localhost:3000",
  BACKEND_PUBLIC_URL: "http://localhost:4000",
});

const { default: app } = await import("../src/index.ts");
const { connectDb, disconnectDb, TopUp, User } = await import("../src/db.ts");
const watcher = await import("../src/services/topupWatcher.ts");
const txHashSvc = await import("../src/services/txHash.ts");

await connectDb();
const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const adminKey = process.env.ADMIN_API_KEY;

// --- Mocked chain -----------------------------------------------------------
// bepTxs / tronTxs: normalized hash -> spec. Anything else = not found.
const bepTxs = new Map();
const tronTxs = new Map();
const unavailableHashes = new Set();
let latestBepBlock = 2000;
let latestTronBlock = 5000;
const realFetch = globalThis.fetch;
const units4 = (exact) => watcher.exactToUnits4(exact);
const padTopic = (addr) => "0x" + addr.slice(2).toLowerCase().padStart(64, "0");

globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.includes("127.0.0.1:9")) return realFetch(url, init);
  const json = (body) => ({ ok: true, status: 200, json: async () => body });
  if (u.includes("/bsc")) {
    const body = JSON.parse(init.body);
    const reply = (result) => json({ jsonrpc: "2.0", id: 1, result });
    if (body.method === "eth_blockNumber") return reply("0x" + latestBepBlock.toString(16));
    if (body.method === "eth_getLogs") return reply([]);
    if (body.method === "eth_getBlockByNumber") {
      const block = parseInt(body.params[0], 16);
      const spec = [...bepTxs.values()].find((t) => t.block === block);
      return reply({ timestamp: "0x" + Math.floor((spec?.timestampMs ?? Date.now()) / 1000).toString(16) });
    }
    if (body.method === "eth_getTransactionReceipt") {
      const hash = txHashSvc.normalizeTxHash(body.params[0]);
      if (unavailableHashes.has(hash)) throw new Error("mock RPC down");
      const spec = bepTxs.get(hash);
      if (!spec) return reply(null);
      return reply({
        status: spec.failed ? "0x0" : "0x1",
        blockNumber: "0x" + spec.block.toString(16),
        logs: spec.noTransfer ? [] : [{
          address: spec.contract || USDT_BEP20,
          topics: [TRANSFER_TOPIC, padTopic(OTHER_EVM), padTopic(spec.to || BEP20_ADDR)],
          data: "0x" + (units4(spec.amount) * 10n ** 14n).toString(16),
        }],
      });
    }
    return reply(null);
  }
  // TronGrid mock
  if (u.includes("/v1/accounts/")) return json({ data: [] });
  const eventsMatch = u.match(/\/v1\/transactions\/([0-9a-f]+)\/events/);
  if (eventsMatch) {
    const hash = eventsMatch[1];
    if (unavailableHashes.has(hash)) throw new Error("mock TronGrid down");
    const spec = tronTxs.get(hash);
    if (!spec || spec.noTransfer) return json({ data: [], success: true });
    return json({
      success: true,
      data: [{
        block_number: spec.block,
        block_timestamp: spec.timestampMs ?? Date.now(),
        contract_address: spec.contract || USDT_TRC20,
        event_name: "Transfer",
        result: { from: "TSomeSenderAddress1111111111111111", to: spec.to || TRC20_ADDR, value: (units4(spec.amount) * 100n).toString() },
      }],
    });
  }
  if (u.includes("/wallet/gettransactionbyid")) {
    const hash = txHashSvc.normalizeTxHash(JSON.parse(init.body).value);
    const spec = tronTxs.get(hash);
    if (!spec) return json({});
    return json({ txID: hash, ret: [{ contractRet: spec.failed ? "REVERT" : "SUCCESS" }] });
  }
  if (u.includes("/wallet/getnowblock")) return json({ block_header: { raw_data: { number: latestTronBlock } } });
  return json({});
};

// --- Test harness -----------------------------------------------------------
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
async function req(p, { method = "GET", token, admin, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (admin) headers["X-Admin-Key"] = adminKey;
  const res = await realFetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function register() {
  seq++;
  const email = `txreuse-${Date.now()}-${seq}@example.com`;
  const r = await req("/api/auth/register", { method: "POST", body: { name: "Tx User", email, password: "tx-pass-12345" } });
  expect(r.status === 201, `register ${r.status} ${r.text}`);
  return { email, token: r.json.token, id: r.json.user.id };
}
const balanceOf = async (userId) => (await User.findOne({ id: userId }).lean()).balance;
async function invoice(user, amount = 10, method = "USDT_BEP20") {
  const r = await req("/api/wallet/topup", { method: "POST", token: user.token, body: { amount, method } });
  expect(r.status === 201, `invoice ${r.status} ${r.text}`);
  return r.json;
}
const submit = (user, inv, txRef) =>
  req(`/api/wallet/topup/${inv.id}/confirm`, { method: "POST", token: user.token, body: { txRef } });
let hashSeq = 0;
const newHash = () => (++hashSeq).toString(16).padStart(64, "0").replace(/^0+/, (m) => "a".repeat(m.length));
const variant = (hash) => `  0X${hash.toUpperCase()}  `; // case + 0x + whitespace variant
let bepBlockSeq = 1500;
const bepPay = (hash, amount, extra = {}) =>
  bepTxs.set(hash, { amount, block: ++bepBlockSeq, timestampMs: Date.now(), ...extra });
const tronPay = (hash, amount, extra = {}) =>
  tronTxs.set(hash, { amount, block: 4900, timestampMs: Date.now(), ...extra });

await test("normalization: trim, lower-case, strip 0x; hash shape", async () => {
  expect(txHashSvc.normalizeTxHash("  0XABcdEF  ") === "abcdef", "normalize");
  expect(txHashSvc.normalizeTxHash("abcdef") === "abcdef", "normalize plain");
  expect(txHashSvc.isTxHashShape("0x" + "a".repeat(64)), "shape 0x");
  expect(txHashSvc.isTxHashShape("A".repeat(64)), "shape upper");
  expect(!txHashSvc.isTxHashShape("fake-tx-ref"), "shape ref");
});

const alice = await register();
const bob = await register();
let aliceHash;
await test("manual verified exact BEP20 match credits once", async () => {
  const inv = await invoice(alice, 10);
  aliceHash = newHash();
  bepPay(aliceHash, inv.exactAmount);
  const r = await submit(alice, inv, variant(aliceHash));
  expect(r.status === 200 && r.json.status === "confirmed", r.text);
  expect(r.json.verificationStatus === "verified-match", r.text);
  expect(/verified on-chain and credited/i.test(r.json.message), r.json.message);
  expect((await balanceOf(alice.id)) === 10, "balance");
  const row = await TopUp.findOne({ id: inv.id }).lean();
  expect(row.tx_hash === aliceHash, `stored normalized: ${row.tx_hash}`);
});

await test("same tx on second account rejected (case/0x variant), no owner leak", async () => {
  const inv = await invoice(bob, 10);
  const r = await submit(bob, inv, variant(aliceHash));
  expect(r.status === 409, `${r.status} ${r.text}`);
  expect(/already been used/i.test(r.json.error), r.json.error);
  expect(r.json.code === "tx_already_used", r.text);
  expect(!r.text.includes(alice.email) && !r.text.includes(alice.id), "owner leaked");
  expect((await balanceOf(bob.id)) === 0, "bob credited");
  const queue = await req("/api/wallet/topups/pending", { admin: true });
  const row = queue.json.pending.find((t) => t.id === inv.id);
  expect(row && row.verificationStatus === "already-used", JSON.stringify(row));
});

await test("same tx same account, second invoice rejected", async () => {
  const inv = await invoice(alice, 10);
  const r = await submit(alice, inv, aliceHash);
  expect(r.status === 409 && /already been used/i.test(r.json.error), r.text);
  expect((await balanceOf(alice.id)) === 10, "double credit");
});

await test("wrong recipient / wrong token / not found / failed rejected, invoice stays pending, correct proof then works", async () => {
  const carol = await register();
  const inv = await invoice(carol, 10);
  const wrongTo = newHash(); bepPay(wrongTo, inv.exactAmount, { to: OTHER_EVM });
  let r = await submit(carol, inv, wrongTo);
  expect(r.status === 400 && /not sent to our deposit address/i.test(r.json.error), r.text);
  const wrongToken = newHash(); bepPay(wrongToken, inv.exactAmount, { contract: OTHER_TOKEN });
  r = await submit(carol, inv, wrongToken);
  expect(r.status === 400 && /not a USDT payment/i.test(r.json.error), r.text);
  r = await submit(carol, inv, newHash()); // unknown hash
  expect(r.status === 400 && /could not find this transaction/i.test(r.json.error), r.text);
  const failedHash = newHash(); bepPay(failedHash, inv.exactAmount, { failed: true });
  r = await submit(carol, inv, failedHash);
  expect(r.status === 400 && /failed on the blockchain/i.test(r.json.error), r.text);
  expect((await TopUp.findOne({ id: inv.id }).lean()).status === "pending", "not pending");
  expect((await balanceOf(carol.id)) === 0, "credited on bad proof");
  const good = newHash(); bepPay(good, inv.exactAmount);
  r = await submit(carol, inv, good);
  expect(r.status === 200 && r.json.status === "confirmed" && (await balanceOf(carol.id)) === 10, r.text);
});

await test("wrong amount flagged verified-mismatch, not credited; admin queue shows on-chain details; admin approve credits once", async () => {
  const dave = await register();
  const inv = await invoice(dave, 10);
  const hash = newHash();
  bepPay(hash, "10.0000"); // paid round amount, not the unique exact amount
  const r = await submit(dave, inv, hash);
  expect(r.status === 200 && r.json.status === "pending", r.text);
  expect(r.json.verificationStatus === "verified-mismatch", r.text);
  expect(/does not exactly match/i.test(r.json.message) && /manual verification/i.test(r.json.message), r.json.message);
  expect((await balanceOf(dave.id)) === 0, "mismatch auto-credited");
  const queue = await req("/api/wallet/topups/pending", { admin: true });
  const row = queue.json.pending.find((t) => t.id === inv.id);
  expect(row.verificationStatus === "verified-mismatch", JSON.stringify(row));
  expect(row.verifiedAmount === "10.0000", JSON.stringify(row));
  expect(row.verifiedRecipientMasked === "0x2222…2222", JSON.stringify(row));
  expect(row.verifiedConfirmations >= 15 && row.verifiedTxAt > 0, JSON.stringify(row));
  expect(!JSON.stringify(row).includes(BEP20_ADDR), "full wallet address in admin queue");
  // Same mismatch tx cannot be submitted on another account meanwhile.
  const eve = await register();
  const inv2 = await invoice(eve, 10);
  const reuse = await submit(eve, inv2, variant(hash));
  expect(reuse.status === 409 && (await balanceOf(eve.id)) === 0, reuse.text);
  // Admin approves the flagged invoice: credits invoice amount once.
  const approve = await req(`/api/wallet/topup/${inv.id}/approve`, { method: "POST", admin: true });
  expect(approve.status === 200 && (await balanceOf(dave.id)) === 10, approve.text);
  const again = await req(`/api/wallet/topup/${inv.id}/approve`, { method: "POST", admin: true });
  expect(again.status === 400 && (await balanceOf(dave.id)) === 10, again.text);
});

await test("old payment (before invoice window) exact amount flagged, not auto-credited", async () => {
  const frank = await register();
  const inv = await invoice(frank, 10);
  const hash = newHash();
  bepPay(hash, inv.exactAmount, { timestampMs: Date.now() - 24 * 3600e3 });
  const r = await submit(frank, inv, hash);
  expect(r.status === 200 && r.json.verificationStatus === "verified-mismatch", r.text);
  expect((await balanceOf(frank.id)) === 0, "old tx auto-credited");
});

await test("TRC20 verified exact credits; variant reuse on BEP20 invoice rejected (cross-method)", async () => {
  const gina = await register();
  const inv = await invoice(gina, 10, "USDT_TRC20");
  const hash = newHash();
  tronPay(hash, inv.exactAmount);
  const r = await submit(gina, inv, hash.toUpperCase());
  expect(r.status === 200 && r.json.status === "confirmed" && (await balanceOf(gina.id)) === 10, r.text);
  const hank = await register();
  const inv2 = await invoice(hank, 10, "USDT_BEP20");
  const reuse = await submit(hank, inv2, variant(hash));
  expect(reuse.status === 409 && (await balanceOf(hank.id)) === 0, reuse.text);
});

await test("TRC20 wrong recipient rejected honestly", async () => {
  const ivan = await register();
  const inv = await invoice(ivan, 10, "USDT_TRC20");
  const hash = newHash();
  tronPay(hash, inv.exactAmount, { to: "TOtherRecipientAddress111111111111" });
  const r = await submit(ivan, inv, hash);
  expect(r.status === 400 && /not sent to our deposit address/i.test(r.json.error), r.text);
  expect((await balanceOf(ivan.id)) === 0, "credited");
});

await test("unconfirmed exact match: detected, no credit; resubmit same invoice after confirmations credits", async () => {
  const judy = await register();
  const inv = await invoice(judy, 10);
  const hash = newHash();
  bepPay(hash, inv.exactAmount, { block: latestBepBlock - 5 }); // 6 confirmations < 15
  let r = await submit(judy, inv, hash);
  expect(r.status === 200 && r.json.status === "detected", r.text);
  expect(r.json.verificationStatus === "verified-match", r.text);
  expect(/confirmations/i.test(r.json.message), r.json.message);
  expect((await balanceOf(judy.id)) === 0, "credited unconfirmed");
  latestBepBlock += 30;
  r = await submit(judy, inv, variant(hash)); // same invoice resubmit is idempotent
  expect(r.status === 200 && r.json.status === "confirmed" && (await balanceOf(judy.id)) === 10, r.text);
});

await test("admin cannot approve a top-up carrying an already-used tx (legacy tx_ref / approve body)", async () => {
  const karl = await register();
  const inv = await invoice(karl, 10);
  // Simulate a legacy/manual row that recorded the used hash without submit checks.
  await TopUp.updateOne({ id: inv.id }, { $set: { tx_ref: variant(aliceHash) } });
  const queue = await req("/api/wallet/topups/pending", { admin: true });
  const row = queue.json.pending.find((t) => t.id === inv.id);
  expect(row.verificationStatus === "already-used", JSON.stringify(row));
  const approve = await req(`/api/wallet/topup/${inv.id}/approve`, { method: "POST", admin: true });
  expect(approve.status === 409 && /already been used/i.test(approve.json.error), approve.text);
  expect((await balanceOf(karl.id)) === 0, "admin approved reused tx");
  // Clean invoice + operator supplies the used hash in the approve body.
  const inv2 = await invoice(karl, 10);
  const approve2 = await req(`/api/wallet/topup/${inv2.id}/approve`, { method: "POST", admin: true, body: { txHash: aliceHash } });
  expect(approve2.status === 409 && (await balanceOf(karl.id)) === 0, approve2.text);
});

await test("non-hash reference claimed once; second account refused; admin approve credits first only", async () => {
  const lena = await register();
  const inv = await invoice(lena, 10);
  let r = await submit(lena, inv, "REF-ABC-123");
  expect(r.status === 200 && r.json.verificationStatus === "unverified", r.text);
  const mike = await register();
  const inv2 = await invoice(mike, 10);
  r = await submit(mike, inv2, " ref-abc-123 ");
  expect(r.status === 409 && /already been used/i.test(r.json.error), r.text);
  const approve = await req(`/api/wallet/topup/${inv.id}/approve`, { method: "POST", admin: true });
  expect(approve.status === 200 && (await balanceOf(lena.id)) === 10, approve.text);
  expect((await balanceOf(mike.id)) === 0, "mike credited");
});

await test("watcher auto-credit then manual submit of same tx rejected", async () => {
  const nina = await register();
  const inv = await invoice(nina, 10, "USDT_TRC20");
  const hash = newHash();
  const s = await watcher.checkPendingTopups({
    force: true,
    fetcher: async (method) => (method === "USDT_TRC20"
      ? [{ txHash: hash.toUpperCase(), to: TRC20_ADDR, units4: units4(inv.exactAmount), timestampMs: Date.now(), confirmations: 30, confirmed: true }]
      : []),
  });
  expect(s.credited === 1 && (await balanceOf(nina.id)) === 10, JSON.stringify(s));
  const omar = await register();
  const inv2 = await invoice(omar, 10, "USDT_TRC20");
  const r = await submit(omar, inv2, variant(hash));
  expect(r.status === 409 && (await balanceOf(omar.id)) === 0, r.text);
});

await test("legacy credited tx_ref (pre-claims) blocks reuse", async () => {
  const paul = await register();
  const legacyHash = newHash();
  await TopUp.create({
    id: `tp-legacy-${Date.now()}`, user_id: paul.id, amount: 10, method: "USDT_BEP20",
    address: BEP20_ADDR, status: "confirmed", tx_ref: variant(legacyHash),
    created_at: Date.now() - 86400e3, confirmed_at: Date.now() - 86400e3,
    exact_amount: null, auto_detect: false, expires_at: null, tx_hash: null,
    detected_at: null, confirmations: null,
  });
  const quinn = await register();
  const inv = await invoice(quinn, 10);
  bepPay(legacyHash, inv.exactAmount);
  const r = await submit(quinn, inv, legacyHash);
  expect(r.status === 409 && (await balanceOf(quinn.id)) === 0, r.text);
});

await test("chain unavailable: 503, nothing claimed, retry succeeds", async () => {
  const ruth = await register();
  const inv = await invoice(ruth, 10);
  const hash = newHash();
  bepPay(hash, inv.exactAmount);
  unavailableHashes.add(hash);
  let r = await submit(ruth, inv, hash);
  expect(r.status === 503 && /could not verify/i.test(r.json.error), r.text);
  expect((await TopUp.findOne({ id: inv.id }).lean()).status === "pending", "not pending");
  unavailableHashes.delete(hash);
  r = await submit(ruth, inv, hash);
  expect(r.status === 200 && r.json.status === "confirmed" && (await balanceOf(ruth.id)) === 10, r.text);
});

await test("concurrent submit race: exactly one account wins, one credit total", async () => {
  const sara = await register();
  const tom = await register();
  const invA = await invoice(sara, 10, "USDT_BEP20");
  const invB = await invoice(tom, 10, "USDT_TRC20");
  // Same payment amount matches both invoices (different methods), same hash.
  await TopUp.updateOne({ id: invB.id }, { $set: { exact_amount: invA.exactAmount } });
  const hash = newHash();
  bepPay(hash, invA.exactAmount);
  tronPay(hash, invA.exactAmount);
  const [ra, rb] = await Promise.all([submit(sara, invA, hash), submit(tom, invB, variant(hash))]);
  const statuses = [ra.status, rb.status].sort();
  expect(statuses.join(",") === "200,409", `race statuses ${ra.status}/${rb.status} ${ra.text} ${rb.text}`);
  const total = (await balanceOf(sara.id)) + (await balanceOf(tom.id));
  expect(total === 10, `total credited ${total}`);
  const holders = await TopUp.countDocuments({ tx_hash: hash });
  expect(holders === 1, `tx_hash holders ${holders}`);
});

console.log(`\nTx-reuse protection tests: ${passed} passed, ${failed} failed`);
globalThis.fetch = realFetch;
server.close();
await disconnectDb();
await mongod.stop();
process.exit(failed ? 1 : 0);
