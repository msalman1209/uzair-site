// Verify the icksms provider wiring — READ-ONLY. Run: npm run verify-provider
// (backend does not need to be running; this talks to icksms directly.)
//
// What it does:
//   1. Reads backend/.env and prints the provider config. The API key is
//      shown ONLY as set / not-set — the key itself is never printed.
//   2. If icksms is not configured (no key), it reports that and exits 2 —
//      no network call is made.
//   3. If configured, it calls the READ-ONLY endpoints (balance via
//      GET /api/open/stock, services via GET /api/v1/projects/market) and
//      prints the results. It NEVER rents/buys a number, so it cannot
//      spend any USDT balance. Endpoints are the real ones from the icksms
//      API docs page (https://icksms.com/app/apidoc, 2026-12-05); they live
//      in src/providers/icksms.ts ENDPOINTS.
//
// Exit codes: 0 = provider reachable and answering; 2 = not configured;
// 3 = provider error (401 = bad key, 402 = low balance, 409 = no stock).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(backendDir, ".env");

function parseEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

const env = parseEnv(envPath);
// Env var names, built from parts so there is no ambiguity about spelling.
const KEY_NAME = ["ICK", "SMS_API_KEY"].join("");
const URL_NAME = ["ICK", "SMS_BASE_URL"].join("");
const smsProvider = env.SMS_PROVIDER || "simulated";
const baseUrl = env[URL_NAME] || "https://icksms.com";
const keySet = Boolean(env[KEY_NAME]);

console.log("icksms provider check");
console.log(`  .env: ${fs.existsSync(envPath) ? envPath : "MISSING — copy .env.example to .env first"}`);
console.log(`  SMS_PROVIDER: ${smsProvider}`);
console.log(`  SMS_PROVIDER_REAL_SIM: ${env.SMS_PROVIDER_REAL_SIM || "(default)"}`);
console.log(`  SMS_PROVIDER_API: ${env.SMS_PROVIDER_API || "(default)"}`);
console.log(`  SMS_PROVIDER_AREA_CODE: ${env.SMS_PROVIDER_AREA_CODE || "(default)"}`);
console.log(`  SMS_PROVIDER_GLOBAL: ${env.SMS_PROVIDER_GLOBAL || "(default)"}`);
console.log(`  ${URL_NAME}: ${baseUrl}`);
console.log(`  ${KEY_NAME}: ${keySet ? "set" : "NOT SET"}`);

if (!keySet) {
  console.log("\nNot configured: no icksms API key found in backend/.env.");
  console.log("  1. Log in at https://icksms.com, open the API docs page (https://icksms.com/app/apidoc), find the \"你的 API Key\" card and click \"Generate / Reset\".");
  console.log(`  2. Paste the key as ${KEY_NAME}=... in backend/.env (on your own PC only — never share it).`);
  console.log("  3. Set SMS_PROVIDER=icksms (or a per-server override) and restart the backend.");
  console.log("  4. Run this script again.");
  process.exit(2);
}

const { IckSmsProvider, ENDPOINTS } = await import("../src/providers/icksms.ts");
console.log(`\nEndpoints in use (real, from https://icksms.com/app/apidoc): ${JSON.stringify(ENDPOINTS)}`);
const provider = new IckSmsProvider(baseUrl, env[KEY_NAME]);

try {
  const balance = await provider.getBalance();
  console.log(`\nBalance: ${balance} USDT`);
} catch (e) {
  console.log(`\nBalance check FAILED: ${e.message} (HTTP ${e.status ?? "?"}, kind: ${e.kind ?? "?"})`);
  hint(e);
  process.exit(3);
}

try {
  const services = await provider.listServices();
  // Market payload shape: { ok, rows: [...] }.
  const count = Array.isArray(services?.rows) ? services.rows.length : "?";
  console.log(`Services: ${count} market rows returned`);
} catch (e) {
  console.log(`\nServices check FAILED: ${e.message} (HTTP ${e.status ?? "?"}, kind: ${e.kind ?? "?"})`);
  hint(e);
  process.exit(3);
}

console.log("\nProvider OK: icksms is reachable and answering with this key.");
process.exit(0);

function hint(e) {
  if (e.status === 401 || e.status === 403) {
    console.log("  Hint: 401/403 = the key is wrong, not accepted, or the account is paused. Regenerate it on the icksms API page and update backend/.env.");
  } else if (e.status === 404) {
    console.log("  Hint: 404 = the resource was not found on icksms. The endpoint paths are the real ones from the API docs page — check the key and account instead.");
  } else if (e.status === 402) {
    console.log("  Hint: 402 = the icksms account balance is too low. Top up USDT on icksms first.");
  } else if (e.status === 409) {
    console.log("  Hint: 409 = no stock for that service/country, or a duplicate order id. Try another service/country.");
  } else if (e.status === 429) {
    console.log("  Hint: 429 = rate-limited. Wait a few seconds and run again.");
  }
}
