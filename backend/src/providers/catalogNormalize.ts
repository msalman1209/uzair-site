/**
 * Normalization for live provider catalog data.
 *
 * Providers do not share a clean taxonomy: icksms returns country values
 * such as "USA T-Mobile" / "UK-3UK" / "印度尼西亚", while api.cc returns
 * Chinese country categories and app names with Chinese notes/suffixes.
 * This module turns those raw labels into stable service/country identities
 * without gating the catalog to a static service or country list: unknown
 * provider services/countries still flow through with a derived identity.
 */

export interface NormalizedCountry {
  code: string;
  name: string;
}

export interface NormalizedService {
  id: string;
  name: string;
}

const COUNTRY_NAMES: Record<string, string> = {
  US: "United States",
  GB: "United Kingdom",
  CA: "Canada",
  AU: "Australia",
  ID: "Indonesia",
  HK: "Hong Kong",
  IN: "India",
  PK: "Pakistan",
  DE: "Germany",
  FR: "France",
  NL: "Netherlands",
  BR: "Brazil",
  NG: "Nigeria",
  PH: "Philippines",
  TR: "Turkey",
  UA: "Ukraine",
};

/**
 * Aliases are matching vocabulary only, not a catalog allow-list. Chinese
 * names are included because both live providers use them.
 */
export const COUNTRY_ALIASES: Record<string, string[]> = {
  US: ["united states", "united states of america", "usa", "us", "america", "美国", "美利坚"],
  GB: ["united kingdom", "great britain", "england", "uk", "gb", "英国"],
  CA: ["canada", "ca", "加拿大"],
  AU: ["australia", "au", "澳大利亚", "澳洲"],
  ID: ["indonesia", "id", "印度尼西亚", "印尼"],
  HK: ["hong kong", "hk", "香港"],
  IN: ["india", "in", "印度"],
  PK: ["pakistan", "pk", "巴基斯坦"],
  DE: ["germany", "deutschland", "de", "德国"],
  FR: ["france", "fr", "法国"],
  NL: ["netherlands", "holland", "nl", "荷兰"],
  BR: ["brazil", "brasil", "br", "巴西"],
  NG: ["nigeria", "ng", "尼日利亚"],
  PH: ["philippines", "ph", "菲律宾"],
  TR: ["turkey", "turkiye", "türkiye", "tr", "土耳其"],
  UA: ["ukraine", "ua", "乌克兰"],
};

const CARRIER_SUFFIXES = [
  "t-mobile",
  "tmobile",
  "verizon",
  "at&t",
  "att",
  "3uk",
  "three",
  "vodafone",
  "ee",
  "o2",
  "physical sim",
  "virtual",
  "real sim",
  "实卡",
  "虚拟卡",
];

