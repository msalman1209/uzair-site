import { Router } from "express";
import { listProviders, providerStatusPerServer, resolveProvider } from "../providers/registry";

/**
 * Provider status (JWT auth required) — which number providers are wired up,
 * which one serves each server, and the icksms USDT balance when configured.
 * NEVER exposes any API key.
 */
const router = Router();

router.get("/status", async (_req, res) => {
  const providers = listProviders();
  const servers = providerStatusPerServer();

  let icksmsBalance: number | null = null;
  let icksmsError: string | null = null;
  const icksms = resolveProvider("icksms");
  if (icksms.isConfigured()) {
    try {
      icksmsBalance = await icksms.getBalance();
    } catch (e) {
      icksmsError = e instanceof Error ? e.message : "Provider balance check failed";
    }
  }

  res.json({
    providers,
    servers,
    icksms: {
      configured: icksms.isConfigured(),
      balance: icksmsBalance,
      balanceUnit: "USDT",
      error: icksmsError,
    },
  });
});

export default router;
