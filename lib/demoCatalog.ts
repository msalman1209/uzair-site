import type {
  ApiCatalog,
  ApiCatalogOffer,
  ApiCatalogServer,
  ApiPrefix,
  ApiPrefixes,
  CheckSpecificResult,
} from "./api";
import { SERVERS, serverById, type ServerId } from "./servers";

/**
 * Explicit demo-mode catalog (NEXT_PUBLIC_DEMO_MODE=1, backend unreachable).
 * Synthesized locally in the same shape as GET /api/catalog — including
 * offerId/serverId/carrier/card-type/duration variants for all six
 * servers — so the buy page renders identically. It is fake data and the
 * demo banner says so. This is not a catalog source of truth for
 * backend/live mode.
 */
const DEMO_SERVICES = [
  "WhatsApp", "Telegram", "Google", "Apple", "TikTok",
  "Facebook", "PayPal", "OpenAI / ChatGPT", "Instagram", "Netflix",
];
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
const priceFor = (seed: string, base: number, spread: number) =>
  Math.max(0.1, Math.round((base + (hash(seed) % spread) / 100) * 100) / 100);
const stockFor = (seed: string) => 12 + (hash(seed) % 480);

type OfferSeed = Partial<ApiCatalogOffer> & Pick<ApiCatalogOffer, "serverId" | "serviceName" | "countryCode" | "countryName" | "price">;
function offer(seed: OfferSeed): ApiCatalogOffer {
  const variant = [seed.cardType, seed.durationLabel, seed.operatorLabel, seed.numberType]
    .filter(Boolean).join("-");
  return {
    offerId: `${seed.serverId}-${slug(seed.serviceName)}-${seed.countryCode.toLowerCase()}${variant ? `-${slug(variant)}` : ""}`,
    serverName: serverById(seed.serverId).name,
    serviceId: slug(seed.serviceName),
    stock: stockFor(`${seed.serverId}|${seed.serviceName}|${seed.countryCode}|${variant}`),
    validityLabel: null,
    minDays: null,
    maxDays: null,
    carrierLabel: null,
    numberType: null,
    operatorLabel: null,
    cardType: null,
    durationLabel: null,
    ...seed,
  };
}

const LTR1_COUNTRIES = [
  { code: "US", name: "United States", carrier: "USA (Non-VoIP)" },
  { code: "CA", name: "Canada", carrier: "Canada" },
  { code: "GB", name: "United Kingdom", carrier: "UK" },
  { code: "ID", name: "Indonesia", carrier: "Indonesia" },
  { code: "AU", name: "Australia", carrier: "Australia" },
];
const GLOBAL_COUNTRIES = [
  ...LTR1_COUNTRIES.map(({ code, name }) => ({ code, name })),
  { code: "HK", name: "Hong Kong" },
  { code: "IN", name: "India" },
  { code: "DE", name: "Germany" },
];

function ltr1Offers(): ApiCatalogOffer[] {
  const out: ApiCatalogOffer[] = [];
  for (const serviceName of DEMO_SERVICES) {
    for (const c of LTR1_COUNTRIES) {
      // Card-type variants only where supported: US/CA physical lines.
      const cardTypes = c.code === "US" || c.code === "CA" ? ["first-time", "renewal"] : [null];
      for (const cardType of cardTypes) {
        out.push(offer({
          serverId: "ltr1", serviceName, countryCode: c.code, countryName: c.name,
          price: priceFor(`ltr1|${serviceName}|${c.code}|${cardType}`, 0.35, 90) + (cardType === "renewal" ? 0.15 : 0),
          validityLabel: "15–30 days", minDays: 15, maxDays: 30,
          carrierLabel: c.carrier, numberType: "physical", cardType,
        }));
      }
    }
  }
  return out;
}

function ltr2Offers(): ApiCatalogOffer[] {
  const out: ApiCatalogOffer[] = [];
  for (const serviceName of DEMO_SERVICES) {
    for (const days of [1, 3, 7, 15, 30]) {
      out.push(offer({
        serverId: "ltr2", serviceName, countryCode: "US", countryName: "United States",
        price: Math.round(priceFor(`ltr2|${serviceName}`, 0.8, 120) * (1 + days * 0.22) * 100) / 100,
        validityLabel: `${days} day${days === 1 ? "" : "s"}`, minDays: days, maxDays: days,
        durationLabel: `${days} day${days === 1 ? "" : "s"}`,
        carrierLabel: "USA (Non-VoIP)", numberType: "real-sim",
      }));
    }
  }
  return out;
}

