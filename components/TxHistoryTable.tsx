"use client";
import type { Tx } from "@/lib/store";
import { fmt } from "@/lib/format";

export const TX_TYPE_LABELS: Record<string, string> = {
  topup: "Top-up", purchase: "Purchase", refund: "Refund",
  referral: "Referral", transfer: "Transfer",
};

export function txStatusBadge(status?: string) {
  const s = (status || "completed").toLowerCase();
  if (s === "completed" || s === "approved" || s === "confirmed") return <span className="badge-emerald">Completed</span>;
  if (s === "pending" || s === "awaiting_payment" || s === "submitted") return <span className="badge-amber">Pending</span>;
  if (s === "detected") return <span className="badge-indigo">Detected — confirming</span>;
  if (s === "refunded") return <span className="badge-indigo">Refunded</span>;
  if (s === "expired") return <span className="badge-slate">Expired</span>;
  if (s === "rejected" || s === "failed" || s === "cancelled") return <span className="badge-red">{s === "rejected" ? "Rejected" : s[0].toUpperCase() + s.slice(1)}</span>;
  return <span className="badge-slate">{status}</span>;
}

/** Shared TYPE / DETAIL / AMOUNT / STATUS / DATE table (Wallet + History). */
export default function TxHistoryTable({ rows }: { rows: Tx[] }) {
  return (
    <div className="scroll-slim overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <th className="px-5 py-3.5 font-semibold">Type</th>
            <th className="px-5 py-3.5 font-semibold">Detail</th>
            <th className="px-5 py-3.5 font-semibold">Amount</th>
            <th className="px-5 py-3.5 font-semibold">Status</th>
            <th className="px-5 py-3.5 font-semibold">Date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
              <td className="px-5 py-3.5"><span className={t.amount > 0 ? "badge-emerald" : t.amount < 0 ? "badge-slate" : "badge-indigo"}>{TX_TYPE_LABELS[t.type] || t.type}</span></td>
              <td className="px-5 py-3.5 font-medium text-slate-900">{t.detail || t.desc}</td>
              <td className={`px-5 py-3.5 font-display font-extrabold tabular-nums ${t.amount > 0 ? "text-emerald-600" : "text-slate-900"}`}>{t.amount > 0 ? "+" : ""}{fmt(t.amount)}</td>
              <td className="px-5 py-3.5">{txStatusBadge(t.status)}</td>
              <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">{new Date(t.date).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
