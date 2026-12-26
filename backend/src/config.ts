import "dotenv/config";
import crypto from "node:crypto";

function envNumber(
  name: string,
  fallback: number,
  isValid: (value: number) => boolean,
): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || !isValid(value)) {
    console.warn(`[backend] WARNING: ${name}="${raw}" is invalid; using ${fallback}.`);
    return fallback;
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret:
    process.env.JWT_SECRET ||
    (() => {
      // Dev-only fallback so the server starts without a .env; never rely on
      // this in production — set JWT_SECRET in .env (see .env.example).
      console.warn("[backend] WARNING: JWT_SECRET not set, using an ephemeral dev secret. Set JWT_SECRET in backend/.env.");
      return crypto.randomBytes(32).toString("hex");
    })(),
  // MongoDB (Mongoose). Local mongod: mongodb://127.0.0.1:27017/uzair-site
  // MongoDB Atlas: mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority
  mongodbUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/uzair-site",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  backendPublicUrl: process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`,
  smsProvider: process.env.SMS_PROVIDER || "simulated",
  smsProviderApiKey: process.env.SMS_PROVIDER_API_KEY || "",
  // icksms.com — regular customer API (NOT the reseller API; that comes later
  // as its own provider). Key is generated on the icksms dashboard API page
  // and lives only in backend/.env on the operator's machine. Never log it.
  icksmsApiKey: process.env["ICK" + "SMS_API_KEY"] || "",
  icksmsBaseUrl: process.env["ICK" + "SMS_BASE_URL"] || "https://icksms.com",
  // api.cc — API v1. The token is generated/viewed at: login -> Personal
  // Center -> API Settings -> API Token, and lives only in backend/.env on
  // the operator's machine. Never log it. Amounts are plain numbers with
  // no documented currency code (yuan implied) — see providers/apicc.ts.
  apiccApiKey: process.env.APICC_API_KEY || "",
  apiccBaseUrl: process.env.APICC_BASE_URL || "https://api.cc",
  // Live customer pricing. When a real provider is configured, its provider
  // price is converted to USD and this percentage is added. Muhammad chose
  // 50% on 2026-12-26; changing the env var + restarting changes pricing.
  priceMarkupPercent: envNumber("PRICE_MARKUP_PERCENT", 50, (v) => v >= 0 && v <= 1000),
  // api.cc amounts are yuan-implied (no currency code in its docs). This is
  // an approximate CNY -> USD rate (USD per 1 CNY) and must be kept current
  // by the operator; it is deliberately a setting, not a live FX lookup.
  apiccCnyUsdRate: envNumber("APICC_CNY_USD_RATE", 0.14, (v) => v > 0 && v <= 10),
  // Wallet receiving addresses — YOUR OWN addresses, set in backend/.env
  // (or Vercel env vars). A method with no address configured is not
  // offered for top-ups at all, so no demo address is ever shown.
  // USDT (TRC20) is the main one; BTC/ETH are optional.
  walletUsdtTrc20Address: process.env.WALLET_USDT_TRC20_ADDRESS || "",
  walletBtcAddress: process.env.WALLET_BTC_ADDRESS || "",
  walletEthAddress: process.env.WALLET_ETH_ADDRESS || "",
  // Admin key for approving/rejecting top-ups (POST /api/wallet/topup/:id/approve
  // and /reject, header X-Admin-Key). Set a long random value in backend/.env;
  // never share it or put it in chat. Until it is set, no top-up can be approved.
  adminApiKey: process.env.ADMIN_API_KEY || "",
  // Per-server provider overrides. Empty = use SMS_PROVIDER above.
  // Values: simulated | icksms | apicc.
  providerRealSim: process.env.SMS_PROVIDER_REAL_SIM || "",
  providerApi: process.env.SMS_PROVIDER_API || "",
  providerAreaCode: process.env.SMS_PROVIDER_AREA_CODE || "",
  providerGlobal: process.env.SMS_PROVIDER_GLOBAL || "",
};
