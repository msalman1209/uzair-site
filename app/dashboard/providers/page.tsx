"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, approveTopup, getPendingTopups, getProvidersAdmin, rejectTopup, type ApiAdminProvider, type ApiAdminProviders, type ApiPendingTopup } from "@/lib/api";
import { fmt } from "@/lib/format";
import { useStore } from "@/lib/store";

const SESSION_KEY = "uzair-site-admin-key";

const SERVER_NAMES: Record<string, string> = {
  "all-in-one": "All in One",
  ltr1: "LTR 1 - LowRate Line",
  ltr2: "LTR 2 - Real SIM",
  str1: "STR 1 - USA Carrier 1",
  str2: "STR 2 - USA Carrier 2",
  global: "Global OTP",
  // Legacy ids, if an old mapping row still shows up:
  "real-sim": "LTR 2 - Real SIM (legacy real-sim)",
  api: "STR 2 - USA Carrier 2 (legacy api)",
  "area-code": "STR 1 - USA Carrier 1 (legacy area-code)",
};

const FX_SOURCE_LABELS: Record<string, string> = {
  frankfurter: "Frankfurter/ECB live",
  "open-er-api": "Open ER API live",
  env: "Env fallback",
  stale: "Stale last-good",
};

const PROVIDER_NAMES: Record<string, string> = {
  simulated: "Simulated (demo)",
  icksms: "icksms.com",
  apicc: "api.cc",
};

function formatBalance(provider: ApiAdminProvider) {
  if (provider.balance === null) return null;
  const amount = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(provider.balance);
  return `${amount} ${provider.balanceUnit || ""}`.trim();
}

function StatusBadge({ provider }: { provider: ApiAdminProvider }) {
  if (provider.id === "simulated") return <span className="badge-indigo">Demo</span>;
  if (!provider.configured) return <span className="badge-amber">Not configured</span>;
  if (provider.error) return <span className="badge-red">Balance check failed</span>;
  return <span className="badge-emerald">Connected</span>;
}

