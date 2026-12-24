import { Router } from "express";
import { config } from "../config";
import { requireAdminKey, requireAuth } from "../middleware/auth";
import { listProviders, providerStatusPerServer, resolveProvider } from "../providers/registry";

/**
 * Provider status.
 *
 * GET /status (JWT auth) is safe for any signed-in user: it reports which
 * providers are wired up and which one serves each server, but deliberately
 * does NOT include the operator's provider balance.
 *
 * GET /admin (X-Admin-Key auth) is the operator view used by the dashboard
 * Providers section. It may include the live icksms USDT balance.
 *
 * Neither endpoint ever exposes any API key.
 */
const router = Router();

router.get("/status", requireAuth, (_req, res) => {
  const icksms = resolveProvider("icksms");

  res.json({
    providers: listProviders(),
    servers: providerStatusPerServer(),
    icksms: {
      configured: icksms.isConfigured(),
    },
  });
});

router.get("/admin", requireAdminKey, async (_req, res) => {
  const simulated = resolveProvider("simulated");
  const icksms = resolveProvider("icksms");
  const icksmsConfigured = icksms.isConfigured();

  let icksmsBalance: number | null = null;
  let icksmsError: string | null = null;
  if (icksmsConfigured) {
    try {
      icksmsBalance = await icksms.getBalance();
    } catch (e) {
      icksmsError = e instanceof Error ? e.message : "Provider balance check failed";
    }
  }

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
        balance: icksmsBalance,
        balanceUnit: "USDT",
        error: icksmsError,
        baseUrl: config.icksmsBaseUrl,
        note: icksmsConfigured
          ? "Real provider configured; balance is fetched live from icksms."
          : "Not configured yet — no icksms API key is set.",
      },
      {
        id: "apicc",
        name: "api.cc",
        real: true,
        configured: false,
        connected: false,
        balance: null,
        balanceUnit: null,
        error: null,
        note: "Not connected yet — API docs pending",
      },
    ],
    servers: providerStatusPerServer(),
  });
});

export default router;
