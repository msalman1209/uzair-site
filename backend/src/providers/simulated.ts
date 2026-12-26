import { randomCode } from "../utils";
import type {
  NumberProvider,
  ProviderCatalogOffer,
  ProviderSms,
  RentNumberInput,
  RentedNumber,
} from "./types";

/**
 * Simulated provider (explicit demo/simulated config only).
 *
 * It synthesizes a small demo catalog through the same dynamic-offer
 * interface as real providers, so there is no static catalog/price list
 * anywhere. These offers are fake by design and only reachable when a
 * server is explicitly configured for the simulated provider (or the
 * frontend's explicit demo mode, which has its own local demo catalog).
 * No real phone number or SMS is ever sent.
 */

const DEMO_SERVICES = ["WhatsApp", "Telegram", "Google", "Apple", "TikTok", "Facebook", "PayPal", "OpenAI / ChatGPT"];
const DEMO_COUNTRIES = [
  { code: "US", name: "United States", dial: "+1" },
  { code: "GB", name: "United Kingdom", dial: "+44" },
  { code: "CA", name: "Canada", dial: "+1" },
  { code: "AU", name: "Australia", dial: "+61" },
  { code: "ID", name: "Indonesia", dial: "+62" },
  { code: "HK", name: "Hong Kong", dial: "+852" },
];

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function simulatedCatalogOffers(): ProviderCatalogOffer[] {
  const offers: ProviderCatalogOffer[] = [];
  for (const serviceName of DEMO_SERVICES) {
    for (const country of DEMO_COUNTRIES) {
      const h = hash(`${serviceName}|${country.code}`);
      offers.push({
        serviceId: slug(serviceName),
        serviceName,
        countryCode: country.code,
        countryName: country.name,
        // Deterministic demo cost; customer price adds configured markup.
        providerPrice: Math.round((0.08 + (h % 73) / 100) * 100) / 100,
        currency: "USD",
        stock: 25 + (h % 475),
        providerItemRef: `sim:${slug(serviceName)}:${country.code}`,
        validityLabel: "Demo number",
        minDays: null,
        maxDays: null,
      });
    }
  }
  return offers;
}

function demoNumber(countryCode: string): string {
  const country = DEMO_COUNTRIES.find((c) => c.code === countryCode.toUpperCase());
  const dial = country?.dial ?? "+1";
  const digits = () => Math.floor(100000000 + Math.random() * 899999999).toString();
  if (countryCode.toUpperCase() === "US" || countryCode.toUpperCase() === "CA") {
    return `+1 ${["267", "571", "415", "212", "312", "702"][Math.floor(Math.random() * 6)]} ${digits().slice(0, 3)} ${digits().slice(3, 7)}`;
  }
  return `${dial} ${digits().slice(0, 3)} ${digits().slice(3, 6)} ${digits().slice(6)}`;
}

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
    const offers = await this.listCatalogOffers();
    const byId = new Map<string, { id: string; name: string; countries: string[] }>();
    for (const offer of offers) {
      const entry = byId.get(offer.serviceId) ?? { id: offer.serviceId, name: offer.serviceName, countries: [] };
      if (!entry.countries.includes(offer.countryCode)) entry.countries.push(offer.countryCode);
      byId.set(offer.serviceId, entry);
    }
    return [...byId.values()];
  }

  async listCountries(): Promise<unknown> {
    return DEMO_COUNTRIES.map(({ code, name }) => ({ code, name }));
  }

  async listCatalogOffers(): Promise<ProviderCatalogOffer[]> {
    return simulatedCatalogOffers();
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    return {
      providerActivationId: `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      number: demoNumber(input.countryCode),
      expiresAt: null,
      price: input.expectedProviderPrice ?? null,
    };
  }

  async getSms(_providerActivationId: string): Promise<ProviderSms> {
    await new Promise((r) => setTimeout(r, 300));
    return { code: randomCode(), status: "received" };
  }

  async cancelActivation(_providerActivationId: string): Promise<boolean> {
    return true;
  }
}
