"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, getProvidersAdmin, type ApiAdminProvider, type ApiAdminProviders } from "@/lib/api";
import { useStore } from "@/lib/store";

const SESSION_KEY = "uzair-site-admin-key";

const SERVER_NAMES: Record<string, string> = {
  "real-sim": "Real Sim",
  api: "API Server",
  "area-code": "Area Code",
  global: "Global OTP",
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
    setAdminKeyInput("");
    setError("");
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
    <div className="space-y-6">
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
        <form onSubmit={submit} className="card max-w-xl p-5 sm:p-6">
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
          <button type="submit" disabled={loading || !sessionChecked} className="btn-primary mt-5 w-full sm:w-auto">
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

                  <div className="mt-5 space-y-3 text-sm">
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
                        <span className="font-display font-bold text-slate-900">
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

          <section className="card p-5 sm:p-6">
            <h2 className="section-title">Server mapping</h2>
            <p className="mt-1 text-sm text-slate-500">Which provider currently serves each server.</p>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs uppercase tracking-wider text-slate-400">
                    <th className="pb-3 pr-4 font-semibold">Server</th>
                    <th className="pb-3 pr-4 font-semibold">Provider</th>
                    <th className="pb-3 pr-4 font-semibold">Type</th>
                    <th className="pb-3 font-semibold">Configured</th>
                  </tr>
                </thead>
                <tbody>
                  {data.servers.map((server) => (
                    <tr key={server.server} className="border-b border-slate-50 last:border-0">
                      <td className="py-3.5 pr-4 font-semibold text-slate-900">
                        {SERVER_NAMES[server.server] || server.server}
                      </td>
                      <td className="py-3.5 pr-4 text-slate-600">
                        {PROVIDER_NAMES[server.provider] || server.provider}
                      </td>
                      <td className="py-3.5 pr-4">
                        <span className={server.real ? "badge-emerald" : "badge-indigo"}>
                          {server.real ? "Real" : "Demo"}
                        </span>
                      </td>
                      <td className="py-3.5">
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
