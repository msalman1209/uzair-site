import { config } from "../config";
import { ApiCcProvider } from "./apicc";
import { IckSmsProvider } from "./icksms";
import { SimulatedNumberProvider } from "./simulated";
import type { NumberProvider } from "./types";
import {
  PURCHASABLE_SERVER_IDS,
  canonicalServerId,
  type PurchasableServerId,
  type ServerId,
} from "../servers";

/**
 * Provider registry — the multi-provider switchboard.
 *
 * To add another company later:
 *   1. Write a class implementing NumberProvider (see providers/types.ts).
 *   2. Add it to `factories` below.
 *   3. Add its env vars to config.ts / .env.example.
 * No changes to routes, the database, or the frontend are needed.
 *
 * Per-server selection (Phase 1 servers ltr1/ltr2/str1/str2/global;
 * all-in-one aggregates them and has no provider of its own). Resolution
 * order for one server:
 *   1. SMS_PROVIDER_LTR1 / _LTR2 / _STR1 / _STR2 / _GLOBAL
 *   2. legacy vars: ltr2<-SMS_PROVIDER_REAL_SIM, ltr1<-SMS_PROVIDER_API,
 *      str1/str2<-SMS_PROVIDER_AREA_CODE, global<-SMS_PROVIDER_GLOBAL
 *   3. SMS_PROVIDER, only when explicitly set in the environment
 *   4. server default: ltr1=apicc, ltr2=icksms, str1=icksms, str2=icksms,
 *      global=apicc
 * Legacy server ids (real-sim/api/area-code) canonicalize first, so stored
 * activations and old clients keep resolving to the same provider.
 */

export { SERVER_IDS, type ServerId } from "../servers";

const factories: Record<string, () => NumberProvider> = {
  simulated: () => new SimulatedNumberProvider(),
  icksms: () => new IckSmsProvider(),
  apicc: () => new ApiCcProvider(),
};

/** Phase 1 default provider per purchasable server. */
export const SERVER_DEFAULT_PROVIDER: Record<PurchasableServerId, string> = {
  ltr1: "apicc",
  ltr2: "icksms",
  str1: "icksms",
  str2: "icksms",
  global: "apicc",
};

export interface ProviderEnvSelection {
  /** New per-server vars. */
  providerLtr1?: string;
  providerLtr2?: string;
  providerStr1?: string;
  providerStr2?: string;
  providerGlobal?: string;
  /** Legacy per-server vars. */
  providerRealSim?: string;
  providerApi?: string;
  providerAreaCode?: string;
  /** Global SMS_PROVIDER value + whether it was explicitly set. */
  smsProvider?: string;
  smsProviderExplicit?: boolean;
}

/**
 * Pure provider-id resolution for one server (exported for tests).
 * `serverId` may be canonical or legacy; all-in-one/unknown resolve to the
 * explicit global provider or simulated (it is never rented from directly).
 */
export function providerIdForServer(serverId: string, env: ProviderEnvSelection = config): string {
  const canonical = canonicalServerId(serverId);
  if (!canonical || canonical === "all-in-one") {
    return env.smsProviderExplicit && env.smsProvider ? env.smsProvider : "simulated";
  }
  const specific =
    canonical === "ltr1"
      ? env.providerLtr1
      : canonical === "ltr2"
        ? env.providerLtr2
        : canonical === "str1"
          ? env.providerStr1
          : canonical === "str2"
            ? env.providerStr2
            : env.providerGlobal;
  if (specific && specific.trim()) return specific.trim();
  const legacy =
    canonical === "ltr2"
      ? env.providerRealSim
      : canonical === "ltr1"
        ? env.providerApi
        : canonical === "str1" || canonical === "str2"
          ? env.providerAreaCode
          : env.providerGlobal;
  if (legacy && legacy.trim()) return legacy.trim();
  if (env.smsProviderExplicit && env.smsProvider && env.smsProvider.trim()) {
    return env.smsProvider.trim();
  }
  return SERVER_DEFAULT_PROVIDER[canonical];
}

/** Resolve a provider by id. Unknown ids warn and fall back to simulated. */
export function resolveProvider(id: string): NumberProvider {
  const factory = factories[id.toLowerCase()];
  if (!factory) {
    console.warn(`[backend] Unknown SMS provider "${id}" — falling back to simulated.`);
    return new SimulatedNumberProvider();
  }
  return factory();
}

/** Which provider rents numbers for one of our servers (canonical or legacy id). */
export function providerForServer(serverId: string): NumberProvider {
  return resolveProvider(providerIdForServer(serverId));
}

export interface ProviderStatus {
  id: string;
  name: string;
  real: boolean;
  configured: boolean;
}

/** For GET /api/providers/status — never includes any API key. */
export function listProviders(): ProviderStatus[] {
  return Object.keys(factories).map((id) => {
    const p = resolveProvider(id);
    return { id: p.id, name: p.name, real: p.isReal, configured: p.isConfigured() };
  });
}

export function providerStatusPerServer(): { server: PurchasableServerId; provider: string; configured: boolean; real: boolean }[] {
  return PURCHASABLE_SERVER_IDS.map((server) => {
    const p = providerForServer(server);
    return { server, provider: p.id, configured: p.isConfigured(), real: p.isReal };
  });
}