function strOffers(serverId: "str1" | "str2"): ApiCatalogOffer[] {
  return DEMO_SERVICES.map((serviceName) =>
    offer({
      serverId, serviceName, countryCode: "US", countryName: "United States",
      price: priceFor(`${serverId}|${serviceName}`, 0.18, 70),
      validityLabel: "Short-term", carrierLabel: "USA (Virtual)", numberType: "virtual",
      operatorLabel: serverId === "str1" ? "USA Carrier 1" : "USA Carrier 2",
    }),
  );
}

function globalOffers(): ApiCatalogOffer[] {
  const out: ApiCatalogOffer[] = [];
  for (const serviceName of DEMO_SERVICES) {
    for (const c of GLOBAL_COUNTRIES) {
      // Two demo operators on some countries so the picker has real rows.
      const operators = hash(`${serviceName}|${c.code}`) % 3 === 0
        ? ["Demo operator 1", "Demo operator 2"]
        : ["Demo operator 1"];
      for (const operatorLabel of operators) {
        out.push(offer({
          serverId: "global", serviceName, countryCode: c.code, countryName: c.name,
          price: priceFor(`global|${serviceName}|${c.code}|${operatorLabel}`, 0.12, 65),
          validityLabel: "Short-term", numberType: "virtual", operatorLabel,
        }));
      }
    }
  }
  return out;
}

function serverCatalog(offers: ApiCatalogOffer[], capabilities: ApiCatalogServer["capabilities"]): ApiCatalogServer {
  const services = new Map<string, { id: string; name: string; countries: Set<string>; offerCount: number; totalStock: number }>();
  const countries = new Map<string, { code: string; name: string; offerCount: number }>();
  for (const o of offers) {
    const svc = services.get(o.serviceId) ?? { id: o.serviceId, name: o.serviceName, countries: new Set(), offerCount: 0, totalStock: 0 };
    svc.countries.add(o.countryCode); svc.offerCount++; svc.totalStock += o.stock ?? 0;
    services.set(o.serviceId, svc);
    const ctry = countries.get(o.countryCode) ?? { code: o.countryCode, name: o.countryName, offerCount: 0 };
    ctry.offerCount++;
    countries.set(o.countryCode, ctry);
  }
  return {
    available: true,
    source: "simulated",
    stale: false,
    updatedAt: null,
    serviceCount: services.size,
    countryCount: countries.size,
    offerCount: offers.length,
    services: [...services.values()].map((s) => ({ ...s, countries: [...s.countries] })),
    countries: [...countries.values()],
    offers,
    capabilities,
  };
}

