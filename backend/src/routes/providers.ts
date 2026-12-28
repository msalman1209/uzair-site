import { Router } from "express";
import { config } from "../config";
import { requireAdminKey, requireAuth } from "../middleware/auth";
import { listProviders, providerStatusPerServer, resolveProvider } from "../providers/registry";
import type { NumberProvider } from "../providers/types";
import { apiccFx } from "../services/fx";
import { getWalletMethodsAdminStatus } from "../services/payments";

/**
 * Provider status.
 *
 * GET /status (JWT auth) is safe for any signed-in user: it reports which
 * providers are wired up and which one serves each server, but deliberately
 * does NOT include the operator's provider balances.
 *
 * GET /admin (X-Admin-Key auth) is the operator view used by the dashboard
 * Providers section. It may include the live icksms USDT balance and the
 * live api.cc balance (plain number, yuan implied — the api.cc docs name
 * no currency code; see providers/apicc.ts).
 *
 * Neither endpoint ever exposes any API key.
 */
const router = Router();

router.get("/status", requireAuth, (_req, res) => {
  const icksms = resolveProvider("icksms");
  const apicc = resolveProvider("apicc");

  res.json({
    providers: listProviders(),
    servers: providerStatusPerServer(),
    icksms: {
      configured: icksms.isConfigured(),
    },
    apicc: {
      configured: apicc.isConfigured(),
    },
  });
});

/** Live balance for a configured real provider; honest nulls otherwise. */
async function liveBalance(
  provider: NumberProvider,
): Promise<{ balance: number | null; error: string | null }> {
  if (!provider.isConfigured()) return { balance: null, error: null };
  try {
    return { balance: await provider.getBalance(), error: null };
  } catch (e) {
    return { balance: null, error: e instanceof Error ? e.message : "Provider balance check failed" };
  }
}

router.get("/admin", requireAdminKey, async (_req, res) => {
  const simulated = resolveProvider("simulated");
  const icksms = resolveProvider("icksms");
  const apicc = resolveProvider("apicc");
  const icksmsConfigured = icksms.isConfigured();
  const apiccConfigured = apicc.isConfigured();

  const [icksmsLive, apiccLive, fx] = await Promise.all([
    liveBalance(icksms),
    liveBalance(apicc),
    apiccFx.getRate(),
  ]);

  res.json({
    providers: [
      {
        id: simulated.id,
        name: simulated.name,
        real: false,
        configured: true,
        connected: true,
        balance: null,
        balanceUnit: null,
        error: null,
        note: "Demo numbers with simulated SMS codes.",
      },
      {
        id: icksms.id,
        name: icksms.name,
        real: true,
        configured: icksmsConfigured,
        connected: icksmsConfigured,
        balance: icksmsLive.balance,
        balanceUnit: "USDT",
        error: icksmsLive.error,
        baseUrl: config.icksmsBaseUrl,
        note: icksmsConfigured
          ? "Real provider configured; balance is fetched live from icksms."
          : "Not configured yet — no icksms API key is set.",
      },
      {
        id: apicc.id,
        name: apicc.name,
        real: true,
        configured: apiccConfigured,
        connected: apiccConfigured,
        balance: apiccLive.balance,
        // The api.cc docs name no currency code; yuan is implied by a fee
        // example, so the unit is labelled CNY with that caveat in the note.
        balanceUnit: "CNY",
        error: apiccLive.error,
        baseUrl: config.apiccBaseUrl,
        note: apiccConfigured
          ? "Real provider configured; balance is fetched live from api.cc. Amounts are plain numbers — the docs name no currency code (yuan implied), so the unit is labelled CNY."
          : "Not configured yet — no api.cc API token is set.",
      },
    ],
    servers: providerStatusPerServer(),
    // Wallet top-up methods: configured/auto-detect/format status with
    // masked addresses only (full addresses never leave via this API).
    walletMethods: getWalletMethodsAdminStatus(),
    // Operator-only pricing settings (never in the public catalog/status;
    // regular users never see the FX rate or provider cost).
    pricing: {
      markupPercent: config.priceMarkupPercent,
      apiccCnyUsdRate: fx.rate,
      apiccFx: {
        rate: fx.rate,
        source: fx.source,
        fetchedAt: fx.fetchedAt,
        liveEnabled: fx.liveEnabled,
      },
    },
  });
});

export default router;
