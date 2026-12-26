import { config } from "../config";

/**
 * Live CNY -> USD FX for api.cc pricing (Muhammad, 2026-12-26).
 *
 * api.cc amounts are yuan-implied, so customer prices need a current
 * CNY->USD rate. Sources, in order (no API key either way):
 *   1. Frankfurter (ECB): https://api.frankfurter.app/latest?from=CNY&to=USD
 *   2. open.er-api:       https://open.er-api.com/v6/latest/CNY  (rates.USD)
 * Each call has a ~4s timeout. The rate is cached in memory for ~6h with
 * single-flight de-duplication; on fetch failure the last good rate is
 * served as source "stale", and before any successful fetch the env rate
 * (APICC_CNY_USD_RATE, default 0.14) is the final fallback. Setting
 * APICC_FX_LIVE=0 forces the env rate only (no network).
 *
 * The rate is operator-side pricing input: regular users never see it
 * (catalog/buy responses carry no FX/cost fields). The admin Providers
 * endpoint and verify-provider print rate + source + fetched time.
 */

export const FX_PRIMARY_URL = "https://api.frankfurter.app/latest?from=CNY&to=USD";
export const FX_FALLBACK_URL = "https://open.er-api.com/v6/latest/CNY";
export const FX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const FX_TIMEOUT_MS = 4_000;
/** After a failed refresh, wait this long before trying again (serve stale/env). */
export const FX_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;

export type FxSource = "frankfurter" | "open-er-api" | "env" | "stale";

export interface FxRate {
  /** USD per 1 CNY. */
  rate: number;
  source: FxSource;
  /** ISO time the live rate was fetched, or null for the env fallback. */
  fetchedAt: string | null;
  liveEnabled: boolean;
}

export interface FxOptions {
  liveEnabled?: boolean;
  envRate?: number;
  ttlMs?: number;
  timeoutMs?: number;
  failureCooldownMs?: number;
  now?: () => number;
  fetchFn?: typeof fetch;
}

/** Plausible CNY->USD band; anything outside is treated as a bad payload. */
function validRate(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0.01 && n < 1 ? n : null;
}

export class ApiccFxService {
  private readonly liveEnabled: boolean;
  private readonly envRate: number;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly failureCooldownMs: number;
  private readonly now: () => number;
  private readonly fetchFn: typeof fetch;
  private lastGood: { rate: number; source: "frankfurter" | "open-er-api"; fetchedAtMs: number } | null = null;
  private inflight: Promise<FxRate> | null = null;
  private lastFailureAt: number | null = null;

  constructor(options: FxOptions = {}) {
    this.liveEnabled = options.liveEnabled ?? config.apiccFxLive;
    this.envRate = options.envRate ?? config.apiccCnyUsdRate;
    this.ttlMs = options.ttlMs ?? FX_CACHE_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? FX_TIMEOUT_MS;
    this.failureCooldownMs = options.failureCooldownMs ?? FX_FAILURE_COOLDOWN_MS;
    this.now = options.now ?? Date.now;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private envResult(): FxRate {
    return { rate: this.envRate, source: "env", fetchedAt: null, liveEnabled: this.liveEnabled };
  }

  private staleResult(): FxRate {
    // Only called when lastGood exists.
    const good = this.lastGood!;
    return {
      rate: good.rate,
      source: "stale",
      fetchedAt: new Date(good.fetchedAtMs).toISOString(),
      liveEnabled: this.liveEnabled,
    };
  }

  private async fetchJson(url: string): Promise<unknown> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchLive(): Promise<{ rate: number; source: "frankfurter" | "open-er-api" }> {
    try {
      const data = (await this.fetchJson(FX_PRIMARY_URL)) as { rates?: { USD?: unknown } };
      const rate = validRate(data?.rates?.USD);
      if (rate !== null) return { rate, source: "frankfurter" };
      throw new Error("Frankfurter response had no usable rates.USD");
    } catch (primaryError) {
      const data = (await this.fetchJson(FX_FALLBACK_URL)) as { rates?: { USD?: unknown } };
      const rate = validRate(data?.rates?.USD);
      if (rate !== null) return { rate, source: "open-er-api" };
      throw primaryError instanceof Error ? primaryError : new Error("FX fetch failed");
    }
  }

  /** Current CNY->USD rate: fresh cache, else live fetch, else stale/env. */
  async getRate(): Promise<FxRate> {
    if (!this.liveEnabled) return this.envResult();
    const now = this.now();
    if (this.lastGood && now - this.lastGood.fetchedAtMs < this.ttlMs) {
      return {
        rate: this.lastGood.rate,
        source: this.lastGood.source,
        fetchedAt: new Date(this.lastGood.fetchedAtMs).toISOString(),
        liveEnabled: true,
      };
    }
    if (this.lastFailureAt !== null && now - this.lastFailureAt < this.failureCooldownMs) {
      return this.lastGood ? this.staleResult() : this.envResult();
    }
    if (!this.inflight) {
      this.inflight = (async (): Promise<FxRate> => {
        try {
          const live = await this.fetchLive();
          this.lastGood = { ...live, fetchedAtMs: this.now() };
          this.lastFailureAt = null;
          return {
            rate: live.rate,
            source: live.source,
            fetchedAt: new Date(this.lastGood.fetchedAtMs).toISOString(),
            liveEnabled: true,
          };
        } catch (e) {
          this.lastFailureAt = this.now();
          console.warn(
            `[backend] Live CNY->USD FX fetch failed (${e instanceof Error ? e.message : "unknown error"}) — ` +
              (this.lastGood ? "serving last good rate (stale)" : "using APICC_CNY_USD_RATE env fallback"),
          );
          return this.lastGood ? this.staleResult() : this.envResult();
        } finally {
          this.inflight = null;
        }
      })();
    }
    return this.inflight;
  }
}

export const apiccFx = new ApiccFxService();