export function demoCatalog(): ApiCatalog {
  const byServer: Record<Exclude<ServerId, "all-in-one">, ApiCatalogOffer[]> = {
    ltr1: ltr1Offers(),
    ltr2: ltr2Offers(),
    str1: strOffers("str1"),
    str2: strOffers("str2"),
    global: globalOffers(),
  };
  // All in One = combined underlying offers (serverId/serverName stay the
  // underlying server so badges are real). Global rows for countries that
  // already have a carrier chip are kept too — search/badge tells them apart.
  const combined = [...byServer.ltr1, ...byServer.ltr2, ...byServer.str1, ...byServer.str2, ...byServer.global];
  return {
    servers: SERVERS,
    catalog: {
      currency: "USD",
      servers: {
        "all-in-one": serverCatalog(combined, { quantityMax: 20, cardTypes: ["first-time", "renewal"], validityOptions: [{ id: "random", label: "Random", surchargePercent: 0 }, { id: "15-30", label: "15-30 days", surchargePercent: 10 }], areaCodePicker: true, combo: true, orderTypes: ["single", "combo"], operatorPicker: true, countryPicker: true, durationPicker: false, targeting: true, targetingSurcharges: { statePercent: 20, areaCodesPercent: 20 } }),
        ltr1: serverCatalog(byServer.ltr1, { quantityMax: 20, cardTypes: ["first-time", "renewal"], validityOptions: [{ id: "random", label: "Random", surchargePercent: 0 }, { id: "15-30", label: "15-30 days", surchargePercent: 10 }], areaCodePicker: true, combo: true, orderTypes: ["single", "combo"], operatorPicker: false, countryPicker: true, durationPicker: false, targeting: false, targetingSurcharges: { statePercent: 0, areaCodesPercent: 0 } }),
        ltr2: serverCatalog(byServer.ltr2, { quantityMax: 20, cardTypes: [], validityOptions: [], areaCodePicker: false, combo: false, orderTypes: ["single"], operatorPicker: false, countryPicker: true, durationPicker: true, targeting: false, targetingSurcharges: { statePercent: 0, areaCodesPercent: 0 } }),
        str1: serverCatalog(byServer.str1, { quantityMax: 20, cardTypes: [], validityOptions: [], areaCodePicker: true, combo: false, orderTypes: ["single"], operatorPicker: false, countryPicker: false, durationPicker: false, targeting: true, targetingSurcharges: { statePercent: 20, areaCodesPercent: 20 } }),
        str2: serverCatalog(byServer.str2, { quantityMax: 20, cardTypes: [], validityOptions: [], areaCodePicker: true, combo: false, orderTypes: ["single", "multiple", "specific"], operatorPicker: false, countryPicker: false, durationPicker: false, targeting: true, targetingSurcharges: { statePercent: 20, areaCodesPercent: 20 } }),
        global: serverCatalog(byServer.global, { quantityMax: 20, cardTypes: [], validityOptions: [], areaCodePicker: false, combo: false, orderTypes: ["single"], operatorPicker: true, countryPicker: true, durationPicker: false, targeting: false, targetingSurcharges: { statePercent: 0, areaCodesPercent: 0 } }),
      },
    },
    priceFormula: "Demo prices are simulated.",
  };
}

/** Demo-mode area-code prefixes (explicit demo only, labelled in the UI). */
const DEMO_PREFIXES: ApiPrefix[] = [
  { prefix: "262", areaCode: "262", city: "Racine", state: "WI", zipPrefixes: ["534"], stock: 147 },
  { prefix: "212", areaCode: "212", city: "New York", state: "NY", zipPrefixes: ["100", "101"], stock: 86 },
  { prefix: "415", areaCode: "415", city: "San Francisco", state: "CA", zipPrefixes: ["941"], stock: 64 },
  { prefix: "312", areaCode: "312", city: "Chicago", state: "IL", zipPrefixes: ["606"], stock: 112 },
  { prefix: "702", areaCode: "702", city: "Las Vegas", state: "NV", zipPrefixes: ["891"], stock: 58 },
  { prefix: "571", areaCode: "571", city: "Arlington", state: "VA", zipPrefixes: ["222"], stock: 73 },
  { prefix: "206", areaCode: "206", city: "Seattle", state: "WA", zipPrefixes: ["981"], stock: 49 },
  { prefix: "305", areaCode: "305", city: "Miami", state: "FL", zipPrefixes: ["331"], stock: 95 },
];

export function demoPrefixes(countryCode?: string): ApiPrefixes {
  if (countryCode && countryCode !== "US") {
    return { supported: false, note: "Demo area codes are only simulated for the United States.", prefixes: [] };
  }
  return { supported: true, note: "Demo prefixes — simulated stock.", prefixes: DEMO_PREFIXES };
}

/** Demo-mode specific-number check: same honest shape as the backend. */
export function demoCheckSpecific(phoneNumber: string): CheckSpecificResult {
  const digits = phoneNumber.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const areaCode = digits.length >= 3 ? digits.slice(0, 3) : null;
  const match = DEMO_PREFIXES.find((p) => p.areaCode === areaCode);
  return {
    canGuarantee: false,
    exactAvailable: null,
    areaCode,
    prefixStock: match ? match.stock : 0,
    message:
      "Demo check: an exact number can never be guaranteed. " +
      (match
        ? `Area code ${areaCode} (${match.city}, ${match.state}) shows simulated stock — buy Single with that area-code preference instead.`
        : "No simulated stock for that area code."),
  };
}
