// Test the Vercel serverless entry point (repo-root api/index.ts) locally.
// Imports the handler with NO MongoDB pre-connected, serves real HTTP
// requests through it, and checks the Express app answers end to end.
// Run: npm run test:serverless   (starts an in-memory MongoDB for the run)
//   — or: node scripts/with-memory-mongo.mjs -- node --import tsx scripts/test-serverless-handler.mjs
import http from "node:http";
import { createRequire } from "node:module";

// Load the handler with require(): tsx compiles api/index.ts (an
// `export default` TS module) to CJS, so `require(...).default` is the
// function. (A plain ESM `import ... from "../../api/index.ts"` double-wraps
// the default export under tsx and gives an object instead — that is a
// local-test interop quirk only; on Vercel the bundler reads the default
// export directly.)
// Fake secrets + simulated provider BEFORE importing the handler (config is
// read at import time). Never real keys; catalog must not call live providers.
process.env.CRON_SECRET = "test-cron-secret";
process.env.ADMIN_API_KEY = "test-admin-key";
process.env.SMS_PROVIDER = "simulated";
const require = createRequire(import.meta.url);
const handlerModule = require("../../api/index.ts");
const handler = handlerModule.default ?? handlerModule;
if (typeof handler !== "function") throw new Error("serverless handler did not export a function");

const server = http.createServer((req, res) => {
  void handler(req, res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
console.log(`Serverless handler test against ${base} (MONGODB_URI from env)`);

let passed = 0;
let failed = 0;
const failures = [];
async function check(name, fn) {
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
async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`expected JSON, got HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
}

const email = `sls-${Date.now()}@example.com`;
let token = "";

await check("GET /api/health via handler (lazy MongoDB connect on first request)", async () => {
  const res = await fetch(`${base}/api/health`);
  const json = await readJson(res);
  expect(res.status === 200, `expected 200, got ${res.status}`);
  expect(json.status === "ok", `expected {status:"ok"}, got ${JSON.stringify(json)}`);
});

await check("POST /api/auth/register via handler (new account starts at $0.00)", async () => {
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Serverless Test", email, password: "test-pass-123" }),
  });
  const json = await readJson(res);
  expect(res.status === 201, `expected 201, got ${res.status} ${JSON.stringify(json)}`);
  expect(json.token, "no token returned");
  expect(json.user?.balance === 0, `expected balance 0, got ${json.user?.balance}`);
  token = json.token;
});

await check("GET /api/auth/me via handler (JWT works through the function)", async () => {
  const res = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  const json = await readJson(res);
  expect(res.status === 200, `expected 200, got ${res.status} ${JSON.stringify(json)}`);
  expect(json.user?.email === email, `expected ${email}, got ${json.user?.email}`);
});

await check("same-origin CORS: Origin matching Host is reflected", async () => {
  const res = await fetch(`${base}/api/health`, { headers: { Origin: base } });
  expect(res.status === 200, `expected 200, got ${res.status}`);
  expect(
    res.headers.get("access-control-allow-origin") === base,
    `expected Allow-Origin ${base}, got ${res.headers.get("access-control-allow-origin")}`,
  );
});

await check("unknown route via handler -> 404 { error }", async () => {
  const res = await fetch(`${base}/api/nope`);
  const json = await readJson(res);
  expect(res.status === 404, `expected 404, got ${res.status}`);
  expect(typeof json.error === "string", `expected {error}, got ${JSON.stringify(json)}`);
});

await check("GET /api/catalog/ via handler (simulated catalog, no live provider call)", async () => {
  const res = await fetch(`${base}/api/catalog/`);
  const json = await readJson(res);
  expect(res.status === 200, `expected 200, got ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  expect(Array.isArray(json.servers) && json.servers.length >= 5, "expected servers array in catalog");
});

await check("GET /api/wallet/check-payments with Bearer CRON_SECRET (Vercel Cron shape)", async () => {
  const res = await fetch(`${base}/api/wallet/check-payments`, {
    headers: { Authorization: "Bearer test-cron-secret" },
  });
  const json = await readJson(res);
  expect(res.status === 200, `expected 200, got ${res.status} ${JSON.stringify(json)}`);
  expect(json.ok === true, `expected {ok:true}, got ${JSON.stringify(json)}`);
});

await check("GET /api/wallet/check-payments with wrong cron secret -> 401", async () => {
  const res = await fetch(`${base}/api/wallet/check-payments`, {
    headers: { Authorization: "Bearer wrong-secret" },
  });
  expect(res.status === 401, `expected 401, got ${res.status}`);
});

await check("POST /api/wallet/check-payments with X-Admin-Key still works", async () => {
  const res = await fetch(`${base}/api/wallet/check-payments`, {
    method: "POST",
    headers: { "X-Admin-Key": "test-admin-key" },
  });
  const json = await readJson(res);
  expect(res.status === 200, `expected 200, got ${res.status} ${JSON.stringify(json)}`);
  expect(json.ok === true, `expected {ok:true}, got ${JSON.stringify(json)}`);
});

await check("POST /api/wallet/check-payments with no auth -> 401", async () => {
  const res = await fetch(`${base}/api/wallet/check-payments`, { method: "POST" });
  expect(res.status === 401, `expected 401, got ${res.status}`);
});

await check("GET /a/<bad-token> via handler -> JSON 404 (per-number API link route)", async () => {
  const res = await fetch(`${base}/a/not-a-real-token`);
  const json = await readJson(res);
  expect(res.status === 404, `expected 404, got ${res.status} ${JSON.stringify(json)}`);
  expect(typeof json.error === "string", `expected {error}, got ${JSON.stringify(json)}`);
});

server.close();
console.log(`\n${passed} passed, ${failed} failed.`);
if (failed > 0) console.log(`Failures: ${failures.join(", ")}`);
// Exit explicitly: the handler's Mongoose connection keeps the event loop
// alive, so this process would otherwise never end on its own (and the
// with-memory-mongo wrapper would wait forever).
process.exit(failed > 0 ? 1 : 0);
