"use client";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/format";
import TxHistoryTable from "@/components/TxHistoryTable";

export default function History() {
  const { walletHistory, balance } = useStore();
  const completed = walletHistory.filter((t) => !t.status || ["completed", "approved", "confirmed"].includes(t.status.toLowerCase()));
  const spent = completed.filter((t) => t.type === "purchase").reduce((s, t) => s + Math.abs(t.amount), 0);
  const toppedUp = completed.filter((t) => t.type === "topup").reduce((s, t) => s + Math.abs(t.amount), 0);
  return (
    <div className="space-y-6 pb-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">History</h1>
          <p className="page-sub">Every wallet movement — top-ups, purchases, refunds, referral earnings and transfers.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-white px-4 py-2 text-sm font-bold text-indigo-500 shadow-sm">Balance {fmt(balance)}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { l: "Total topped up", v: fmt(toppedUp) },
          { l: "Total spent on numbers", v: fmt(spent) },
          { l: "Transactions", v: String(walletHistory.length) },
        ].map((c) => (
          <div key={c.l} className="card card-hover relative overflow-hidden p-5 sm:p-6">
            <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-600 to-violet-500" />
            <p className="eyebrow">{c.l}</p>
            <p className="mt-2.5 font-display text-[1.7rem] font-extrabold tabular-nums leading-8 tracking-tight text-slate-900">{c.v}</p>
          </div>
        ))}
      </div>
      <div className="card overflow-hidden">
        {walletHistory.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-display text-lg font-bold tracking-tight">No transactions yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-slate-500">Top up your wallet and buy a number — every movement will be listed here.</p>
            <Link href="/dashboard/wallet" className="btn-primary mt-5">Top up wallet</Link>
          </div>
        ) : <TxHistoryTable rows={walletHistory} />}
      </div>
      <p className="text-xs leading-5 text-slate-500">
        Pending top-ups appear here too and are credited after operator verification — see{" "}
        <Link href="/dashboard/wallet" className="font-semibold text-indigo-600 hover:text-indigo-700">Wallet</Link>.
      </p>
    </div>
  );
}
