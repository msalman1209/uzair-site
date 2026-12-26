import { COUNTRIES, randomNumber } from "../data/catalog";
import { randomCode } from "../utils";
import type { NumberProvider, ProviderServicePrice, ProviderSms, RentNumberInput, RentedNumber } from "./types";

/**
 * Simulated provider (demo only) — implements the same NumberProvider
 * interface as a real provider, so the routes never know the difference.
 *
 * - rentNumber: invents a plausible-looking number locally (no real number).
 * - getSms: returns a random 6-digit code immediately. The ~7s "code arrives
 *   a few seconds after purchase" behaviour lives in services/activations.ts,
 *   which only calls the provider after the activation is 7s old.
 * - getBalance: Infinity — demo money is unlimited.
 * - cancelActivation: always succeeds.
 *
 * No real phone number or SMS is ever sent. This is demo behaviour, labelled
 * as such everywhere it surfaces.
 */
export class SimulatedNumberProvider implements NumberProvider {
  readonly id = "simulated";
  readonly name = "Simulated (demo)";
  readonly isReal = false;

  isConfigured(): boolean {
    return true;
  }

  async getBalance(): Promise<number> {
    return Number.POSITIVE_INFINITY;
  }

  async listServices(): Promise<unknown> {
    const { SERVICES } = await import("../data/catalog");
    return SERVICES;
  }

  async listCountries(): Promise<unknown> {
    return COUNTRIES;
  }

  async listPrices(): Promise<ProviderServicePrice[]> {
    // Demo numbers have no provider cost; pricing uses the static catalog.
    return [];
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    const country = COUNTRIES.find((c) => c.code === input.countryCode);
    return {
      providerActivationId: `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      number: randomNumber(country ?? COUNTRIES[0]),
      expiresAt: null,
      price: null,
    };
  }

  async getSms(_providerActivationId: string): Promise<ProviderSms> {
    // Small delay so it feels like a network round-trip, not instant magic.
    await new Promise((r) => setTimeout(r, 300));
    return { code: randomCode(), status: "received" };
  }

  async cancelActivation(_providerActivationId: string): Promise<boolean> {
    return true;
  }
}
