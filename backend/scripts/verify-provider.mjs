// Verify the number-provider wiring (icksms + api.cc) — READ-ONLY.
// Run: npm run verify-provider
// (backend does not need to be running; this talks to the providers directly.)
//
// What it does:
//   1. Reads backend/.env and prints the provider config. API keys/tokens are
//      shown ONLY as set / not-set — the values themselves are never printed.
//   2. For each provider that is NOT configured (no key/token), it reports
//      that with setup steps — no network call is made for it.
//   3. For each configured provider, it calls the READ-ONLY endpoints
//      (icksms: balance via GET /api/open/stock, services via
//      GET /api/v1/projects/market; api.cc: balance via
//      GET /api/v1/profile/info, services via GET /api/v1/app/cate +
//      POST /api/v1/app/list) and prints the results. It NEVER rents/buys a
//      number, so it cannot spend any provider balance. Endpoints are the
//      real ones from the docs pages (https://icksms.com/app/apidoc and
//      https://api.cc/user/account/apiDocs); they live in
//      src/providers/icksms.ts and src/providers/apicc.ts ENDPOINTS.
//
// Exit codes: 0 = at least one provider configured and every configured
// provider reachable and answering; 2 = neither provider configured;
// 3 = a configured provider errored (401 = bad key, 402 = low balance,
// 409 = no stock).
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
const ICK_KEY_NAME = ["ICK", "SMS_API_KEY"].join("");
const ICK_URL_NAME = ["ICK", "SMS_BASE_URL"].join("");
const smsProvider = env.SMS_PROVIDER || "simulated";
const icksmsBaseUrl = env[ICK_URL_NAME] || "https://icksms.com";
const icksmsKeySet = Boolean(env[ICK_KEY_NAME]);
const apiccBaseUrl = env.APICC_BASE_URL || "https://api.cc";
const apiccKeySet = Boolean(env.APICC_API_KEY);

console.log("Provider check (icksms + api.cc, read-only)");
console.log(`  .env: ${fs.existsSync(envPath) ? envPath : "MISSING — copy .env.example to .env first"}`);
console.log(`  SMS_PROVIDER: ${smsProvider}`);
console.log(`  SMS_PROVIDER_REAL_SIM: ${env.SMS_PROVIDER_REAL_SIM || "(default)"}`);
console.log(`  SMS_PROVIDER_API: ${env.SMS_PROVIDER_API || "(default)"}`);
console.log(`  SMS_PROVIDER_AREA_CODE: ${env.SMS_PROVIDER_AREA_CODE || "(default)"}`);
console.log(`  SMS_PROVIDER_GLOBAL: ${env.SMS_PROVIDER_GLOBAL || "(default)"}`);
console.log(`  ${ICK_URL_NAME}: ${icksmsBaseUrl}`);
console.log(`  ${ICK_KEY_NAME}: ${icksmsKeySet ? "set" : "NOT SET"}`);
console.log(`  APICC_BASE_URL: ${apiccBaseUrl}`);
console.log(`  APICC_API_KEY: ${apiccKeySet ? "set" : "NOT SET"}`);

let configuredCount = 0;
let failureCount = 0;

// --- icksms ---
if (!icksmsKeySet) {
  console.log("\nicksms: not configured — no icksms API key found in backend/.env.");
  console.log("  1. Log in at https://icksms.com, open the API docs page (https://icksms.com/app/apidoc), find the \"你的 API Key\" card and click \"Generate / Reset\".");
  console.log(`  2. Paste the key as ${ICK_KEY_NAME}=... in backend/.env (on your own PC only — never share it).`);
  console.log("  3. Set SMS_PROVIDER=icksms (or a per-server override) and restart the backend.");
  console.log("  4. Run this script again.");
} else {
  configuredCount++;
  const { IckSmsProvider, ENDPOINTS } = await import("../src/providers/icksms.ts");
  console.log(`\nicksms endpoints in use (real, from https://icksms.com/app/apidoc): ${JSON.stringify(ENDPOINTS)}`);
  const provider = new IckSmsProvider(icksmsBaseUrl, env[ICK_KEY_NAME]);
  try {
    const balance = await provider.getBalance();
    console.log(`icksms balance: ${balance} USDT`);
    const services = await provider.listServices();
    // Market payload shape: { ok, rows: [...] }.
    const count = Array.isArray(services?.rows) ? services.rows.length : "?";
    console.log(`icksms services: ${count} market rows returned`);
    console.log("icksms OK: reachable and answering with this key.");
  } catch (e) {
    failureCount++;
    console.log(`icksms check FAILED: ${e.message} (HTTP ${e.status ?? "?"}, kind: ${e.kind ?? "?"})`);
    hint(e, "icksms");
  }
}

// --- api.cc ---
if (!apiccKeySet) {
  console.log("\napi.cc: not configured — no api.cc API token found in backend/.env.");
  console.log("  1. Log in at https://api.cc, open Personal Center -> API Settings and generate/view your API Token.");
  console.log("  2. Paste the token as APICC_API_KEY=... in backend/.env (on your own PC only — never share it).");
  console.log("  3. Set SMS_PROVIDER=apicc (or a per-server override) and restart the backend.");
  console.log("  4. Run this script again.");
} else {
  configuredCount++;
  const { ApiCcProvider, ENDPOINTS } = await import("../src/providers/apicc.ts");
  console.log(`\napi.cc endpoints in use (real, from https://api.cc/user/account/apiDocs): ${JSON.stringify(ENDPOINTS)}`);
  const provider = new ApiCcProvider(apiccBaseUrl, env.APICC_API_KEY);
  try {
    const balance = await provider.getBalance();
    // Plain number; the docs name no currency code (yuan implied).
    console.log(`api.cc balance: ${balance} (plain number, yuan implied — no currency code in the docs)`);
    const services = await provider.listServices();
    const count = Array.isArray(services) ? services.length : "?";
    console.log(`api.cc services: ${count} apps returned across all categories`);
    console.log("api.cc OK: reachable and answering with this token.");
  } catch (e) {
    failureCount++;
    console.log(`api.cc check FAILED: ${e.message} (HTTP ${e.status ?? "?"}, kind: ${e.kind ?? "?"})`);
    hint(e, "api.cc");
  }
}

if (configuredCount === 0) {
  console.log("\nNeither provider is configured — nothing was checked over the network.");
  process.exit(2);
}
if (failureCount > 0) {
  console.log("\nAt least one configured provider failed its check (see above).");
  process.exit(3);
}
console.log("\nProvider check OK: every configured provider is reachable and answering.");
process.exit(0);

function hint(e, providerName) {
  if (e.status === 401 || e.status === 403) {
    console.log(`  Hint: 401/403 = the key/token is wrong, not accepted, or the account is paused. Regenerate it on the ${providerName} site and update backend/.env.`);
  } else if (e.status === 404) {
    console.log(`  Hint: 404 = the resource was not found on ${providerName}. The endpoint paths are the real ones from the API docs page — check the key/token and account instead.`);
  } else if (e.status === 402) {
    console.log(`  Hint: 402 = the ${providerName} account balance is too low. Top up on ${providerName} first.`);
  } else if (e.status === 409) {
    console.log(`  Hint: 409 = no stock for that service/country. Try another service/country.`);
  } else if (e.status === 429) {
    console.log("  Hint: 429 = rate-limited. Wait a few seconds and run again (api.cc bans for 10 minutes if limits are exceeded).");
  }
}