function stripBracketNotes(value: string): string {
  return value
    .replace(/【[^】]*】/g, " ")
    .replace(/（[^）]*）/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ");
}

function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, "");
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function cleanCountryLabel(raw: string): string {
  let value = stripBracketNotes(raw).trim().toLowerCase();
  value = value.replace(/[_]+/g, " ").replace(/\s+/g, " ");
  // Carrier/product suffixes: "USA T-Mobile", "USA Verizon", "UK-3UK".
  for (const suffix of CARRIER_SUFFIXES) {
    value = value
      .replace(new RegExp(`[\\s\\-–—/]+${suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), "")
      .trim();
  }
  return value;
}

export function normalizeCountry(raw: string | undefined | null): NormalizedCountry | null {
  if (!raw || !raw.trim()) return null;
  const original = raw.trim();
  const cleaned = cleanCountryLabel(original);
  if (!cleaned) return null;

  for (const [code, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (cleaned === code.toLowerCase() || aliases.includes(cleaned)) {
      return { code, name: COUNTRY_NAMES[code] };
    }
  }
  // Phrase containment for long/Chinese aliases. Short Latin codes are
  // deliberately exact/whole-word only: substring matching would claim
  // "Australia" is US ("a-US-tralia") — regression covered in tests.
  const words = cleaned.split(/[^a-zà-ÿ]+/).filter(Boolean);
  for (const [code, aliases] of Object.entries(COUNTRY_ALIASES)) {
    const matched = aliases.some((alias) => {
      if (/^[\u3400-\u9fff]+$/.test(alias)) return cleaned.includes(alias);
      if (alias.length <= 3) return words.includes(alias);
      return cleaned.includes(alias);
    });
    if (matched) return { code, name: COUNTRY_NAMES[code] };
  }

  // Dynamic fallback: an unrecognized provider country is still sellable.
  // Its identity is derived from the provider label; the exact provider
  // item reference is resolved server-side at buy time.
  const slug = slugify(original);
  return {
    code: slug ? slug.toUpperCase().slice(0, 24) : `C-${stableHash(original).toUpperCase()}`,
    name: original,
  };
}

export function countryMatches(rowCountry: string | undefined, isoCode: string): boolean {
  if (!rowCountry) return false;
  return normalizeCountry(rowCountry)?.code === isoCode.toUpperCase();
}

const SERVICE_SLUG_OVERRIDES: Record<string, string> = {
  "X (Twitter)": "twitter",
  "Cash App": "cash-app",
  "Epic Games": "epic-games",
};

export function toServiceSlug(serviceName: string): string {
  const override = SERVICE_SLUG_OVERRIDES[serviceName];
  if (override) return override;
  return slugify(serviceName);
}

/**
 * Canonical display names for provider variants. This is normalization
 * vocabulary, not an allow-list: services not listed here are still shown
 * under their cleaned provider name.
 */
const SERVICE_ALIASES: { match: RegExp; name: string }[] = [
  { match: /whatsapp/, name: "WhatsApp" },
  { match: /telegram/, name: "Telegram" },
  { match: /chatgpt|openai/, name: "OpenAI / ChatGPT" },
  { match: /googlevoice/, name: "Google Voice" },
  { match: /gmail.*youtube|youtube.*gmail/, name: "Gmail / Google / YouTube" },
  { match: /facebook/, name: "Facebook" },
  { match: /instagram/, name: "Instagram" },
  { match: /tiktok|douyin|抖音/, name: "TikTok" },
  { match: /paypal/, name: "PayPal" },
  { match: /cashapp/, name: "Cash App" },
  { match: /epicgames/, name: "Epic Games" },
  { match: /twitter|^x$/, name: "X (Twitter)" },
  { match: /amazon|亚马逊/, name: "Amazon" },
  { match: /alibaba|阿里/, name: "Alibaba" },
  { match: /bilibili|blibli|哔哩哔哩/, name: "Bilibili" },
  { match: /xiaohongshu|小红书/, name: "Xiaohongshu" },
  { match: /didi|滴滴/, name: "DiDi" },
  { match: /google|谷歌/, name: "Google" },
  { match: /apple/, name: "Apple" },
  { match: /microsoft/, name: "Microsoft" },
  { match: /youtube/, name: "YouTube" },
  { match: /claude/, name: "Claude" },
  { match: /temu/, name: "Temu" },
  { match: /chime/, name: "Chime" },
  { match: /vinted/, name: "Vinted" },
  { match: /signal/, name: "Signal" },
  { match: /discord/, name: "Discord" },
  { match: /snapchat/, name: "Snapchat" },
  { match: /linkedin/, name: "LinkedIn" },
  { match: /netflix/, name: "Netflix" },
  { match: /spotify/, name: "Spotify" },
  { match: /binance/, name: "Binance" },
  { match: /coinbase/, name: "Coinbase" },
  { match: /全码/, name: "Any SMS (full-code)" },
];

const SUPPORT_LISTING = /价格问题|联系客服|price issue|contact support|customer service/i;

export function isSupportListing(name: string | undefined | null): boolean {
  return Boolean(name && SUPPORT_LISTING.test(name));
}

function cleanServiceCandidate(raw: string): string {
  let value = stripBracketNotes(raw).trim();
  // Country/card suffixes used by api.cc, e.g. WhatsApp-英国卡, blibli-澳卡.
  value = value
    .replace(/[-–—\s]*(英国卡|美国卡|澳卡|加拿大卡|香港卡|印尼卡|英国|美国|澳洲|澳大利亚|加拿大|香港|印尼|实卡|虚拟卡)$/g, "")
    .trim();
  return value;
}

function displayFromCleaned(cleaned: string): string {
  // Remove Chinese notes while preserving the Latin service name. If the
  // provider name is Chinese-only and no alias matched, keep it as-is so
  // the dynamic catalog remains complete and searchable.
  const latin = cleaned
    .replace(/[\u3400-\u9fff]+/g, " ")
    .replace(/[|/]+/g, " / ")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s/,-]+|[\s/,-]+$/g, "")
    .trim();
  if (!latin) return cleaned.trim();
  // Preserve recognizable casing for short acronyms/brands; otherwise use
  // the provider's own casing with separators normalized.
  return latin
    .split(" ")
    .map((word) => {
      if (/^[A-Z0-9]{2,5}$/.test(word)) return word;
      if (/^[a-z]+$/.test(word) && word.length > 2) return word[0].toUpperCase() + word.slice(1);
      return word;
    })
    .join(" ");
}

export function normalizeService(
  rawName: string | undefined | null,
  rawNameEn?: string | undefined | null,
): NormalizedService | null {
  const candidates = [rawNameEn, rawName]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim());
  if (candidates.length === 0) return null;
  if (candidates.some((c) => isSupportListing(c))) return null;

  // name_en first (api.cc), then the localized name. Alias detection checks
  // both so "亚马逊Amazon" and a clean name_en converge on one identity.
  for (const candidate of candidates) {
    const cleaned = cleanServiceCandidate(candidate);
    const key = compact(cleaned);
    const alias = SERVICE_ALIASES.find((a) => a.match.test(key) || a.match.test(cleaned.toLowerCase()));
    if (alias) return { id: toServiceSlug(alias.name), name: alias.name };
  }

  const preferred = candidates.find((c) => /[a-z]/i.test(c)) ?? candidates[0];
  const name = displayFromCleaned(cleanServiceCandidate(preferred));
  if (!name) return null;
  const id = toServiceSlug(name) || `service-${stableHash(candidates.join("|"))}`;
  return { id, name };
}

export function serviceNameMatches(
  rawName: string | undefined | null,
  rawNameEn: string | undefined | null,
  serviceIdOrName: string,
): boolean {
  const normalized = normalizeService(rawName, rawNameEn);
  if (!normalized) return false;
  return normalized.id === toServiceSlug(serviceIdOrName) || normalized.name.toLowerCase() === serviceIdOrName.trim().toLowerCase();
}
