import { deriveAreaCode } from "../data/usAreaCodes";
import type { ProviderPrefix } from "./types";

/**
 * Loose parsing of provider prefix-option payloads (icksms
 * GET /api/v1/numbers/prefix-options, api.cc POST /api/v1/buy/prefix).
 * Neither shape is fully documented, so accept the plausible containers
 * and entry forms:
 *   - top-level array, or {prefixes|options|items|list|rows|data: [...]}
 *   - entries: "1262" strings, or objects with prefix/area_code/code plus
 *     stock/available_count/count/num and optional city/state/zip fields
 *   - object maps: {"1262": 147, "1414": {"stock": 3}}
 * Stock is only ever what the provider reported (null otherwise).
 */

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function pick(obj: Record<string, unknown>, names: string[]): unknown {
  for (const n of names) {
    const v = obj[n];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function toPrefix(rawPrefix: unknown, entry: Record<string, unknown>): ProviderPrefix | null {
  const prefix = String(rawPrefix ?? "").replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (!prefix || prefix.length < 3) return null;
  const stock = asNumber(pick(entry, ["stock", "available_count", "available", "count", "num", "quantity", "inventory"]));
  const city = pick(entry, ["city", "city_name", "location"]);
  const state = pick(entry, ["state", "state_code", "region"]);
  const zipRaw = pick(entry, ["zipPrefixes", "zip_prefixes", "zip", "zipcode", "postal"]);
  const zipPrefixes = Array.isArray(zipRaw)
    ? zipRaw.map((z) => String(z).replace(/\D/g, "").slice(0, 3)).filter((z) => z.length === 3)
    : typeof zipRaw === "string" && zipRaw.replace(/\D/g, "").length >= 3
      ? [zipRaw.replace(/\D/g, "").slice(0, 3)]
      : [];
  return {
    prefix,
    areaCode: deriveAreaCode(prefix),
    city: typeof city === "string" && city.trim() ? city.trim() : null,
    state: typeof state === "string" && state.trim() ? state.trim().toUpperCase().slice(0, 2) : null,
    zipPrefixes,
    stock,
  };
}

export function parseProviderPrefixes(payload: unknown): ProviderPrefix[] {
  const out = new Map<string, ProviderPrefix>();
  const add = (p: ProviderPrefix | null) => {
    if (!p) return;
    const existing = out.get(p.prefix);
    if (!existing || (existing.stock === null && p.stock !== null)) out.set(p.prefix, p);
  };

  const fromArray = (arr: unknown[]) => {
    for (const item of arr) {
      if (typeof item === "string" || typeof item === "number") {
        add(toPrefix(item, {}));
      } else if (item && typeof item === "object") {
        const entry = item as Record<string, unknown>;
        add(toPrefix(pick(entry, ["prefix", "area_code", "areaCode", "code", "number_prefix"]), entry));
      }
    }
  };

  if (Array.isArray(payload)) {
    fromArray(payload);
    return [...out.values()];
  }
  const obj = asRecord(payload);
  for (const key of ["prefixes", "options", "items", "list", "rows", "data", "result"]) {
    const v = obj[key];
    if (Array.isArray(v)) {
      fromArray(v);
      return [...out.values()];
    }
    if (v && typeof v === "object") {
      // Nested container, e.g. {data: {prefixes: [...]}}.
      const nested = parseProviderPrefixes(v);
      if (nested.length > 0) return nested;
    }
  }
  // Object map form: {"1262": 147} or {"262": {"stock": 3, "city": "Racine"}}.
  for (const [key, value] of Object.entries(obj)) {
    if (!/^\d{3,}$/.test(key)) continue;
    if (typeof value === "number" || typeof value === "string") {
      add(toPrefix(key, { stock: value }));
    } else if (value && typeof value === "object") {
      add(toPrefix(key, value as Record<string, unknown>));
    }
  }
  return [...out.values()];
}
