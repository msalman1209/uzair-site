/**
 * Our server products (nextpva parity, Phase 1). These definitions are the
 * only static catalog-adjacent data: services, countries, stock and prices
 * are provider data fetched dynamically (see services/pricing.ts), and each
 * server is a SCOPE over its provider's offers:
 *
 * - all-in-one  aggregate of the five servers below (offers keep their
 *               underlying serverId/serverName badge; buys rent from the
 *               underlying server)
 * - ltr1        LTR 1 - LowRate Line: api.cc physical US + other api.cc
 *               countries as-is
 * - ltr2        LTR 2 - Real SIM: icksms (all provider countries kept;
 *               virtual offers excluded)
 * - str1        STR 1 - USA Carrier 1: icksms USA T-Mobile rows
 * - str2        STR 2 - USA Carrier 2: icksms USA Verizon rows
 * - global      Global OTP: api.cc virtual US + other api.cc countries
 *
 * Legacy ids from the previous four-server catalog still resolve for
 * provider selection and buys (stored activations keep their old server id
 * and keep working): real-sim -> ltr2, api -> ltr1, area-code -> str1,
 * global -> global.
 */
export type PurchasableServerId = "ltr1" | "ltr2" | "str1" | "str2" | "global";
export type ServerId = "all-in-one" | PurchasableServerId;

export interface Server {
  id: ServerId;
  name: string;
  tag: string;
  desc: string;
  validity: string;
  badge: string;
  /**
   * Honest current refundability. Real providers (icksms/api.cc) have no
   * cancel/refund, so this is false in the static definition; the catalog
   * response flips it to true only when the server's configured provider
   * is the simulated demo provider (see services/pricing.ts). No
   * auto-refund is implemented.
   */
  refundable: boolean;
  features: string[];
}

export const SERVERS: Server[] = [
  {
    id: "all-in-one",
    name: "All in One",
    tag: "Every server, one list",
    desc: "Combined offers from LTR 1, LTR 2, STR 1, STR 2 and Global OTP, each labelled with its server. Single numbers and LTR 1 combo bundles.",
    validity: "Provider rental terms shown per offer",
    badge: "All servers",
    refundable: false,
    features: ["Offers from all five servers", "Single or combo (LTR 1) orders", "Price shown before purchase"],
  },
  {
    id: "ltr1",
    name: "LTR 1 - LowRate Line",
    tag: "Long-term rentals",
    desc: "Long-term rental numbers. Pick a service, optional validity and area codes; combo bundles put several services on one number.",
    validity: "Random, or 15-30 days (+10%)",
    badge: "Long-term",
    refundable: false,
    features: ["First-time and renewal cards", "Combo bundles on one number", "Area code picker"],
  },
  {
    id: "ltr2",
    name: "LTR 2 - Real SIM",
    tag: "Non-VoIP · Real SIM cards",
    desc: "Real physical SIM numbers from the live provider catalog. Non-VoIP numbers can pass checks that block virtual numbers at banks and other strict apps.",
    validity: "Duration shown per offer",
    badge: "Non-VoIP",
    refundable: false,
    features: ["Real SIM cards", "Duration options priced per offer", "Works where virtual numbers fail"],
  },
  {
    id: "str1",
    name: "STR 1 - USA Carrier 1",
    tag: "USA carrier numbers",
    desc: "USA carrier numbers with optional state (+20%) and custom area code (+20%) targeting.",
    validity: "Provider rental terms shown per offer",
    badge: "USA Carrier 1",
    refundable: false,
    features: ["USA carrier numbers", "State targeting (+20%)", "Custom area codes (+20%)"],
  },
  {
    id: "str2",
    name: "STR 2 - USA Carrier 2",
    tag: "USA carrier numbers",
    desc: "USA carrier numbers with single, multiple-service and specific-number check order types.",
    validity: "Provider rental terms shown per offer",
    badge: "USA Carrier 2",
    refundable: false,
    features: ["USA carrier numbers", "Multiple services in one order", "Specific number check"],
  },
  {
    id: "global",
    name: "Global OTP",
    tag: "Live multi-country catalog",
    desc: "The live multi-country provider catalog: current services, countries, operators, stock and prices, refreshed from the provider.",
    validity: "Provider terms shown per offer",
    badge: "Live catalog",
    refundable: false,
    features: ["Live services and countries", "Operator shown per offer", "Current stock shown per offer"],
  },
];

export const SERVER_IDS = SERVERS.map((s) => s.id) as ServerId[];
export const PURCHASABLE_SERVER_IDS: PurchasableServerId[] = ["ltr1", "ltr2", "str1", "str2", "global"];

/** Previous four-server ids -> canonical Phase 1 ids. */
export const LEGACY_SERVER_IDS: Record<string, PurchasableServerId> = {
  "real-sim": "ltr2",
  api: "ltr1",
  "area-code": "str1",
  global: "global",
};

/** Canonical server id for a canonical or legacy id, else null. */
export function canonicalServerId(id: unknown): ServerId | null {
  if (typeof id !== "string") return null;
  const key = id.trim().toLowerCase();
  if ((SERVER_IDS as string[]).includes(key)) return key as ServerId;
  return LEGACY_SERVER_IDS[key] ?? null;
}

export function serverById(id: string): Server {
  const canonical = canonicalServerId(id);
  return SERVERS.find((s) => s.id === canonical) ?? SERVERS[SERVERS.length - 1];
}

export function isServerId(id: unknown): id is ServerId {
  return canonicalServerId(id) !== null;
}

export function isPurchasableServerId(id: unknown): id is PurchasableServerId {
  const canonical = canonicalServerId(id);
  return canonical !== null && canonical !== "all-in-one";
}
