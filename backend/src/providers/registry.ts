import { config } from "../config";
import { ApiCcProvider } from "./apicc";
import { IckSmsProvider } from "./icksms";
import { SimulatedNumberProvider } from "./simulated";
import type { NumberProvider } from "./types";

/**
 * Provider registry — the multi-provider switchboard.
 *
 * To add another company later:
 *   1. Write a class implementing NumberProvider (see providers/types.ts).
 *   2. Add it to `factories` below.
 *   3. Add its env vars to config.ts / .env.example.
 * No changes to routes, the database, or the frontend are needed.
 *
 * Per-server selection: each server (real-sim / api / area-code / global) can
 * use a different provider via SMS_PROVIDER_<SERVER> env vars; an empty value
 * falls back to the global SMS_PROVIDER (default "simulated").
 */

export type ServerId = "real-sim" | "api" | "area-code" | "global";
export const SERVER_IDS: ServerId[] = ["real-sim", "api", "area-code", "global"];

const factories: Record<string, () => NumberProvider> = {
  simulated: () => new SimulatedNumberProvider(),
  icksms: () => new IckSmsProvider(),
  apicc: () => new ApiCcProvider(),
};

/** Resolve a provider by id. Unknown ids warn and fall back to simulated. */
export function resolveProvider(id: string): NumberProvider {
  const factory = factories[id.toLowerCase()];
  if (!factory) {
    console.warn(`[backend] Unknown SMS provider "${id}" — falling back to simulated.`);
    return new SimulatedNumberProvider();
  }
  return factory();
}

/** Which provider rents numbers for one of our servers. */
export function providerForServer(serverId: string): NumberProvider {
  const override =
    serverId === "real-sim"
      ? config.providerRealSim
      : serverId === "api"
        ? config.providerApi
        : serverId === "area-code"
          ? config.providerAreaCode
          : serverId === "global"
            ? config.providerGlobal
            : "";
  return resolveProvider(override || config.smsProvider);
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

export function providerStatusPerServer(): { server: ServerId; provider: string; configured: boolean; real: boolean }[] {
  return SERVER_IDS.map((server) => {
    const p = providerForServer(server);
    return { server, provider: p.id, configured: p.isConfigured(), real: p.isReal };
  });
}
