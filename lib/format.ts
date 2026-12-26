export const fmt = (n: number) => `$${n.toFixed(2)}`;
export const maskNumber = (n: string) => (n.length > 4 ? `${n.slice(0, n.length - 4)}••••` : n);
export const randomCode = () => Math.floor(100000 + Math.random() * 899999).toString();
export const randomKey = (p = "npk_") =>
  p + Array.from({ length: 24 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

/** Flag emoji from an ISO country code; globe for dynamic/unknown codes. */
export function flagForCountry(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const DEMO_DIAL: Record<string, string> = {
  US: "+1", CA: "+1", GB: "+44", AU: "+61", ID: "+62", HK: "+852",
};

/** Demo-mode number generator (explicit demo mode only). */
export function randomDemoNumber(countryCode: string): string {
  const code = countryCode.toUpperCase();
  const digits = () => Math.floor(100000000 + Math.random() * 899999999).toString();
  if (code === "US" || code === "CA") {
    return `+1 ${["267", "571", "415", "212", "312", "702"][Math.floor(Math.random() * 6)]} ${digits().slice(0, 3)} ${digits().slice(3, 7)}`;
  }
  return `${DEMO_DIAL[code] ?? "+1"} ${digits().slice(0, 3)} ${digits().slice(3, 6)} ${digits().slice(6)}`;
}

/** International dialling codes by ISO country code (factual reference
 *  data, shown next to real catalog countries on Global OTP). Unknown
 *  codes return "" so the UI shows the ISO code instead of guessing. */
const DIAL_CODES: Record<string, string> = {
  US: "+1", CA: "+1", GB: "+44", AU: "+61", ID: "+62", HK: "+852", IN: "+91",
  PK: "+92", BD: "+880", PH: "+63", VN: "+84", TH: "+66", MY: "+60", SG: "+65",
  JP: "+81", KR: "+82", CN: "+86", TW: "+886", RU: "+7", UA: "+380", DE: "+49",
  FR: "+33", ES: "+34", IT: "+39", NL: "+31", PL: "+48", SE: "+46", NO: "+47",
  DK: "+45", FI: "+358", IE: "+353", PT: "+351", GR: "+30", CZ: "+420", AT: "+43",
  CH: "+41", BE: "+32", RO: "+40", HU: "+36", TR: "+90", AE: "+971", SA: "+966",
  QA: "+974", KW: "+965", EG: "+20", NG: "+234", KE: "+254", ZA: "+27", GH: "+233",
  MA: "+212", DZ: "+213", TN: "+216", BR: "+55", MX: "+52", AR: "+54", CL: "+56",
  CO: "+57", PE: "+51", VE: "+58", NZ: "+64", IL: "+972", IQ: "+964", IR: "+98",
  AF: "+93", NP: "+977", LK: "+94", MM: "+95", KH: "+855", LA: "+856", UZ: "+998",
  KZ: "+7", GE: "+995", AM: "+374", AZ: "+994", BY: "+375", LT: "+370", LV: "+371",
  EE: "+372", HR: "+385", RS: "+381", BG: "+359", SK: "+421", SI: "+386",
};
export function dialCodeForCountry(code: string): string {
  return DIAL_CODES[code.toUpperCase()] ?? "";
}

/** Human remaining-time label from a millisecond duration:
 *  "5d 3h", "3h 12m", "19m 05s", "42s", "Expired". */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return "Expired";
  const secs = Math.floor(ms / 1000);
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const sec = secs % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}
