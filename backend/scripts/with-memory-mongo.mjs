// Run a command (or the full smoke test) against a throwaway in-memory MongoDB.
// Usage:
//   node scripts/with-memory-mongo.mjs -- <command...>   (e.g. npx tsx watch src/index.ts)
//   node scripts/with-memory-mongo.mjs --smoke          (start dist backend, run smoke.mjs, exit with its code)
// Requires no installed MongoDB: mongodb-memory-server downloads a mongod
// binary once (~70 MB, cached in ~/.cache/mongodb-binaries) and runs it locally.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";

const BASE = process.env.SMOKE_BASE || "http://localhost:4000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  return false;
}

function run(cmd, args, env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit", env, shell: false });
    const onSignal = (sig) => child.kill(sig);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
    child.on("exit", (code, signal) => {
      process.removeListener("SIGINT", onSignal);
      process.removeListener("SIGTERM", onSignal);
      resolve(signal ? 1 : (code ?? 1));
    });
  });
}

// Data dir on the home disk, NOT os.tmpdir(): on some machines /tmp is a
// small tmpfs and mongod refuses to start there (needs 500 MB free).
const dbPath = fs.mkdtempSync(path.join(os.homedir(), ".cache", "mongodb-mem-data-"));
const mongod = await MongoMemoryServer.create({ instance: { dbPath } });
const uri = mongod.getUri();
console.log(`[memory-mongo] started in-memory MongoDB at ${uri}`);
const env = { ...process.env, MONGODB_URI: uri };

let code = 1;
try {
  if (process.argv.includes("--smoke")) {
    // Start the compiled backend against the in-memory DB, then run smoke.mjs.
    const backend = spawn("node", ["dist/index.js"], {
      stdio: "inherit",
      // Force simulated providers + blank real keys so smoke can never call
      // live providers, even if backend/.env has real keys/mapping.
      env: {
        ...env,
        PORT: "4000",
        JWT_SECRET: "smoke-test-secret",
        SMS_PROVIDER: "simulated",
        SMS_PROVIDER_LTR1: "simulated",
        SMS_PROVIDER_LTR2: "simulated",
        SMS_PROVIDER_STR1: "simulated",
        SMS_PROVIDER_STR2: "simulated",
        SMS_PROVIDER_GLOBAL: "simulated",
        // Legacy vars also pinned simulated (old-fallback path stays safe).
        SMS_PROVIDER_REAL_SIM: "simulated",
        SMS_PROVIDER_API: "simulated",
        SMS_PROVIDER_AREA_CODE: "simulated",
        // No live FX network in smoke: env rate only.
        APICC_FX_LIVE: "0",
        // Smoke expects forgot-password 503 (SMTP unconfigured) and BTC
        // unconfigured — blank these so .env/parent env cannot change that.
        SMTP_HOST: "",
        SMTP_USER: "",
        SMTP_PASS: "",
        SMTP_FROM: "",
        WALLET_USDT_BEP20_ADDRESS: "",
        WALLET_USDC_BEP20_ADDRESS: "",
        WALLET_BTC_ADDRESS: "",
        WALLET_ETH_ADDRESS: "",
        WALLET_LTC_ADDRESS: "",
        WALLET_SOL_ADDRESS: "",
        ICKSMS_API_KEY: "",
        APICC_API_KEY: "",
      },
    });
    try {
      const up = await waitForHealth(`${BASE}/api/health`);
      if (!up) {
        console.error("[memory-mongo] backend did not become healthy in time");
        code = 1;
      } else {
        code = await run("node", ["scripts/smoke.mjs"], { ...process.env, SMOKE_BASE: BASE });
      }
    } finally {
      backend.kill("SIGTERM");
    }
  } else {
    const dash = process.argv.indexOf("--");
    const cmd = process.argv.slice(dash + 1);
    if (cmd.length === 0) {
      console.error("Usage: node scripts/with-memory-mongo.mjs -- <command...>\n   or: node scripts/with-memory-mongo.mjs --smoke");
      code = 2;
    } else {
      code = await run(cmd[0], cmd.slice(1), env);
    }
  }
} finally {
  await mongod.stop();
  fs.rmSync(dbPath, { recursive: true, force: true });
  console.log("[memory-mongo] stopped in-memory MongoDB");
}
process.exit(code);
