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

/**
 * Carrier label carried by a provider country/category label, e.g.
 * "USA T-Mobile" -> "T-Mobile", "USA Verizon" -> "Verizon",
 * "UK-3UK" -> "3UK". Null when the label names no known carrier — never
 * invent an operator.
 */
const CARRIER_PATTERNS: { match: RegExp; label: string }[] = [
  { match: /t[\s-]?mobile/i, label: "T-Mobile" },
  { match: /verizon/i, label: "Verizon" },
  { match: /at\s*&\s*t|\batt\b/i, label: "AT&T" },
  { match: /3uk/i, label: "3UK" },
  { match: /vodafone/i, label: "Vodafone" },
  { match: /\bee\b/i, label: "EE" },
  { match: /\bo2\b/i, label: "O2" },
  { match: /\bthree\b/i, label: "Three" },
];

export function carrierLabelFor(raw: string | undefined | null): string | null {
  if (!raw) return null;
  for (const { match, label } of CARRIER_PATTERNS) {
    if (match.test(raw)) return label;
  }
  return null;
}

/**
 * Physical vs virtual from a provider label: api.cc categories say
 * 美国(实卡) physical / 美国(虚拟卡) virtual; icksms carrier rows are real
 * SIMs. "unknown" when the label does not say — never guess.
 */
export function numberTypeFor(raw: string | undefined | null): "physical" | "virtual" | "unknown" {
  if (!raw) return "unknown";
  if (/虚拟|virtual|voip/i.test(raw)) return "virtual";
  if (/实卡|physical|real\s*sim|non[\s-]?voip/i.test(raw)) return "physical";
  if (carrierLabelFor(raw)) return "physical";
  return "unknown";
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

/** A name is meaningful only if it carries at least one letter. */
export function isMeaningfulServiceName(value: string | undefined | null): boolean {
  return typeof value === "string" && /\p{L}/u.test(value);
}

function hasLetterOrDigit(value: string): boolean {
  return /[\p{L}\p{N}]/u.test(value);
}

/**
 * Recognizable services first on the buy page. This is ordering vocabulary
 * only — every provider service still appears (search finds all of them);
 * unlisted services follow, ordered by stock.
 */
export const POPULAR_SERVICE_IDS = [
  "whatsapp",
  "telegram",
  "google",
  "facebook",
  "instagram",
  "tiktok",
  "paypal",
  "apple",
  "amazon",
  "openai-chatgpt",
  "discord",
  "signal",
  "google-voice",
  "gmail-google-youtube",
  "youtube",
  "twitter",
  "snapchat",
  "linkedin",
  "netflix",
  "spotify",
  "microsoft",
  "claude",
  "binance",
  "coinbase",
  "cash-app",
  "chime",
  "temu",
  "vinted",
  "alibaba",
  "bilibili",
  "xiaohongshu",
  "didi",
  "any-sms-full-code",
] as const;

export function servicePopularityRank(serviceId: string): number {
  const idx = (POPULAR_SERVICE_IDS as readonly string[]).indexOf(serviceId);
  return idx === -1 ? POPULAR_SERVICE_IDS.length : idx;
}

/** Listing-note phrases api.cc appends to app names (not service identity). */
const SERVICE_NOTE_PHRASES =
  /无售后|不售后|不来码|谨慎购买|少量购买测试|少量测试|可接语音|可接任何短信|没有限制/g;

function cleanServiceCandidate(raw: string): string {
  let value = stripBracketNotes(raw).trim();
  // Country/card suffixes used by api.cc, e.g. WhatsApp-英国卡, blibli-澳卡.
  value = value
    .replace(/[-–—\s]*(英国卡|美国卡|澳卡|加拿大卡|香港卡|印尼卡|英国|美国|澳洲|澳大利亚|加拿大|香港|印尼|实卡|虚拟卡)$/g, "")
    .replace(SERVICE_NOTE_PHRASES, " ")
    .replace(/\s+/g, " ")
    .replace(/^[-–—\s/+:：]+|[-–—\s/+:：]+$/g, "")
    .trim();
  return value;
}

/**
 * Latin display form of a cleaned candidate, or null when stripping the
 * Chinese characters would leave nothing meaningful. The previous version
 * returned the leftover punctuation itself ("抖音+汽水音乐+…" -> "++++",
 * shown live on the buy page 2026-12-26): separators must never become a
 * service name, and a tiny Latin fragment of a mostly-Chinese name ("AI"
 * out of "抖音AI…") is not the service's identity either — the raw
 * Chinese name is the honest display in both cases.
 */
function displayFromCleaned(cleaned: string): string | null {
  const chineseCount = (cleaned.match(/[\u3400-\u9fff]/g) ?? []).length;
  const latin = cleaned
    .replace(/[\u3400-\u9fff]+/g, " ")
    .replace(/[|/]+/g, " / ")
    .replace(/[-_]+/g, " ")
    .replace(/[^\p{L}\p{N}\s/]+/gu, " ")
    .replace(/\s*\/\s*/g, " / ")
    .replace(/\s+/g, " ")
    .replace(/^[\s/]+|[\s/]+$/g, "")
    .trim();
  if (!hasLetterOrDigit(latin)) return null;
  const latinCount = (latin.match(/[a-z0-9]/gi) ?? []).length;
  if (chineseCount > 0 && latinCount <= chineseCount) return null;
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

/**
 * Display name for one candidate: cleaned Latin form when it stays
 * meaningful, otherwise the cleaned provider name as-is (Chinese
 * included — a Chinese name beats "+"). Null when the candidate carries
 * no letter/digit at all.
 */
function resolveDisplayName(candidate: string): string | null {
  const cleaned = cleanServiceCandidate(candidate);
  if (!cleaned) return null;
  const latin = displayFromCleaned(cleaned);
  if (latin) return latin;
  return hasLetterOrDigit(cleaned) ? cleaned : null;
}

export function normalizeService(
  rawName: string | undefined | null,
  rawNameEn?: string | undefined | null,
): NormalizedService | null {
  const nameEn = typeof rawNameEn === "string" && rawNameEn.trim() ? rawNameEn.trim() : null;
  const raw = typeof rawName === "string" && rawName.trim() ? rawName.trim() : null;
  const candidates = [nameEn, raw].filter((v): v is string => v !== null);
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

  // Fallback chain — display name is never empty or punctuation-only:
  // meaningful name_en, then the cleaned raw name, then name_en as-is.
  // A listing whose names are pure punctuation has no identity and is
  // excluded rather than shown as "+" / ":".
  let name: string | null = null;
  if (nameEn && isMeaningfulServiceName(nameEn)) name = resolveDisplayName(nameEn);
  if (!name && raw) name = resolveDisplayName(raw);
  if (!name && nameEn) name = resolveDisplayName(nameEn);
  if (!name) return null;

  // Grouping identity: compact core of the same source the display came
  // from (meaningful name_en, else raw name), with bracket notes, listing
  // notes, country suffixes and punctuation removed — so variants of one
  // service ("快手", "快手（无售后）", "Foo Bar", "FooBar") merge into a
  // single service instead of one row per listing variant.
  const identitySource = nameEn && isMeaningfulServiceName(nameEn) ? nameEn : (raw ?? nameEn ?? name);
  const identity = compact(cleanServiceCandidate(identitySource)) || compact(name);
  if (!identity) return null;
  const id = /^[a-z0-9]+$/.test(identity) ? identity : `service-${stableHash(identity)}`;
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
