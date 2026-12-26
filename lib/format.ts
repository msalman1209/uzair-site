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