export default function ProvidersPage() {
  const { backendMode, ready } = useStore();
  const [adminKeyInput, setAdminKeyInput] = useState("");
  const [data, setData] = useState<ApiAdminProviders | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [pending, setPending] = useState<ApiPendingTopup[] | null>(null);
  const [pendingError, setPendingError] = useState("");
  const [actingId, setActingId] = useState("");

  const loadProviders = useCallback(async (adminKey: string, fromStoredKey = false) => {
    setLoading(true);
    setError("");
    try {
      const result = await getProvidersAdmin(adminKey);
      try {
        sessionStorage.setItem(SESSION_KEY, adminKey);
      } catch {
        /* session storage unavailable — the key simply will not persist */
      }
      setData(result);
      setAdminKeyInput("");
      // Pending top-up queue under the same admin-key gate.
      try {
        const queue = await getPendingTopups(adminKey);
        setPending(queue.pending);
        setPendingError("");
      } catch (queueError) {
        setPending(null);
        setPendingError(queueError instanceof Error ? queueError.message : "Could not load pending top-ups.");
      }
    } catch (e) {
      setData(null);
      if (e instanceof ApiError && e.status === 401) {
        if (fromStoredKey) {
          try {
            sessionStorage.removeItem(SESSION_KEY);
          } catch {
            /* ignore */
          }
        }
        setError("Invalid admin key. Enter the ADMIN_API_KEY from backend/.env.");
      } else if (e instanceof ApiError && e.status === 0) {
        setError("Backend offline — provider status unavailable");
      } else {
        setError(e instanceof Error ? e.message : "Could not load provider status.");
      }
    } finally {
      setLoading(false);
      setSessionChecked(true);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!backendMode) {
      setSessionChecked(true);
      return;
    }
    let storedKey = "";
    try {
      storedKey = sessionStorage.getItem(SESSION_KEY) || "";
    } catch {
      storedKey = "";
    }
    if (storedKey) {
      void loadProviders(storedKey, true);
    } else {
      setSessionChecked(true);
    }
  }, [backendMode, loadProviders, ready]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = adminKeyInput.trim();
    if (!key) {
      setError("Enter the admin key to view provider status.");
      return;
    }
    await loadProviders(key);
  };

  const lock = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
    setData(null);
    setPending(null);
    setPendingError("");
    setAdminKeyInput("");
    setError("");
  };

  const actOnTopup = async (id: string, action: "approve" | "reject") => {
    let storedKey = "";
    try { storedKey = sessionStorage.getItem(SESSION_KEY) || ""; } catch { storedKey = ""; }
    if (!storedKey) { lock(); return; }
    if (!confirm(action === "approve"
      ? "Approve this top-up? The user's balance will be credited."
      : "Reject this top-up? The user will not be credited.")) return;
    setActingId(id);
    try {
      if (action === "approve") await approveTopup(storedKey, id);
      else await rejectTopup(storedKey, id);
      const queue = await getPendingTopups(storedKey);
      setPending(queue.pending);
      setPendingError("");
    } catch (e) {
      setPendingError(e instanceof Error ? e.message : "Could not update that top-up.");
    } finally { setActingId(""); }
  };

  const refresh = async () => {
    let storedKey = "";
    try {
      storedKey = sessionStorage.getItem(SESSION_KEY) || "";
    } catch {
      storedKey = "";
    }
    if (!storedKey) {
      lock();
      return;
    }
    await loadProviders(storedKey, true);
  };

  return (
    <div className="space-y-6 pb-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Providers</h1>
          <p className="page-sub">Admin view of the number providers behind each server.</p>
        </div>
        {data && (
          <div className="flex gap-2">
            <button type="button" onClick={refresh} disabled={loading} className="btn-outline">
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={lock} className="btn-dark">
              Lock
            </button>
          </div>
        )}
      </div>

      {ready && !backendMode ? (
        <div className="card max-w-2xl p-5 sm:p-6">
          <h2 className="section-title">Backend offline — provider status unavailable</h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Start the backend and reload this page. Provider status is never shown from demo data.
          </p>
        </div>
      ) : !data ? (
        <form onSubmit={submit} className="card max-w-xl p-6 sm:p-8">
          <h2 className="section-title">Admin access</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Enter the <span className="font-mono font-semibold text-slate-700">ADMIN_API_KEY</span> from
            backend/.env. It is kept only in this browser session and sent only to your own backend.
          </p>
          <label className="label mt-5">
            Admin key
            <input
              type="password"
              value={adminKeyInput}
              onChange={(e) => setAdminKeyInput(e.target.value)}
              className="input mt-1.5"
              autoComplete="current-password"
              placeholder="Enter ADMIN_API_KEY"
            />
          </label>
          {error && <p className="input-error mt-4">{error}</p>}
          <button type="submit" disabled={loading || !sessionChecked} className="btn-primary mt-6 w-full !py-3 shadow-md sm:w-auto sm:!px-6">
            {loading ? "Checking…" : "Unlock providers"}
          </button>
        </form>
      ) : (
        <>
          {error && <p className="input-error">{error}</p>}

          <div className="grid items-start gap-5 lg:grid-cols-3">
            {data.providers.map((provider) => {
              const balance = formatBalance(provider);
              return (
                <section key={provider.id} className="card p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="section-title">{provider.name}</h2>
                      <p className="mt-0.5 font-mono text-xs text-slate-400">{provider.id}</p>
                    </div>
                    <StatusBadge provider={provider} />
                  </div>

                  <div className="mt-5 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Type</span>
                      <span className={provider.real ? "badge-emerald" : "badge-indigo"}>
                        {provider.real ? "Real" : "Demo"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Configured</span>
                      <span className={provider.configured ? "badge-emerald" : "badge-slate"}>
                        {provider.configured ? "Yes" : "No"}
                      </span>
                    </div>
                    {provider.real && (
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-500">Balance</span>
                        <span className="font-display text-lg font-extrabold tabular-nums text-indigo-500">
                          {balance || "—"}
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="mt-5 text-sm leading-6 text-slate-500">{provider.note}</p>

                  {provider.real && provider.baseUrl && (
                    <p className="mt-3 break-all font-mono text-xs text-slate-400">{provider.baseUrl}</p>
                  )}

                  {provider.id === "icksms" && !provider.configured && (
                    <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                      <p className="font-semibold">Next step</p>
                      <p className="mt-1">
                        Generate a key at{" "}
                        <a
                          href="https://icksms.com/app/apidoc"
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
                        >
                          https://icksms.com/app/apidoc
                        </a>
                        , then set <span className="font-mono font-semibold">ICKSMS_API_KEY</span> and{" "}
                        <span className="font-mono font-semibold">SMS_PROVIDER=icksms</span> in backend/.env
                        and restart the backend.
                      </p>
                    </div>
                  )}

                  {provider.id === "apicc" && !provider.configured && (
                    <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                      <p className="font-semibold">Next step</p>
                      <p className="mt-1">
                        Log in at{" "}
                        <a
                          href="https://api.cc/user/account/apiDocs"
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
                        >
                          api.cc
                        </a>
                        , open <span className="font-semibold">Personal Center → API Settings</span> and
                        generate/view your <span className="font-semibold">API Token</span>, then set{" "}
                        <span className="font-mono font-semibold">APICC_API_KEY</span> in backend/.env (and{" "}
                        <span className="font-mono font-semibold">SMS_PROVIDER=apicc</span> or a per-server
                        override) and restart the backend.
                      </p>
                    </div>
                  )}

                  {provider.real && provider.configured && provider.error && (
                    <p className="input-error mt-4">Balance check failed: {provider.error}</p>
                  )}
                </section>
              );
            })}
          </div>

          {data.pricing && (
            <section className="card p-5 sm:p-6" aria-label="Pricing and FX">
              <h2 className="section-title">Pricing &amp; CNY→USD FX</h2>
              <p className="mt-1 text-sm text-slate-500">
                Admin only — regular users never see the markup or the exchange rate.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="eyebrow">Markup</p>
                  <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums text-indigo-500">{data.pricing.markupPercent}%</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="eyebrow">CNY→USD rate in use</p>
                  <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums text-indigo-500">
                    {(data.pricing.apiccFx?.rate ?? data.pricing.apiccCnyUsdRate).toFixed(6)}
                  </p>
                  <p className="text-xs text-slate-400">1 CNY = {(data.pricing.apiccFx?.rate ?? data.pricing.apiccCnyUsdRate).toFixed(6)} USD</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="eyebrow">Rate source</p>
                  <p className="mt-1">
                    <span className={data.pricing.apiccFx?.source === "stale" ? "badge-amber" : data.pricing.apiccFx?.source === "env" ? "badge-slate" : "badge-emerald"}>
                      {data.pricing.apiccFx ? (FX_SOURCE_LABELS[data.pricing.apiccFx.source] ?? data.pricing.apiccFx.source) : "Env fallback"}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Live FX {data.pricing.apiccFx?.liveEnabled ? "on (APICC_FX_LIVE)" : "off — using APICC_CNY_USD_RATE"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="eyebrow">Last fetched</p>
                  <p className="mt-1.5 font-display text-base font-bold text-slate-900">
                    {data.pricing.apiccFx?.fetchedAt ? new Date(data.pricing.apiccFx.fetchedAt).toLocaleString() : "—"}
                  </p>
                  <p className="text-xs text-slate-400">
                    {data.pricing.apiccFx?.fetchedAt ? "From the live FX source above" : "No live fetch recorded"}
                  </p>
                </div>
              </div>
            </section>
          )}

          {data.walletMethods && (
            <section className="card overflow-hidden" aria-label="Wallet top-up methods">
              <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
                <h2 className="section-title">Wallet top-up methods</h2>
                <p className="mt-1 text-sm text-slate-500">
                  USDT receiving addresses from backend/.env (masked). Only USDT is offered;
                  a wrong-format address is hidden from users until fixed.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead><tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3 font-semibold">Method</th><th className="px-5 py-3 font-semibold">Address</th>
                    <th className="px-5 py-3 font-semibold">Format</th><th className="px-5 py-3 font-semibold">Auto-detect</th>
                  </tr></thead>
                  <tbody>
                    {data.walletMethods.map((m) => (
                      <tr key={m.id} className="border-b border-slate-50 last:border-0">
                        <td className="px-5 py-3.5 font-semibold text-slate-900">{m.label}<span className="block text-xs font-medium text-slate-400">{m.network}</span></td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-500">{m.addressMasked ?? "Not configured"}</td>
                        <td className="px-5 py-3">
                          {!m.configured ? <span className="badge-slate">Not set</span>
                            : m.misconfigured ? <span className="badge-red">Misconfigured</span>
                            : <span className="badge-emerald">OK</span>}
                          {m.misconfigured && m.reason && <span className="mt-1 block max-w-md text-xs font-medium text-red-600">{m.reason}</span>}
                        </td>
                        <td className="px-5 py-3">{m.autoDetect ? <span className="badge-emerald">Automatic</span> : <span className="badge-slate">Manual</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="card overflow-hidden" aria-label="Pending top-ups">
            <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
              <h2 className="section-title">Pending top-ups</h2>
              <p className="mt-1 text-sm text-slate-500">Deposits users submitted for verification. Approve only after the payment actually arrived.</p>
            </div>
            {pendingError ? (
              <p className="input-error m-5">{pendingError}</p>
            ) : pending === null ? (
              <p className="px-5 py-6 text-sm text-slate-500">Loading pending top-ups…</p>
            ) : pending.length === 0 ? (
              <div className="p-5 sm:p-6"><p className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm font-medium text-slate-500">No pending top-ups — the queue is clear.</p></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead><tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3 font-semibold">User</th><th className="px-5 py-3 font-semibold">Method</th>
                    <th className="px-5 py-3 font-semibold">Amount</th><th className="px-5 py-3 font-semibold">Tx reference</th><th className="px-5 py-3 font-semibold">Verification</th>
                    <th className="px-5 py-3 font-semibold">Created</th><th className="px-5 py-3 font-semibold">Actions</th>
                  </tr></thead>
                  <tbody>
                    {pending.map((t) => (
                      <tr key={t.id} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
                        <td className="px-5 py-3.5 font-semibold text-slate-900">{t.userEmail}</td>
                        <td className="px-5 py-3 text-slate-600">{t.methodLabel}{t.status !== "pending" && <span className="block text-xs font-semibold text-amber-600">{t.status}</span>}</td>
                        <td className="px-5 py-3.5"><span className="font-display font-extrabold tabular-nums text-indigo-500">{fmt(t.amount)}</span>{t.exactAmount && <span className="block text-xs tabular-nums text-slate-400">exact {t.exactAmount}</span>}</td>
                        <td className="max-w-40 truncate px-5 py-3 font-mono text-xs text-slate-500">{t.txHash || t.txRef || "—"}</td>
                        <td className="px-5 py-3">
                          {t.verificationStatus === "verified-match" ? <span className="badge-emerald">Verified match</span>
                            : t.verificationStatus === "verified-mismatch" ? <span className="badge-amber">Verified mismatch</span>
                            : t.verificationStatus === "already-used" ? <span className="badge-red">Already used</span>
                            : <span className="badge-slate">Unverified</span>}
                          {(t.verifiedAmount || t.verificationNote) && (
                            <span className="mt-1 block max-w-56 text-xs leading-5 text-slate-500">
                              {t.verifiedAmount && <>On-chain: {t.verifiedAmount} USDT{t.verifiedRecipientMasked ? ` to ${t.verifiedRecipientMasked}` : ""}{t.verifiedConfirmations !== null ? ` · ${t.verifiedConfirmations} confirmations` : ""}{t.verifiedTxAt ? ` · ${new Date(t.verifiedTxAt).toLocaleString()}` : ""}. </>}
                              {t.verificationNote}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-slate-500">{new Date(t.createdAt).toLocaleString()}</td>
                        <td className="px-5 py-3">
                          <span className="flex gap-2">
                            <button disabled={actingId === t.id || t.verificationStatus === "already-used"} title={t.verificationStatus === "already-used" ? "This transaction has already been used — approval is blocked" : undefined} onClick={() => void actOnTopup(t.id, "approve")} className="btn-success !px-3 !py-1.5 disabled:opacity-50">{actingId === t.id ? "…" : "Approve"}</button>
                            <button disabled={actingId === t.id} onClick={() => void actOnTopup(t.id, "reject")} className="btn-danger-outline !px-3 !py-1.5 disabled:opacity-50">Reject</button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="section-title">Server mapping</h2>
            <p className="mt-1 text-sm text-slate-500">Which provider currently serves each server.</p>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-3 pr-4 font-semibold">Server</th>
                    <th className="px-3 py-3 pr-4 font-semibold">Provider</th>
                    <th className="px-3 py-3 pr-4 font-semibold">Type</th>
                    <th className="px-3 py-3 font-semibold">Configured</th>
                  </tr>
                </thead>
                <tbody>
                  {data.servers.map((server) => (
                    <tr key={server.server} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
                      <td className="px-3 py-3.5 pr-4 font-semibold text-slate-900">
                        {SERVER_NAMES[server.server] || server.server}
                      </td>
                      <td className="px-3 py-3.5 pr-4 text-slate-600">
                        {PROVIDER_NAMES[server.provider] || server.provider}
                      </td>
                      <td className="px-3 py-3.5 pr-4">
                        <span className={server.real ? "badge-emerald" : "badge-indigo"}>
                          {server.real ? "Real" : "Demo"}
                        </span>
                      </td>
                      <td className="px-3 py-3.5">
                        <span className={server.configured ? "badge-emerald" : "badge-slate"}>
                          {server.configured ? "Configured" : "Not configured"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
