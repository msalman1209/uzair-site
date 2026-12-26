import { US_AREA_CODES } from "../data/usAreaCodes";
import { randomCode } from "../utils";
import type {
  ListPrefixesInput,
  NumberProvider,
  ProviderCatalogOffer,
  ProviderPrefix,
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
 *
 * Phase 1 variants: the demo catalog carries the same variant dimensions
 * as the real providers so every server scope has demo offers — US
 * physical/virtual, T-Mobile/Verizon carrier rows with 1/3/7/15/30-day
 * durations (icksms shape, cardType null), and first-time/renewal card
 * variants (api.cc shape). services/pricing.ts scopes them per server.
 * Every demo offer is labelled validityLabel "Demo number".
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
const DEMO_DURATIONS = [1, 3, 7, 15, 30];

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
    const serviceId = slug(serviceName);
    for (const country of DEMO_COUNTRIES) {
      const h = hash(`${serviceName}|${country.code}`);
      // Deterministic demo cost; customer price adds configured markup.
      const base = Math.round((0.08 + (h % 73) / 100) * 100) / 100;
      const stock = 25 + (h % 475);
      const common = {
        serviceId,
        serviceName,
        countryCode: country.code,
        countryName: country.name,
        currency: "USD" as const,
        stock,
        validityLabel: "Demo number",
      };
      if (country.code === "US") {
        // icksms shape: carrier rows x duration tiers, no card type.
        for (const carrier of ["T-Mobile", "Verizon"]) {
          for (const days of DEMO_DURATIONS) {
            offers.push({
              ...common,
              providerPrice: Math.round(base * (0.6 + days / 10) * 100) / 100,
              providerItemRef: `sim:${serviceId}:US:${carrier}:${days}d`,
              minDays: days,
              maxDays: days,
              carrierLabel: carrier,
              numberType: "physical",
              operatorLabel: carrier,
              cardType: null,
              durationLabel: days === 1 ? "1 day" : `${days} days`,
            });
          }
        }
        // api.cc shape: physical (LTR 1) + virtual (Global) card variants.
        for (const numberType of ["physical", "virtual"] as const) {
          for (const cardType of ["first-time", "renewal"] as const) {
            offers.push({
              ...common,
              providerPrice: Math.round(base * (numberType === "physical" ? 1.4 : 1) * (cardType === "renewal" ? 0.8 : 1) * 100) / 100,
              providerItemRef: `sim:${serviceId}:US:${numberType}:${cardType}`,
              minDays: null,
              maxDays: null,
              carrierLabel: null,
              numberType,
              operatorLabel: numberType === "physical" ? "United States (physical)" : "United States (virtual)",
              cardType,
              durationLabel: null,
            });
          }
        }
      } else {
        // Non-US: duration variants (LTR 2) + card variants (LTR 1/Global
        // keep other countries as-is).
        for (const days of [7, 30]) {
          offers.push({
            ...common,
            providerPrice: Math.round(base * (0.6 + days / 10) * 100) / 100,
            providerItemRef: `sim:${serviceId}:${country.code}:${days}d`,
            minDays: days,
            maxDays: days,
            carrierLabel: null,
            numberType: "physical",
            operatorLabel: null,
            cardType: null,
            durationLabel: `${days} days`,
          });
        }
        for (const cardType of ["first-time", "renewal"] as const) {
          offers.push({
            ...common,
            providerPrice: Math.round(base * (cardType === "renewal" ? 0.8 : 1) * 100) / 100,
            providerItemRef: `sim:${serviceId}:${country.code}:${cardType}`,
            minDays: null,
            maxDays: null,
            carrierLabel: null,
            numberType: "unknown",
            operatorLabel: country.name,
            cardType,
            durationLabel: null,
          });
        }
      }
    }
  }
  return offers;
}

function demoNumber(countryCode: string, areaCodes?: string[]): string {
  const country = DEMO_COUNTRIES.find((c) => c.code === countryCode.toUpperCase());
  const dial = country?.dial ?? "+1";
  const digits = () => Math.floor(100000000 + Math.random() * 899999999).toString();
  if (countryCode.toUpperCase() === "US" || countryCode.toUpperCase() === "CA") {
    const wanted = (areaCodes ?? [])
      .map((a) => a.replace(/\D/g, ""))
      .map((a) => (a.length === 4 && a.startsWith("1") ? a.slice(1) : a))
      .find((a) => a.length === 3);
    const area = wanted ?? ["267", "571", "415", "212", "312", "702"][Math.floor(Math.random() * 6)];
    return `+1 ${area} ${digits().slice(0, 3)} ${digits().slice(3, 7)}`;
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

  /**
   * Demo prefix options from the geographic reference dataset. Stock is
   * null (unknown) — demo mode never invents provider stock.
   */
  async listPrefixes(_input: ListPrefixesInput): Promise<ProviderPrefix[]> {
    return US_AREA_CODES.map((r) => ({
      prefix: r.areaCode,
      areaCode: r.areaCode,
      city: r.city,
      state: r.state,
      zipPrefixes: r.zipPrefixes,
      stock: null,
    }));
  }

  async rentNumber(input: RentNumberInput): Promise<RentedNumber> {
    const [first] = await this.rentNumbers({ ...input, quantity: 1 });
    return first;
  }

  async rentNumbers(input: RentNumberInput): Promise<RentedNumber[]> {
    const quantity = input.comboProviderItemRefs?.length ? 1 : Math.max(1, input.quantity ?? 1);
    return Array.from({ length: quantity }, () => ({
      providerActivationId: `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      number: demoNumber(input.countryCode, input.areaCodes),
      expiresAt: null,
      price: input.expectedProviderPrice ?? null,
    }));
  }

  async getSms(_providerActivationId: string): Promise<ProviderSms> {
    await new Promise((r) => setTimeout(r, 300));
    return { code: randomCode(), status: "received" };
  }

  async cancelActivation(_providerActivationId: string): Promise<boolean> {
    return true;
  }
}
