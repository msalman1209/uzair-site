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
  // Global provider switch. Empty means NOT explicitly set: per-server
  // resolution then uses the Phase 1 server defaults (ltr1/global=apicc,
  // ltr2/str1/str2=icksms) instead of forcing one provider everywhere.
  // Setting SMS_PROVIDER (e.g. "simulated") explicitly applies it to every
  // server without a per-server override. See providers/registry.ts.
  smsProvider: process.env.SMS_PROVIDER || "",
  smsProviderExplicit: Boolean(process.env.SMS_PROVIDER && process.env.SMS_PROVIDER.trim()),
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
  // price is converted to USD and this percentage is added. Muhammad set
  // 20% on 2026-12-26; changing the env var + restarting changes pricing.
  priceMarkupPercent: envNumber("PRICE_MARKUP_PERCENT", 20, (v) => v >= 0 && v <= 1000),
  // api.cc amounts are yuan-implied (no currency code in its docs). The
  // CNY -> USD rate (USD per 1 CNY) is fetched live (Frankfurter/ECB, then
  // open.er-api; ~6h cache, stale-on-error — see services/fx.ts). This env
  // rate is the final fallback when no live rate has ever been fetched.
  apiccCnyUsdRate: envNumber("APICC_CNY_USD_RATE", 0.14, (v) => v > 0 && v <= 10),
  // Live FX toggle: on by default; APICC_FX_LIVE=0 forces the env rate only.
  apiccFxLive: !["0", "false", "no", "off"].includes((process.env.APICC_FX_LIVE || "").trim().toLowerCase()),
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
  // Per-server provider overrides (Phase 1 servers). Values:
  // simulated | icksms | apicc. Resolution order per server: the new
  // SMS_PROVIDER_<SERVER> var, then the legacy var (ltr2<-REAL_SIM,
  // ltr1<-API, str1/str2<-AREA_CODE, global<-GLOBAL), then an explicitly
  // set SMS_PROVIDER, then the server default (ltr1/global=apicc,
  // ltr2/str1/str2=icksms). See providers/registry.ts.
  providerLtr1: process.env.SMS_PROVIDER_LTR1 || "",
  providerLtr2: process.env.SMS_PROVIDER_LTR2 || "",
  providerStr1: process.env.SMS_PROVIDER_STR1 || "",
  providerStr2: process.env.SMS_PROVIDER_STR2 || "",
  providerGlobal: process.env.SMS_PROVIDER_GLOBAL || "",
  // Legacy per-server vars (previous four-server catalog), still honoured.
  providerRealSim: process.env.SMS_PROVIDER_REAL_SIM || "",
  providerApi: process.env.SMS_PROVIDER_API || "",
  providerAreaCode: process.env.SMS_PROVIDER_AREA_CODE || "",
};
