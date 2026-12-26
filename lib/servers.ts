/**
 * Our four server products — the only static definitions on the frontend.
 * Services, countries, stock and prices are dynamic provider data served
 * by GET /api/catalog (see lib/api.ts); there is no static catalog list.
 */
export type ServerId = "real-sim" | "api" | "area-code" | "global";

export interface Server {
  id: ServerId;
  name: string;
  tag: string;
  desc: string;
  validity: string;
  badge: string;
  refundable: boolean;
  features: string[];
}

export const SERVERS: Server[] = [
  {
    id: "real-sim",
    name: "Real Sim",
    tag: "Non-VoIP · Real SIM cards",
    desc: "Real physical SIM numbers from the live provider catalog. Non-VoIP numbers can pass checks that block virtual numbers at banks and other strict apps.",
    validity: "Provider rental terms shown per offer",
    badge: "Non-VoIP",
    refundable: false,
    features: ["Live services, countries and stock", "Rental terms shown before purchase", "Works where virtual numbers fail"],
  },
  {
    id: "api",
    name: "API Server",
    tag: "Premium · API link included",
    desc: "Live provider numbers with an API link on every activation, for popular apps and stricter platforms.",
    validity: "Provider terms shown per offer",
    badge: "Premium",
    refundable: false,
    features: ["Live services, countries and stock", "Shareable API link on every number", "Price shown before purchase"],
  },
  {
    id: "area-code",
    name: "Area Code",
    tag: "Live carrier numbers",
    desc: "Live carrier-number offers from the provider catalog, with current stock and rental terms shown before purchase.",
    validity: "Provider terms shown per offer",
    badge: "Carrier numbers",
    refundable: true,
    features: ["Live services, countries and stock", "Current price before purchase", "Carrier options where available"],
  },
  {
    id: "global",
    name: "Global OTP",
    tag: "Live multi-country catalog",
    desc: "The live multi-country provider catalog: current services, countries, stock and prices, refreshed from the provider.",
    validity: "Provider terms shown per offer",
    badge: "Live catalog",
    refundable: true,
    features: ["Live services and countries", "Current stock shown per offer", "Price shown before purchase"],
  },
];

export const serverById = (id: string): Server => SERVERS.find((s) => s.id === id) || SERVERS[3];
