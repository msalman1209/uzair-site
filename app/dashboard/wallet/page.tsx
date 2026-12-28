"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import * as api from "@/lib/api";
import { fmt } from "@/lib/format";
import QrCode from "@/components/QrCode";
import TxHistoryTable, { txStatusBadge } from "@/components/TxHistoryTable";

const AMOUNT_CHIPS = [5, 10, 25, 50, 100];

export default function Wallet() {
  const { balance, topUp, walletHistory, topups, setNotify, backendMode, demoMode, refresh } = useStore();
  const [methods, setMethods] = useState<api.ApiTopupMethod[]>([]);
  const [methodsLoaded, setMethodsLoaded] = useState(false);
  const [methodsError, setMethodsError] = useState("");
  const [method, setMethod] = useState<api.ApiTopupMethod | null>(null);
  const [amount, setAmount] = useState("10");
  const [created, setCreated] = useState<{ id: string; address: string; methodLabel: string; asset: string; network: string; amount: number; exactAmount: string | null; autoDetect: boolean; expiresAt: number | null; status: string } | null>(null);
  const [copiedExact, setCopiedExact] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [txRef, setTxRef] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!backendMode) { setMethodsLoaded(true); return; }
    let cancelled = false;
    api.getTopupMethods()
      .then((r) => {
        if (cancelled) return;
        setMethods(r.methods);
        setMethod(r.methods.find((m) => m.available) || null);
        setMethodsLoaded(true);
      })
      .catch((e) => { if (!cancelled) { setMethodsError(e instanceof Error ? e.message : "Could not load top-up methods."); setMethodsLoaded(true); } });
    return () => { cancelled = true; };
  }, [backendMode]);

  const value = parseFloat(amount);
  const minAmount = method?.minAmount ?? 1;

  const create = async () => {
    if (!method) { setNotify("Choose an available top-up method."); return; }
    if (!value || value < minAmount) { setNotify(`Enter an amount of at least ${fmt(minAmount)} for ${method.label}.`); return; }
    setBusy(true);
    try {
      const t = await api.createTopup({ amount: value, method: method.id });
      setCreated({ id: t.id, address: t.address, methodLabel: t.methodLabel, asset: method.asset, network: method.network, amount: value, exactAmount: t.exactAmount, autoDetect: t.autoDetect, expiresAt: t.expiresAt, status: t.status });
      await refresh();
    } catch (e) {
      setNotify(e instanceof Error ? e.message : "Could not create the top-up — please try again.");
    } finally { setBusy(false); }
  };

  const submitPaid = async () => {
    if (!created) return;
    setBusy(true);
    try {
      const r = await api.submitTopup(created.id, txRef.trim());
      setNotify(r.message || "Submitted for verification — your balance will be credited after the payment is checked.");
      setCreated(null); setTxRef("");
      await refresh();
    } catch (e) {
      setNotify(e instanceof Error ? e.message : "Submit failed — please try again.");
    } finally { setBusy(false); }
  };

  const demoTopUp = async () => {
    if (!value || value < 1) { setNotify("Enter an amount of at least $1.00."); return; }
    try { await topUp(value, "Demo"); setNotify(`${fmt(value)} credited (demo mode — simulated, fake data).`); }
    catch { setNotify("Top-up failed — please try again."); }
  };


  // Auto-detect invoice: poll live status so the credit lands on screen
  // without a refresh; 1s tick drives the expiry countdown.
  useEffect(() => {
    if (!created?.autoDetect) return;
    if (["confirmed", "rejected"].includes(created.status)) return;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    const poll = setInterval(() => {
      api.getTopup(created.id)
        .then((t) => {
          setCreated((c) => (c && c.id === t.id ? { ...c, status: t.status } : c));
          if (t.status === "confirmed") {
            setNotify(`Payment detected — ${fmt(t.amount)} credited to your balance.`);
            void refresh();
          }
        })
        .catch(() => { /* transient; next poll retries */ });
    }, 5000);
    return () => { clearInterval(tick); clearInterval(poll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [created?.id, created?.autoDetect, created?.status]);

  const expiryLeft = created?.expiresAt ? Math.max(0, created.expiresAt - nowMs) : null;
  const expiryLabel = expiryLeft === null ? null
    : expiryLeft <= 0 ? "expired"
    : `${Math.floor(expiryLeft / 3600000)}h ${String(Math.floor((expiryLeft % 3600000) / 60000)).padStart(2, "0")}m ${String(Math.floor((expiryLeft % 60000) / 1000)).padStart(2, "0")}s left`;

  const pending = topups.filter((t) => !["approved", "completed", "confirmed", "rejected"].includes((t.status || "").toLowerCase()));

  return (
    <div className="space-y-6 pb-2">
      <div>
        <h1 className="page-title">Wallet</h1>
        <p className="page-sub">Top up with crypto, spend only on numbers you use. No subscription.</p>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="card relative overflow-hidden p-6 sm:p-7">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-600 to-violet-500" />
          <div className="relative">
            <div className="flex items-center justify-between">
              <p className="eyebrow">Current balance</p>
              <span className="badge-emerald"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active</span>
            </div>
            <p className="mt-3 font-display text-4xl font-extrabold tabular-nums tracking-tight text-slate-900">{fmt(balance)}</p>
            <p className="mt-2 text-sm leading-6 text-slate-500">USDT deposits are detected automatically and credited to your balance once the payment confirms on-chain.</p>
            {demoMode && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium leading-5 text-amber-800 ring-1 ring-inset ring-amber-600/20">Demo mode — fake data, top-ups are simulated.</p>}
            {!backendMode && !demoMode && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium leading-5 text-amber-800 ring-1 ring-inset ring-amber-600/20">Server unavailable — please try again in a few minutes.</p>}
          </div>
        </div>
        <div className="card p-5 sm:p-6 lg:col-span-2">
          <h2 className="section-title">Add funds</h2>
          {!backendMode && !demoMode ? (
            <p className="mt-3 text-sm leading-6 text-slate-500">Server unavailable — top-ups cannot be made right now.</p>
          ) : demoMode ? (
            <div className="mt-4">
              <p className="text-sm leading-6 text-slate-500">Demo mode — this top-up is simulated and no real payment is involved.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {AMOUNT_CHIPS.map((v) => (
                  <button key={v} onClick={() => setAmount(String(v))} className={`rounded-full border px-4 py-2 text-sm font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${amount === String(v) ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"}`}>${v}</button>
                ))}
              </div>
              <label className="label mt-4">Custom amount (USD)
                <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} className="input mt-1.5" />
              </label>
              <button onClick={demoTopUp} className="btn-primary mt-5 !py-3">Demo top-up {fmt(value || 0)} (simulated)</button>
            </div>
          ) : created ? (
            <div className="mt-4">
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="shrink-0 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center shadow-sm">
                  <QrCode value={created.address} label={`QR code for ${created.methodLabel} deposit address`} />
                  <p className="mt-2.5 text-center text-xs font-semibold text-slate-500">Scan to pay</p>
                </div>
                <div className="min-w-0 flex-1">
                  {created.autoDetect && created.exactAmount ? (
                    <div>
                      <p className="text-sm font-semibold text-slate-500">Send exactly this amount</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-display text-3xl font-extrabold tabular-nums tracking-tight text-indigo-600">{created.exactAmount} {created.asset}</span>
                        <button onClick={() => { navigator.clipboard?.writeText(created.exactAmount!); setCopiedExact(true); setTimeout(() => setCopiedExact(false), 2000); }} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700">{copiedExact ? "Copied ✓" : "Copy amount"}</button>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">You receive <strong className="text-slate-900">{fmt(created.amount)}</strong> balance. The small extra digits identify your payment — a different amount cannot be credited automatically.</p>
                      {expiryLabel && created.status !== "confirmed" && (
                        <p className="mt-1 text-sm font-semibold text-slate-700">{expiryLabel === "expired" ? "This invoice has expired — if you already paid, submit the tx hash below for manual verification." : `Pay within: ${expiryLabel}`}</p>
                      )}
                      <p className="mt-2 text-sm font-semibold">
                        {created.status === "confirmed" ? <span className="text-emerald-600">✓ Payment detected and credited.</span>
                          : created.status === "detected" ? <span className="text-indigo-600">Payment detected — waiting for blockchain confirmation…</span>
                          : created.status === "expired" ? <span className="text-slate-500">Expired — manual verification only now.</span>
                          : <span className="text-amber-600">Waiting for your payment… this page updates automatically.</span>}
                      </p>
                    </div>
                  ) : (
                    <p className="font-display text-base font-bold text-slate-900">Send exactly <span className="tabular-nums text-indigo-500">{fmt(created.amount)}</span> in {created.asset}</p>
                  )}
                  <p className="mt-1 text-sm text-slate-500">{created.methodLabel} · network: <strong className="text-slate-900">{created.network}</strong></p>
                  <div className="mt-3 flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 font-mono text-xs break-all text-slate-700">
                    <span className="min-w-0 flex-1">{created.address}</span>
                    <button onClick={() => { navigator.clipboard?.writeText(created.address); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="ml-auto shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 font-sans text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700">{copied ? "Copied ✓" : "Copy"}</button>
                  </div>
                  <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                    Send only {created.asset} on the {created.network} network to this address. Sending on the wrong network can lose the payment.
                  </p>
                  <label className="label mt-4">Transaction hash (optional)
                    <input type="text" value={txRef} onChange={(e) => setTxRef(e.target.value)} placeholder="Paste the tx hash — it is verified on-chain" className="input mt-1.5" />
                  </label>
                  <p className="mt-1.5 text-xs leading-5 text-slate-400">If you paste a transaction hash, we verify it on the blockchain (recipient, USDT amount and confirmations). Each transaction can be credited only once, on one account.</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button onClick={submitPaid} disabled={busy} className="btn-primary !py-3 disabled:opacity-50">{busy ? "Submitting…" : "I have paid"}</button>
                    <button onClick={() => { setCreated(null); setTxRef(""); }} className="btn-outline !py-3">Back</button>
                  </div>
                  <p className="mt-3 text-xs leading-5 text-slate-400">{created.autoDetect
                      ? "Credited automatically ~1 minute after the payment confirms on-chain. Wrong amount or wrong network cannot be auto-credited — submit the tx hash above and the operator will verify it manually."
                      : "Your balance is credited only after the payment is checked by the operator."}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4">
              <p className="label">Amount (USD)</p>
              <div className="flex flex-wrap gap-2">
                {AMOUNT_CHIPS.map((v) => (
                  <button key={v} onClick={() => setAmount(String(v))} className={`rounded-full border px-4 py-2 text-sm font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${amount === String(v) ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"}`}>${v}</button>
                ))}
              </div>
              <label className="label mt-4">Custom amount
                <span className="relative mt-1.5 block max-w-xs">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">$</span>
                  <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="input !pl-8 !font-semibold" />
                </span>
              </label>
              <p className="label mt-5">Payment method</p>
              {!methodsLoaded ? (
                <p className="text-sm text-slate-500">Loading methods…</p>
              ) : methodsError ? (
                <p className="input-error">{methodsError}</p>
              ) : methods.length === 0 ? (
                <p className="text-sm text-slate-500">Top-ups are not set up yet — please check back later.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {methods.map((m) => {
                    const disabled = !m.available;
                    return (
                      <button key={m.id} type="button" disabled={disabled} onClick={() => setMethod(m)}
                        className={`rounded-2xl border p-4 text-left shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${method?.id === m.id && !disabled ? "border-indigo-600 bg-slate-50 ring-2 ring-indigo-600/20" : "border-slate-200 bg-white hover:-translate-y-px hover:border-indigo-300 hover:shadow-md"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">{m.label}</span>
                          {disabled ? <span className="badge-slate">Unavailable</span> : method?.id === m.id ? <span className="badge-indigo">Selected</span> : m.autoDetect ? <span className="badge-emerald">Automatic</span> : null}
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">Min {fmt(m.minAmount)} · {m.eta}{m.network ? ` · ${m.network}` : ""}</span>
                        {disabled && m.unavailableReason && <span className="mt-1 block text-xs leading-5 text-amber-700">{m.unavailableReason}</span>}
                        {!disabled && m.note && <span className="mt-1 block text-xs leading-5 text-slate-400">{m.note}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              <button onClick={create} disabled={busy || !method} className="btn-primary mt-6 !px-5 !py-3 shadow-md disabled:opacity-50">
                {busy ? "Creating…" : method ? `Continue with ${method.label}` : "No method available"}
              </button>
            </div>
          )}
        </div>
      </div>
      {backendMode && pending.length > 0 && (
        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4"><h2 className="section-title">Pending top-ups</h2></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead><tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3 font-semibold">Method</th><th className="px-5 py-3 font-semibold">Amount</th>
                <th className="px-5 py-3 font-semibold">Status</th><th className="px-5 py-3 font-semibold">Created</th>
              </tr></thead>
              <tbody>
                {pending.map((t) => (
                  <tr key={t.id} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{t.methodLabel}</td>
                    <td className="px-5 py-3.5"><span className="font-display font-extrabold tabular-nums text-indigo-500">{fmt(t.amount)}</span>{t.exactAmount && <span className="block text-xs tabular-nums text-slate-400">send {t.exactAmount}</span>}</td>
                    <td className="px-5 py-3">{txStatusBadge(t.status)}</td>
                    <td className="px-5 py-3 text-slate-500">{new Date(t.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="section-title">Transaction history</h2>
          <span className="badge-slate">{walletHistory.length} transaction{walletHistory.length === 1 ? "" : "s"}</span>
        </div>
        {walletHistory.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-display text-lg font-bold tracking-tight text-slate-900">No transactions yet</p>
            <p className="mt-1 text-sm text-slate-500">Top up your wallet or buy a number to see history here.</p>
          </div>
        ) : <TxHistoryTable rows={walletHistory} />}
      </div>
    </div>
  );
}
