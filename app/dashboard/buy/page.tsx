"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore, type Activation, type BuyInput } from "@/lib/store";
import {
  ApiError, checkSpecificNumber, getCatalog, getPrefixes,
  type ApiCatalog, type ApiCatalogOffer, type ApiPrefixes, type CheckSpecificResult,
} from "@/lib/api";
import { demoCatalog, demoCheckSpecific, demoPrefixes } from "@/lib/demoCatalog";
import { dialCodeForCountry, flagForCountry, fmt } from "@/lib/format";
import { SERVERS, normalizeServerId, serverById, type ServerId } from "@/lib/servers";

const RENDER_LIMIT = 120;
/** Short tab labels so all six servers fit one compact row; full name in tooltip + note line. */
const SERVER_SHORT_NAME: Record<string, string> = {
  "all-in-one": "All in One",
  ltr1: "LTR 1",
  ltr2: "LTR 2",
  str1: "STR 1",
  str2: "STR 2",
  global: "Global OTP",
};
const round2 = (n: number) => Math.round(n * 100) / 100;

const US_STATES: [string, string][] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"],
  ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"],
  ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"],
  ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"],
  ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"],
  ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"],
  ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"],
  ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"],
  ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"],
  ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
];

const offerKey = (o: ApiCatalogOffer) =>
  o.offerId || `${o.serverId}|${o.serviceId}|${o.countryCode}|${o.cardType ?? ""}|${o.durationLabel ?? ""}|${o.operatorLabel ?? ""}`;

const isPhysical = (o: ApiCatalogOffer) =>
  o.serverId === "ltr1" || /physical|non-?voip|real/i.test(o.numberType ?? "");

/** Carrier chip label for an All in One offer, derived from the real
 *  offer fields — never invented when the offer carries no carrier. */
function carrierChip(o: ApiCatalogOffer): string {
  if (o.carrierLabel) return o.carrierLabel;
  if (o.countryCode === "US") return isPhysical(o) ? "USA (Non-VoIP)" : "USA (Virtual)";
  if (o.countryCode === "CA") return "Canada";
  if (o.countryCode === "GB") return "UK";
  if (o.countryCode === "ID") return "Indonesia";
  if (o.countryCode === "AU") return "Australia";
  return o.countryName;
}
const CARRIER_ORDER = ["USA (Non-VoIP)", "USA (Virtual)", "Canada", "UK", "Indonesia", "Australia"];
const cardTypeLabel = (v: string) =>
  v === "first-time" ? "First-time" : v === "renewal" ? "Renewal" : v.replace(/[-_]/g, " ");

function Bookmark({ active, onToggle, label }: { active: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={active ? `Remove ${label} from favourites` : `Bookmark ${label}`}
      aria-pressed={active}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      className={`shrink-0 rounded-xl p-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${active ? "bg-amber-50 text-amber-500 ring-1 ring-inset ring-amber-500/30" : "text-slate-400 hover:bg-amber-50 hover:text-amber-500"}`}
    >
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M17.593 3.75c.386 0 .768.098 1.107.285l.77.426c.339.187.62.468.806.807l.426.77a2.25 2.25 0 01.285 1.107v10.606a2.25 2.25 0 01-2.25 2.25H6.266a2.25 2.25 0 01-2.25-2.25V6.144a2.25 2.25 0 01.285-1.107l.426-.77c.187-.339.468-.62.807-.806l.77-.426a2.25 2.25 0 011.107-.285h9.182z" transform="translate(-1.5 0) scale(0.92)" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3.75h10.5a.75.75 0 01.75.75v15.75l-6-3.75-6 3.75V4.5a.75.75 0 01.75-.75z" />
      </svg>
    </button>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 ${active ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"}`}
    >
      {children}
    </button>
  );
}

function QuantityStepper({ value, onChange, max = 20, label = "Quantity" }: {
  value: number; onChange: (n: number) => void; max?: number; label?: string;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(1, Math.floor(Number.isFinite(n) ? n : 1)));
  return (
    <div>
      <p className="label">{label} <span className="font-normal text-slate-400">(1–{max})</span></p>
      <div className="mt-1.5 inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-slate-50 p-1 shadow-sm">
        <button type="button" aria-label="Decrease quantity" onClick={() => onChange(clamp(value - 1))} className="btn-outline !rounded-xl !px-3.5 !py-2 !text-base">−</button>
        <input
          type="number" min={1} max={max} value={value} aria-label={label}
          onChange={(e) => onChange(clamp(parseInt(e.target.value, 10)))}
          className="input w-16 !border-transparent text-center font-bold tabular-nums shadow-none"
        />
        <button type="button" aria-label="Increase quantity" onClick={() => onChange(clamp(value + 1))} className="btn-outline !rounded-xl !px-3.5 !py-2 !text-base">+</button>
      </div>
    </div>
  );
}

/** Area-code picker backed by GET /api/catalog/prefixes (demo prefixes in
 *  explicit demo mode). Search by area code, city, state or ZIP prefix. */
function PrefixPicker({ serverId, offer, demoMode, backendMode, selected, onChange }: {
  serverId: string;
  offer: ApiCatalogOffer | null;
  demoMode: boolean;
  backendMode: boolean;
  selected: string[];
  onChange: (codes: string[]) => void;
}) {
  const [data, setData] = useState<ApiPrefixes | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const offerId = offer ? offerKey(offer) : "";
  const countryCode = offer?.countryCode;

  useEffect(() => {
    if (!offer) { setData(null); return; }
    if (demoMode) { setData(demoPrefixes(countryCode)); return; }
    if (!backendMode) {
      setData({ supported: false, note: "Area-code stock is unavailable while the server is offline.", prefixes: [] });
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      getPrefixes({ serverId, offerId: offer.offerId || undefined, serviceId: offer.serviceId, countryCode })
        .then((d) => { if (!cancelled) setData(d); })
        .catch(() => {
          if (!cancelled) setData({ supported: false, note: "Area-code stock could not be loaded — you can still buy without an area-code preference.", prefixes: [] });
        })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverId, offerId, countryCode, demoMode, backendMode]);

  const q = query.trim().toLowerCase();
  const prefixes = (data?.prefixes ?? []).filter((p) =>
    !q ||
    p.prefix.includes(q) || p.areaCode.includes(q) ||
    (p.city ?? "").toLowerCase().includes(q) ||
    (p.state ?? "").toLowerCase().includes(q) ||
    p.zipPrefixes.some((z) => z.includes(q)),
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">Area codes <span className="font-normal text-slate-400">(optional preference, subject to stock)</span></p>
        {selected.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="text-xs font-semibold text-indigo-600 hover:text-indigo-700">Clear ({selected.length})</button>
        )}
      </div>
      <input
        value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Search area code, city, state or ZIP…"
        className="input mt-3" aria-label="Search area codes"
      />
      {loading && <p className="mt-3 text-sm text-slate-500">Loading area-code stock…</p>}
      {!loading && data && !data.supported && (
        <p className="mt-3 text-sm text-amber-700">{data.note || "Area-code selection is not supported for this offer."}</p>
      )}
      {!loading && data?.supported && (
        <>
          <div className="scroll-slim mt-3 flex max-h-36 flex-wrap gap-2 overflow-y-auto pr-1">
            {prefixes.slice(0, 80).map((p) => {
              const active = selected.includes(p.areaCode);
              return (
                <button
                  key={`${p.prefix}-${p.areaCode}`}
                  type="button" aria-pressed={active}
                  onClick={() => onChange(active ? selected.filter((c) => c !== p.areaCode) : [...selected, p.areaCode])}
                  className={`rounded-xl border px-3 py-2 text-left text-xs shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${active ? "border-indigo-600 bg-slate-50 ring-2 ring-indigo-600/20" : "border-slate-200 bg-white hover:border-indigo-300"}`}
                >
                  <span className="font-mono font-bold text-slate-900">{p.areaCode}</span>
                  {(p.city || p.state) && <span className="text-slate-500"> | {[p.city, p.state].filter(Boolean).join(" | ")}</span>}
                  <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 font-semibold tabular-nums text-emerald-700 ring-1 ring-inset ring-emerald-600/15">{p.stock !== null ? p.stock.toLocaleString() : "—"}</span>
                </button>
              );
            })}
            {prefixes.length === 0 && <p className="text-sm text-slate-500">No area codes match “{query}”.</p>}
          </div>
          {prefixes.length > 80 && <p className="mt-2 text-xs text-slate-400">Showing first 80 — search to narrow.</p>}
          {data.note && <p className="mt-2 text-xs text-slate-400">{data.note}</p>}
        </>
      )}
    </div>
  );
}

/** Your Numbers as a right-side slide-in drawer (Muhammad's request):
 *  not shown on the page; opens automatically after a buy, or via the
 *  header "Your Numbers" button. Same content/actions as the old panel. */
function YourNumbersDrawer({ open, onClose, activations, refresh, demoMode }: {
  open: boolean;
  onClose: () => void;
  activations: Activation[];
  refresh: () => Promise<void>;
  demoMode: boolean;
}) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const received = activations.filter((a) => a.status === "received").length;
  const waiting = activations.filter((a) => a.status === "listening").length;
  const q = query.trim().toLowerCase();
  const shown = activations.filter((a) =>
    !q || a.number.toLowerCase().includes(q) || a.service.toLowerCase().includes(q) ||
    (a.code ?? "").includes(q) || a.serverName.toLowerCase().includes(q),
  );
  const copy = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(() => setCopied(label)).catch(() => setCopied(label));
    setTimeout(() => setCopied(""), 2000);
  };
  const statusBadge = (a: Activation) =>
    a.status === "received" ? <span className="badge-emerald">Received</span>
    : a.status === "listening" ? <span className="badge-amber"><span className="live-dot h-1.5 w-1.5 rounded-full bg-amber-500" /> Waiting</span>
    : a.refunded ? <span className="badge-indigo">Refunded</span>
    : a.status === "cancelled" ? <span className="badge-red">Cancelled</span>
    : <span className="badge-slate">Expired</span>;

  // Esc to close, body scroll lock, focus the close button on open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] transition-opacity duration-300 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />
      <aside
        role="dialog" aria-modal="true" aria-label="Your numbers" aria-hidden={!open}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col bg-white shadow-2xl transition-transform duration-300 ease-out ${open ? "translate-x-0" : "pointer-events-none translate-x-full"}`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="section-title break-words">Your Numbers</h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500">
              {received} received · {waiting} waiting{demoMode ? " · demo data" : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button" disabled={refreshing}
              onClick={async () => { setRefreshing(true); try { await refresh(); } finally { setRefreshing(false); } }}
              className="btn-outline !px-3 !py-2 disabled:opacity-60"
            >
              <svg className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <button
              ref={closeRef} type="button" onClick={onClose} aria-label="Close your numbers"
              className="btn-outline !px-2.5 !py-2"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        </div>

        <div className="border-b border-slate-100 px-5 py-3">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your numbers…" className="input" aria-label="Search your numbers" />
          {copied && <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20">Copied: {copied}</p>}
        </div>

        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {activations.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
              <p className="text-sm font-semibold text-slate-900">No numbers yet</p>
              <p className="mt-1 text-sm text-slate-500">Buy a number and it will appear here, listening for its SMS code.</p>
            </div>
          ) : shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No numbers match “{query}”.</p>
          ) : (
            <ul className="space-y-2.5">
              {shown.map((a) => (
                <li key={a.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-all font-mono text-[15px] font-bold text-slate-900">{a.number}</span>
                    <span className="shrink-0">{statusBadge(a)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{a.service}</span>
                    <span>{a.serverName || serverById(a.server).name}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    {a.code ? (
                      <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-mono text-base font-extrabold tracking-[0.2em] text-emerald-600 ring-1 ring-inset ring-emerald-600/20">{a.code}</span>
                    ) : a.status === "listening" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600">
                        <span className="live-dot h-1.5 w-1.5 rounded-full bg-amber-500" /> Listening for SMS…
                      </span>
                    ) : (
                      <span className="font-mono text-sm text-slate-400">—</span>
                    )}
                    <span className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => copy(a.number, a.number)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700">Copy number</button>
                      {a.code && <button type="button" onClick={() => copy(a.code!, a.code!)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700">Copy code</button>}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3.5 text-sm">
          <span className="text-slate-400">Showing {shown.length} of {activations.length}</span>
          <Link href="/dashboard/numbers" className="font-semibold text-indigo-600 hover:text-indigo-700">My Numbers →</Link>
        </div>
      </aside>
    </>
  );
}

function BuyInner() {
  const { user, balance, buy, setNotify, backendMode, demoMode, offline, activations, refresh } = useStore();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [server, setServer] = useState<ServerId>(() => normalizeServerId(searchParams.get("server")));
  const srv = serverById(server);

  const [catalog, setCatalog] = useState<ApiCatalog | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [infoExpandedFor, setInfoExpandedFor] = useState<ServerId | null>(null);
  const [favourites, setFavourites] = useState<Set<string>>(new Set());
  const [selectedOfferId, setSelectedOfferId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [validity, setValidity] = useState("random");
  const [carrier, setCarrier] = useState("All");
  const [cardType, setCardType] = useState("");
  const [areaCodes, setAreaCodes] = useState<string[]>([]);
  const [allMode, setAllMode] = useState<"single" | "combo">("single");
  const [comboIds, setComboIds] = useState<string[]>([]);
  const [stateCode, setStateCode] = useState("");
  const [customAreaInput, setCustomAreaInput] = useState("");
  const [orderType, setOrderType] = useState<"single" | "multiple" | "specific">("single");
  const [multipleIds, setMultipleIds] = useState<string[]>([]);
  const [groupServiceId, setGroupServiceId] = useState(""); // LTR 2 + Global service-first
  const [globalCountry, setGlobalCountry] = useState("");
  const [operator, setOperator] = useState("");
  const [specificPhone, setSpecificPhone] = useState("");
  const [specificServiceId, setSpecificServiceId] = useState("");
  const [specificResult, setSpecificResult] = useState<CheckSpecificResult | null>(null);
  const [specificError, setSpecificError] = useState("");
  const [checkingSpecific, setCheckingSpecific] = useState(false);
  const [areaPreference, setAreaPreference] = useState("");
  const [buying, setBuying] = useState(false);
  const [numbersOpen, setNumbersOpen] = useState(false);
  const [codeArrived, setCodeArrived] = useState(false);
  const waitingCount = activations.filter((a) => a.status === "listening").length;
  const receivedCount = activations.filter((a) => a.status === "received").length;
  const prevReceivedRef = useRef<number | null>(null);
  // Pulse the header button when a code lands while the drawer is closed.
  useEffect(() => {
    if (prevReceivedRef.current !== null && receivedCount > prevReceivedRef.current && !numbersOpen) {
      setCodeArrived(true);
    }
    prevReceivedRef.current = receivedCount;
  }, [receivedCount, numbersOpen]);
  const openNumbers = useCallback(() => { setCodeArrived(false); setNumbersOpen(true); }, []);
  const [priceChangedMsg, setPriceChangedMsg] = useState("");
  // After a 409 price_changed, the server-quoted total the user has
  // reviewed; buying again with the same selection uses exactly it.
  const [reviewedTotal, setReviewedTotal] = useState<{ signature: string; total: number } | null>(null);
  const firstServerSync = useRef(true);

  // Sidebar links land here with ?server= — keep the page in sync.
  useEffect(() => {
    const fromQuery = normalizeServerId(searchParams.get("server"));
    setServer((prev) => (prev === fromQuery ? prev : fromQuery));
  }, [searchParams]);

  const selectServer = (id: ServerId) => {
    setServer(id);
    router.replace(`/dashboard/buy?server=${id}`, { scroll: false });
  };

  // Reset per-server selections whenever the server changes.
  useEffect(() => {
    if (firstServerSync.current) { firstServerSync.current = false; }
    setQuery(""); setSelectedOfferId(""); setQuantity(1); setValidity("random");
    setCarrier("All"); setCardType(""); setAreaCodes([]); setAllMode("single");
    setComboIds([]); setStateCode(""); setCustomAreaInput(""); setOrderType("single");
    setMultipleIds([]); setGroupServiceId(""); setGlobalCountry(""); setOperator("");
    setSpecificResult(null); setSpecificError(""); setAreaPreference(""); setPriceChangedMsg("");
  }, [server]);

  // Global-search preselection: ?service=&offer=&country=&q= land here
  // with that service/offer chosen (declared after the per-server reset
  // so it wins on navigation).
  useEffect(() => {
    const service = searchParams.get("service");
    const offer = searchParams.get("offer");
    const country = searchParams.get("country");
    const q = searchParams.get("q");
    if (!service && !offer && !country && !q) return;
    if (q) setQuery(q);
    if (service) { setGroupServiceId(service); setSpecificServiceId(service); }
    if (country) setGlobalCountry(country);
    if (offer) setSelectedOfferId(offer);
  }, [searchParams]);

  const refreshCatalog = useCallback(async () => {
    if (demoMode) { setCatalog(demoCatalog()); setCatalogFailed(false); return; }
    if (!backendMode) { setCatalog(null); setCatalogFailed(false); return; }
    try {
      setCatalog(await getCatalog());
      setCatalogFailed(false);
    } catch {
      setCatalog(null);
      setCatalogFailed(true);
    }
  }, [backendMode, demoMode]);

  useEffect(() => { void refreshCatalog(); }, [refreshCatalog]);

  // Favourites persist per user email.
  const favKey = user?.email ? `uzair-fav-services:${user.email}` : null;
  useEffect(() => {
    if (!favKey) { setFavourites(new Set()); return; }
    try {
      const raw = localStorage.getItem(favKey);
      setFavourites(new Set(raw ? (JSON.parse(raw) as string[]) : []));
    } catch { setFavourites(new Set()); }
  }, [favKey]);
  const toggleFavourite = (serviceId: string) => {
    setFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(serviceId)) next.delete(serviceId); else next.add(serviceId);
      if (favKey) { try { localStorage.setItem(favKey, JSON.stringify([...next])); } catch { /* storage unavailable */ } }
      return next;
    });
  };

  const catalogServers = useMemo(() => catalog?.catalog?.servers ?? {}, [catalog]);
  const offersFor = useCallback((id: ServerId): ApiCatalogOffer[] => {
    const entry = catalogServers[id];
    if (entry?.offers?.length) return entry.offers;
    if (id === "all-in-one") {
      // Honest fallback: combine the real underlying offers client-side.
      return (["ltr1", "ltr2", "str1", "str2", "global"] as ServerId[])
        .flatMap((s) => catalogServers[s]?.offers ?? []);
    }
    return entry?.offers ?? [];
  }, [catalogServers]);

  const offers = useMemo(() => offersFor(server), [offersFor, server]);
  const entry = catalogServers[server];
  const capabilities = entry?.capabilities;
  const cap = (name: string): boolean => {
    if (!capabilities) return true; // older backend: Phase 1 defaults
    switch (name) {
      case "combo": return capabilities.combo !== false;
      case "multiple": return !capabilities.orderTypes || capabilities.orderTypes.includes("multiple");
      case "specific": return !capabilities.orderTypes || capabilities.orderTypes.includes("specific");
      case "validity": return !capabilities.validityOptions || capabilities.validityOptions.length > 1;
      case "cardType": return !capabilities.cardTypes || capabilities.cardTypes.length > 0;
      case "areaCodes":
      case "prefixes": return capabilities.areaCodePicker !== false;
      case "state": return capabilities.targeting !== false;
      case "operator": return capabilities.operatorPicker !== false;
      default: return true;
    }
  };
  const pricesLoading = !demoMode && !offline && (!backendMode || (!catalog && !catalogFailed));
  const serverUnavailable = !pricesLoading && (!!catalogFailed || offline || (catalog !== null && offers.length === 0));

  const matchesSearch = useCallback((o: ApiCatalogOffer) => {
    const q = query.trim().toLowerCase();
    if (favOnly && !favourites.has(o.serviceId)) return false;
    if (!q) return true;
    return o.serviceName.toLowerCase().includes(q) || o.serviceId.toLowerCase().includes(q) ||
      o.countryName.toLowerCase().includes(q) || (o.serverName ?? "").toLowerCase().includes(q);
  }, [query, favOnly, favourites]);

  // ---- Per-server derived lists ----
  const carrierChips = useMemo(() => {
    if (server !== "all-in-one") return [];
    const present = [...new Set(offers.map(carrierChip))];
    return present.sort((a, b) => {
      const ia = CARRIER_ORDER.indexOf(a), ib = CARRIER_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
  }, [server, offers]);

  const cardTypes = useMemo(
    () => [...new Set(offers.map((o) => o.cardType).filter(Boolean) as string[])],
    [offers],
  );

  const comboOffers = useMemo(() => {
    if (server !== "all-in-one") return [];
    const physical = offers.filter(isPhysical);
    return (physical.length ? physical : offersFor("ltr1").filter(isPhysical)).filter(matchesSearch);
  }, [server, offers, offersFor, matchesSearch]);

  const listOffers = useMemo(() => {
    let list = offers.filter(matchesSearch);
    if (server === "all-in-one" && allMode === "single") {
      if (carrier !== "All") list = list.filter((o) => carrierChip(o) === carrier);
      if (cardType) list = list.filter((o) => o.cardType === cardType);
    }
    return list;
  }, [offers, matchesSearch, server, allMode, carrier, cardType]);

  // LTR 2 / Global: service groups.
  const serviceGroups = useMemo(() => {
    const map = new Map<string, { serviceId: string; serviceName: string; offers: ApiCatalogOffer[] }>();
    for (const o of offers) {
      const g = map.get(o.serviceId) ?? { serviceId: o.serviceId, serviceName: o.serviceName, offers: [] };
      g.offers.push(o);
      map.set(o.serviceId, g);
    }
    const q = query.trim().toLowerCase();
    return [...map.values()].filter((g) =>
      (!favOnly || favourites.has(g.serviceId)) &&
      (!q || g.serviceName.toLowerCase().includes(q) || g.serviceId.toLowerCase().includes(q)),
    );
  }, [offers, query, favOnly, favourites]);

  const activeGroup = serviceGroups.find((g) => g.serviceId === groupServiceId) ?? serviceGroups[0] ?? null;

  // Global: countries + operators for the chosen service.
  const globalCountries = useMemo(() => {
    if (server !== "global" || !activeGroup) return [];
    const map = new Map<string, { code: string; name: string; offers: ApiCatalogOffer[] }>();
    for (const o of activeGroup.offers) {
      const c = map.get(o.countryCode) ?? { code: o.countryCode, name: o.countryName, offers: [] };
      c.offers.push(o);
      map.set(o.countryCode, c);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [server, activeGroup]);
  const activeCountry = globalCountries.find((c) => c.code === globalCountry)
    ?? globalCountries.find((c) => c.code === "US") ?? globalCountries[0] ?? null;
  const operatorOptions = useMemo(
    () => [...new Set((activeCountry?.offers ?? []).map((o) => o.operatorLabel).filter(Boolean) as string[])],
    [activeCountry],
  );

  // Effective single offer per server/mode.
  const effectiveOffer: ApiCatalogOffer | null = useMemo(() => {
    if (server === "ltr2") {
      if (!activeGroup) return null;
      const tiers = [...activeGroup.offers].sort((a, b) => (a.minDays ?? 0) - (b.minDays ?? 0) || a.price - b.price);
      return tiers.find((o) => offerKey(o) === selectedOfferId) ?? tiers[0] ?? null;
    }
    if (server === "global") {
      if (!activeCountry) return null;
      const pool = operator ? activeCountry.offers.filter((o) => o.operatorLabel === operator) : activeCountry.offers;
      return [...pool].sort((a, b) => a.price - b.price)[0] ?? null;
    }
    return listOffers.find((o) => offerKey(o) === selectedOfferId) ?? listOffers[0] ?? null;
  }, [server, activeGroup, activeCountry, operator, listOffers, selectedOfferId]);

  const comboBundle = useMemo(
    () => comboIds.map((id) => offers.find((o) => offerKey(o) === id) ?? offersFor("ltr1").find((o) => offerKey(o) === id)).filter(Boolean) as ApiCatalogOffer[],
    [comboIds, offers, offersFor],
  );
  const multipleBundle = useMemo(
    () => multipleIds.map((id) => offers.find((o) => offerKey(o) === id)).filter(Boolean) as ApiCatalogOffer[],
    [multipleIds, offers],
  );

  const customAreaCodes = useMemo(() => {
    const tokens = customAreaInput.split(/[^0-9]+/).filter(Boolean);
    return { valid: [...new Set(tokens.filter((t) => /^\d{3}$/.test(t)))], invalid: tokens.filter((t) => !/^\d{3}$/.test(t)) };
  }, [customAreaInput]);

  // ---- Price math (mirrors backend quote: surcharges are additive
  // percent points on the unit price — validity +10% on LTR 1 offers,
  // state +20%, area-code targeting +20% on STR offers — unit rounded
  // to cents, then × quantity; combo = sum, multiple = sum × qty) ----
  const isCombo = server === "all-in-one" && allMode === "combo";
  const isMultiple = server === "str2" && orderType === "multiple";
  const isSpecific = server === "str2" && orderType === "specific";
  const validityApplies =
    validity !== "random" && cap("validity") && effectiveOffer?.serverId === "ltr1";
  const stateApplies = server === "str1" && !!stateCode && cap("state");
  const areaSurchargeApplies =
    (server === "str1" && customAreaCodes.valid.length > 0 && cap("areaCodes")) ||
    (server === "str2" && orderType === "single" && !!areaPreference) ||
    (server === "all-in-one" && areaCodes.length > 0 &&
      (effectiveOffer?.serverId === "str1" || effectiveOffer?.serverId === "str2"));

  const breakdown: { label: string; amount: number }[] = [];
  let computedTotal = 0;
  let unitPrice: number | null = null;
  if (isCombo) {
    computedTotal = round2(comboBundle.reduce((s, o) => s + o.price, 0));
    comboBundle.forEach((o) => breakdown.push({ label: o.serviceName, amount: o.price }));
  } else if (isMultiple) {
    const sum = multipleBundle.reduce((s, o) => s + o.price, 0);
    computedTotal = round2(sum * quantity);
    breakdown.push({ label: `${multipleBundle.length} service${multipleBundle.length === 1 ? "" : "s"} × ${quantity} each`, amount: computedTotal });
  } else if (!isSpecific && effectiveOffer) {
    unitPrice = effectiveOffer.price;
    const surchargePercent =
      (validityApplies ? 10 : 0) + (stateApplies ? 20 : 0) + (areaSurchargeApplies ? 20 : 0);
    breakdown.push({ label: `${fmt(unitPrice)} × ${quantity}`, amount: round2(unitPrice * quantity) });
    if (validityApplies) breakdown.push({ label: "Longer validity +10%", amount: round2(unitPrice * quantity * 0.1) });
    if (stateApplies) breakdown.push({ label: `State (${stateCode}) +20%`, amount: round2(unitPrice * quantity * 0.2) });
    if (areaSurchargeApplies) breakdown.push({ label: "Area-code targeting +20%", amount: round2(unitPrice * quantity * 0.2) });
    computedTotal = round2(round2(unitPrice * (1 + surchargePercent / 100)) * quantity);
  }

  const selectionSignature = JSON.stringify({
    server, allMode, orderType, quantity, validity, stateCode, areaPreference,
    areaCodes, custom: customAreaCodes.valid,
    offer: effectiveOffer ? offerKey(effectiveOffer) : "",
    combo: comboIds, multiple: multipleIds, computedTotal,
  });
  const total = reviewedTotal && reviewedTotal.signature === selectionSignature
    ? reviewedTotal.total
    : computedTotal;

  const multipleCapExceeded = isMultiple && multipleBundle.length * quantity > 20;
  const insufficient = total > 0 && balance < total;
  const canBuy = !buying && !pricesLoading && !serverUnavailable && !isSpecific && total > 0 &&
    !insufficient && !multipleCapExceeded &&
    (isCombo ? comboBundle.length >= 2 : isMultiple ? multipleBundle.length >= 2 : !!effectiveOffer) &&
    !(server === "str1" && customAreaCodes.invalid.length > 0) &&
    !(isCombo && !cap("combo")) && !(isMultiple && !cap("multiple")) &&
    !(server === "global" && operator && !cap("operator"));

  const doBuy = async () => {
    if (!canBuy) return;
    setBuying(true);
    setPriceChangedMsg("");
    const bundleOf = (list: ApiCatalogOffer[]) => list.map((o) => ({
      serviceId: o.serviceId, serviceName: o.serviceName, price: o.price,
      countryCode: o.countryCode, countryName: o.countryName,
    }));
    let input: BuyInput;
    if (isCombo) {
      const first = comboBundle[0];
      input = {
        serverId: server, offerId: first.offerId, serviceId: first.serviceId, countryCode: first.countryCode,
        quantity: 1, orderType: "combo",
        comboServiceIds: comboBundle.map((o) => o.serviceId),
        expectedTotal: total, service: first.serviceName, countryName: first.countryName,
        serverName: srv.name, refundable: srv.refundable, bundle: bundleOf(comboBundle),
      };
    } else if (isMultiple) {
      const first = multipleBundle[0];
      input = {
        serverId: server, offerId: first.offerId, serviceId: first.serviceId, countryCode: first.countryCode,
        quantity, orderType: "multiple",
        serviceIds: multipleBundle.map((o) => o.serviceId),
        expectedTotal: total, service: first.serviceName, countryName: first.countryName,
        serverName: srv.name, refundable: srv.refundable, bundle: bundleOf(multipleBundle),
      };
    } else {
      const o = effectiveOffer!;
      input = {
        serverId: server, offerId: o.offerId, serviceId: o.serviceId, countryCode: o.countryCode,
        quantity, orderType: "single",
        cardType: server === "all-in-one" && o.cardType && cap("cardType") ? o.cardType : undefined,
        validity: server === "all-in-one" || server === "ltr1"
          ? (cap("validity") && o.serverId === "ltr1" ? validity : "random")
          : undefined,
        areaCodes:
          server === "all-in-one" || server === "ltr1" ? areaCodes
          : server === "str1" ? customAreaCodes.valid
          : server === "str2" && areaPreference ? [areaPreference]
          : undefined,
        state: server === "str1" && stateCode ? stateCode : undefined,
        expectedTotal: total, service: o.serviceName, countryName: o.countryName,
        serverName: srv.name, unitPrice: round2(total / quantity), refundable: srv.refundable,
      };
    }
    try {
      const result = await buy(input);
      if (!result) { setNotify("Insufficient balance — please top up first."); return; }
      const partial = result.partialFailure || result.fulfilledQuantity < result.requestedQuantity;
      setNotify(
        partial
          ? `Partially fulfilled: ${result.fulfilledQuantity} of ${result.requestedQuantity} numbers bought for ${fmt(result.chargedTotal)}. The rest could not be fulfilled — check Your Numbers.`
          : `${result.fulfilledQuantity} number${result.fulfilledQuantity === 1 ? "" : "s"} bought for ${fmt(result.chargedTotal)} — listening for SMS in Your Numbers.`,
      );
      openNumbers();
      void refreshCatalog();
    } catch (e) {
      if (e instanceof ApiError && (e.code === "price_changed" || e.status === 409)) {
        const msg = e.currentTotal !== null
          ? `Price changed to ${fmt(e.currentTotal)} — review and buy again. Prices have been refreshed; you were not charged.`
          : "Price changed — review the updated total and buy again. Prices have been refreshed; you were not charged.";
        setPriceChangedMsg(msg);
        setNotify(msg);
        if (e.currentTotal !== null) {
          setReviewedTotal({ signature: selectionSignature, total: e.currentTotal });
        }
        void refreshCatalog();
      } else {
        setNotify(e instanceof Error && e.message ? e.message : "Could not buy the number — please try again.");
      }
    } finally {
      setBuying(false);
    }
  };

  const doCheckSpecific = async () => {
    const digits = specificPhone.replace(/\D/g, "");
    if (digits.length < 10) { setSpecificError("Enter the full phone number including area code."); return; }
    setCheckingSpecific(true);
    setSpecificError("");
    setSpecificResult(null);
    const svcOffer = offers.find((o) => o.serviceId === specificServiceId) ?? effectiveOffer;
    try {
      if (demoMode) {
        setSpecificResult(demoCheckSpecific(specificPhone));
      } else if (!backendMode) {
        setSpecificError("Specific-number check is unavailable while the server is offline.");
      } else {
        setSpecificResult(await checkSpecificNumber({
          serverId: server, phoneNumber: specificPhone,
          serviceId: svcOffer?.serviceId, offerId: svcOffer?.offerId, countryCode: svcOffer?.countryCode ?? "US",
        }));
      }
    } catch (e) {
      setSpecificError(e instanceof Error && e.message ? e.message : "The check could not be completed — please try again.");
    } finally {
      setCheckingSpecific(false);
    }
  };

  const switchToSingleWithArea = () => {
    const digits = specificPhone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    const area = specificResult?.areaCode || (digits.length >= 3 ? digits.slice(0, 3) : "");
    setOrderType("single");
    if (area) setAreaPreference(area);
    const svcOffer = offers.find((o) => o.serviceId === specificServiceId);
    if (svcOffer) setSelectedOfferId(offerKey(svcOffer));
    setNotify(area
      ? `Switched to Single with area-code preference ${area}. The exact number cannot be guaranteed — availability depends on stock.`
      : "Switched to Single. The exact number cannot be guaranteed — availability depends on stock.");
  };

  // ---- Render helpers ----
  const serverCardMeta = (id: ServerId) => {
    const e = catalogServers[id];
    const list = offersFor(id);
    if (pricesLoading) return "Loading live catalog…";
    if (!list.length) return "Catalog unavailable";
    const services = e?.serviceCount ?? new Set(list.map((o) => o.serviceId)).size;
    const min = Math.min(...list.map((o) => o.price));
    return `${services.toLocaleString()} services · from ${fmt(min)}`;
  };

  const renderOfferRows = (list: ApiCatalogOffer[], opts: {
    selectedIds: string[];
    onSelect: (o: ApiCatalogOffer) => void;
    showServerBadge?: boolean;
  }) => (
    <div className="relative">
      <div className="scroll-slim grid max-h-[24rem] grid-cols-1 gap-1.5 overflow-y-auto pb-1 pr-1 sm:grid-cols-2 xl:grid-cols-3">
        {list.slice(0, RENDER_LIMIT).map((o) => {
          const selected = opts.selectedIds.includes(offerKey(o));
          return (
            <div
              key={offerKey(o)}
              role="button" tabIndex={0} aria-pressed={selected}
              onClick={() => opts.onSelect(o)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onSelect(o); } }}
              className={`flex min-h-[3.5rem] min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${selected ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/40" : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/40"}`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold ring-1 ring-inset ring-indigo-600/10 ${selected ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700"}`}>{o.serviceName.charAt(0)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold leading-5 text-slate-900" title={o.serviceName}>{o.serviceName}</span>
                <span className="block truncate text-[11px] font-medium leading-4 text-slate-500">
                  {flagForCountry(o.countryCode)} {o.countryName}
                  {o.stock !== null ? ` · ${o.stock.toLocaleString()} left` : " · stock n/a"}
                  {o.durationLabel ? ` · ${o.durationLabel}` : o.validityLabel ? ` · ${o.validityLabel}` : ""}
                  {o.operatorLabel && server === "global" ? ` · ${o.operatorLabel}` : ""}
                </span>
                {(opts.showServerBadge || o.cardType) && (
                  <span className="mt-1 flex flex-nowrap items-center gap-1">
                    {opts.showServerBadge && <span className="badge-indigo shrink-0 !px-1.5 !py-0 !text-[10px] !leading-4" title={o.serverName || serverById(o.serverId).name}>{{ "all-in-one": "All in One", ltr1: "LTR 1", ltr2: "LTR 2", str1: "STR 1", str2: "STR 2", global: "Global" }[o.serverId] || o.serverName || serverById(o.serverId).name}</span>}
                    {o.cardType && <span className="badge-slate max-w-full truncate !px-1.5 !py-0 !text-[10px] !leading-4">{cardTypeLabel(o.cardType)}</span>}
                  </span>
                )}
              </span>
              {selected && (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white" aria-hidden="true">
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
              </span>
                    )}
              <span className="shrink-0 font-display text-[15px] font-extrabold tabular-nums text-indigo-500">{fmt(o.price)}</span>
              <span className="-mr-1 shrink-0">
                <Bookmark active={favourites.has(o.serviceId)} onToggle={() => toggleFavourite(o.serviceId)} label={o.serviceName} />
              </span>
            </div>
          );
        })}
      </div>
      {list.length > 8 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-8 items-end justify-center bg-gradient-to-t from-white/90 to-transparent dark:from-transparent" aria-hidden="true">
          <span className="pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Scroll for more</span>
        </div>
      )}
    </div>
  );

  const listStatus = (count: number, noun = "service") => (
    <p className="mt-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
      {pricesLoading
        ? "Loading live catalog…"
        : `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"} · ${srv.name}${count > RENDER_LIMIT ? ` · showing first ${RENDER_LIMIT}, search to narrow` : ""}`}
    </p>
  );

  const emptyState = (message: string) => (
    <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
      <p className="text-sm font-semibold text-slate-900">{message}</p>
      <p className="mt-1 text-sm text-slate-500">
        {offline ? "The server is unavailable right now — please try again in a few minutes." : "Try another search, filter or server."}
      </p>
    </div>
  );

  const validitySelector = (longLabel: string, longValue: string) => (
    <div>
      <p className="label">Validity</p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <Chip active={validity === "random"} onClick={() => setValidity("random")}>Random</Chip>
        <Chip active={validity === longValue} onClick={() => setValidity(longValue)}>{longLabel} (+10%)</Chip>
      </div>
      {!cap("validity") && <p className="mt-2 text-xs text-amber-700">Longer-validity selection is not supported on this server right now.</p>}
    </div>
  );

  const summaryBlock = (
    <div className="mt-6 rounded-2xl border border-indigo-200 bg-white p-5 shadow-card">
      <p className="eyebrow">Order summary</p>
      <dl className="mt-3 space-y-2 text-sm">
        {breakdown.map((line, i) => (
          <div key={i} className="flex justify-between gap-3">
            <dt className="text-slate-500">{line.label}</dt>
            <dd className="font-semibold tabular-nums text-slate-900">{i === 0 || isCombo || isMultiple ? fmt(line.amount) : `+${fmt(line.amount)}`}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-slate-200 pt-3">
          <dt className="font-bold text-slate-900">Total</dt>
          <dd className="font-display text-2xl font-extrabold tabular-nums text-indigo-500">
            {pricesLoading ? "Loading…" : total > 0 ? fmt(total) : "—"}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Wallet balance</dt>
          <dd className={insufficient ? "font-bold text-red-600" : "font-semibold text-slate-900"}>{fmt(balance)}</dd>
        </div>
      </dl>
      {priceChangedMsg && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 text-sm font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">{priceChangedMsg}</p>
      )}
      {insufficient && (
        <p className="mt-3 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/15">
          Insufficient balance. <Link href="/dashboard/wallet" className="font-semibold underline">Top up your wallet</Link> to continue.
        </p>
      )}
      {multipleCapExceeded && (
        <p className="mt-3 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/15">
          Multiple orders are capped at 20 numbers total — {multipleBundle.length} services × {quantity} = {multipleBundle.length * quantity}. Reduce the quantity or services.
        </p>
      )}
      {serverUnavailable && !pricesLoading && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/15">
          {srv.name} is temporarily unavailable. Please try another server, or check back in a few minutes.
        </p>
      )}
      <button type="button" onClick={doBuy} disabled={!canBuy} className="btn-primary mt-4 w-full !py-3.5 !text-base shadow-md disabled:cursor-not-allowed disabled:opacity-50">
        {buying ? "Buying…" : pricesLoading ? "Loading prices…" : serverUnavailable ? "Temporarily unavailable" : total > 0 ? `Buy now — ${fmt(total)}` : "Select a service"}
      </button>
      <p className="mt-3 text-center text-xs leading-5 text-slate-400">
        After buying, Your Numbers opens from the right with your number listening for its SMS code. No automatic refund — cancellation is subject to provider/server rules.
      </p>
    </div>
  );

  return (
    <div className="-mt-2 space-y-3 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">Buy Numbers</h1>
          <p className="hidden text-xs text-slate-500 sm:block">Live services, stock and prices — surcharges shown in the total.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button" onClick={openNumbers} aria-haspopup="dialog"
            className="relative inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-white px-3 py-1 text-[13px] font-bold text-indigo-600 shadow-sm transition hover:border-indigo-400 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" /></svg>
            Your Numbers
            {waitingCount > 0 && (
              <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-amber-500 px-1 py-0.5 text-[11px] font-extrabold leading-none text-white" aria-label={`${waitingCount} waiting for SMS`}>{waitingCount}</span>
            )}
            {codeArrived && (
              <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5" aria-label="A code arrived">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
              </span>
            )}
          </button>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-200 bg-white px-3 py-1 text-[13px] font-bold text-indigo-500 shadow-sm">Balance {fmt(balance)}</span>
        </div>
      </div>

      {/* Server selector — one compact row of tabs so services are visible immediately */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Servers">
        {SERVERS.map((s) => {
          const active = server === s.id;
          const meta = serverCardMeta(s.id);
          const metaMuted = meta === "Catalog unavailable" || meta.startsWith("Loading");
          const shortMeta = metaMuted ? meta : meta.split(" · ")[1] ?? meta;
          return (
            <button
              key={s.id} role="tab" aria-selected={active} onClick={() => selectServer(s.id)}
              title={`${s.name} — ${s.tag} · ${meta}`}
              className={`inline-flex min-w-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${active ? "gradient-primary border-transparent font-bold text-white shadow-primary" : "border-slate-200 bg-white font-semibold text-slate-700 shadow-sm hover:border-indigo-300 hover:text-indigo-700"}`}
            >
              {active && (
                <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
              )}
              <span className="whitespace-nowrap">{SERVER_SHORT_NAME[s.id] ?? s.name}</span>
              <span className={`hidden whitespace-nowrap text-[11px] font-medium sm:inline ${active ? "text-indigo-100" : metaMuted ? "text-slate-400" : "text-indigo-500"}`}>{shortMeta}</span>
            </button>
          );
        })}
      </div>

      {/* One-line server note; full honest wording expandable */}
      <div className="-mt-1">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-5 text-slate-500">
          <svg className="h-3.5 w-3.5 shrink-0 text-indigo-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12v-.008z" /></svg>
          <span><span className="font-semibold text-slate-700">{srv.name}</span> · {srv.tag} · No automatic refund.</span>
          <button type="button" onClick={() => setInfoExpandedFor(infoExpandedFor === server ? null : server)} aria-expanded={infoExpandedFor === server}
            className="font-semibold text-indigo-600 underline-offset-2 transition hover:underline">
            {infoExpandedFor === server ? "Hide details" : "Details"}
          </button>
        </p>
        {infoExpandedFor === server && (
          <p className="mt-1 max-w-3xl rounded-xl bg-slate-50 px-3.5 py-2.5 text-[13px] leading-5 text-slate-500 ring-1 ring-inset ring-slate-200/70">
            <span className="font-semibold text-slate-900">{srv.name}:</span> {srv.desc} {srv.validity}. No automatic refund — cancellation is subject to provider/server rules, so check the service before buying.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-4">
        {/* Left: buy panel */}
        <section className="card min-w-0 p-4 sm:p-5" aria-label={`Buy on ${srv.name}`}>
          <div className="flex flex-row flex-wrap gap-2.5">
            <div className="relative min-w-[180px] flex-1 basis-full sm:basis-auto">
              <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a service — WhatsApp, TikTok, Google…" className="input !pl-10" aria-label="Search services" />
            </div>
            <button
              type="button" aria-pressed={favOnly} onClick={() => setFavOnly((f) => !f)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${favOnly ? "border-amber-400 bg-amber-50 text-amber-700" : "border-slate-200 bg-white text-slate-600 hover:border-amber-400 hover:text-amber-700"}`}
            >
              <svg className="h-4 w-4" fill={favOnly ? "currentColor" : "none"} viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3.75h10.5a.75.75 0 01.75.75v15.75l-6-3.75-6 3.75V4.5a.75.75 0 01.75-.75z" /></svg>
              Fav{favourites.size ? ` (${favourites.size})` : ""}
            </button>
            {server === "all-in-one" && (
              <div className="inline-flex shrink-0 flex-wrap gap-1 self-center rounded-full border border-slate-200 bg-slate-100 p-1" role="tablist" aria-label="Order mode">
                <Chip active={allMode === "single"} onClick={() => setAllMode("single")}>Single</Chip>
                <Chip active={allMode === "combo"} onClick={() => setAllMode("combo")}>Combo</Chip>
              </div>
            )}
          </div>

          {/* ---------- All in One ---------- */}
          {server === "all-in-one" && (
            <>
              {allMode === "single" ? (
                <>
                  {(carrierChips.length > 0 || (cardTypes.length > 0 && cap("cardType"))) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {carrierChips.length > 0 && (
                        <span className="contents" aria-label="Carrier filter">
                          <Chip active={carrier === "All"} onClick={() => setCarrier("All")}>All carriers</Chip>
                          {carrierChips.map((c) => (
                            <Chip key={c} active={carrier === c} onClick={() => setCarrier(c)}>{c}</Chip>
                          ))}
                        </span>
                      )}
                      {cardTypes.length > 0 && cap("cardType") && (
                        <span className="contents" aria-label="Card type">
                          <span className="ml-1 text-xs font-semibold text-slate-500">Card type:</span>
                          <Chip active={cardType === ""} onClick={() => setCardType("")}>Any</Chip>
                          {cardTypes.map((c) => (
                            <Chip key={c} active={cardType === c} onClick={() => setCardType(c)}>{cardTypeLabel(c)}</Chip>
                          ))}
                        </span>
                      )}
                    </div>
                  )}
                  {listStatus(listOffers.length)}
                  <div className="mt-2">
                    {pricesLoading ? <p className="py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</p>
                      : listOffers.length === 0 ? emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")
                      : renderOfferRows(listOffers, {
                          selectedIds: effectiveOffer ? [offerKey(effectiveOffer)] : [],
                          onSelect: (o) => { setSelectedOfferId(offerKey(o)); setAreaCodes([]); },
                          showServerBadge: true,
                        })}
                  </div>
                  <div className="mt-5 grid gap-5 sm:grid-cols-2">
                    {validitySelector("15–30 days", "15-30")}
                    <QuantityStepper value={quantity} onChange={setQuantity} />
                  </div>
                  {validity !== "random" && effectiveOffer && effectiveOffer.serverId !== "ltr1" && (
                    <p className="mt-2 text-xs font-medium text-amber-700">
                      15–30 day validity is only available on LTR 1 offers — this {effectiveOffer.serverName} offer will be bought with random validity at the price shown.
                    </p>
                  )}
                  {areaCodes.length > 0 && (effectiveOffer?.serverId === "str1" || effectiveOffer?.serverId === "str2") && (
                    <p className="mt-2 text-xs text-slate-500">Area-code targeting on STR offers adds +20%, included in the total below.</p>
                  )}
                  <div className="mt-5">
                    {cap("prefixes") && cap("areaCodes")
                      ? <PrefixPicker serverId={effectiveOffer?.serverId || server} offer={effectiveOffer} demoMode={demoMode} backendMode={backendMode} selected={areaCodes} onChange={setAreaCodes} />
                      : <p className="text-sm text-amber-700">Area-code selection is not supported on this server right now.</p>}
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-4 rounded-xl bg-indigo-50 px-4 py-3 text-sm leading-6 text-indigo-900 ring-1 ring-inset ring-indigo-600/10">
                    Combo bundles several services onto <strong>one LTR 1 physical number</strong> (quantity is always 1).
                    Only LTR 1 physical offers can be bundled, and fulfilment depends on provider stock.
                    No automatic refund — cancellation is subject to provider/server rules.
                  </p>
                  {!cap("combo") && <p className="mt-3 text-sm text-amber-700">Combo orders are not supported on this server right now.</p>}
                  {comboBundle.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2" aria-label="Combo bundle">
                      {comboBundle.map((o) => (
                        <span key={offerKey(o)} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 py-1.5 pl-3 pr-1.5 text-xs font-semibold text-white">
                          {o.serviceName} · {fmt(o.price)}
                          <button
                            type="button" aria-label={`Remove ${o.serviceName} from combo`}
                            onClick={() => setComboIds(comboIds.filter((id) => id !== offerKey(o)))}
                            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 hover:bg-white/35"
                          >×</button>
                        </span>
                      ))}
                    </div>
                  )}
                  {comboBundle.length === 1 && (
                    <p className="mt-3 text-sm font-medium text-amber-700">Add at least one more service — a combo bundle needs two or more services, all in the same country ({comboBundle[0].countryName}).</p>
                  )}
                  {listStatus(comboBundle.length ? comboOffers.filter((o) => o.countryCode === comboBundle[0].countryCode).length : comboOffers.length, "combo-eligible service")}
                  <div className="mt-3">
                    {pricesLoading ? <p className="py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</p>
                      : comboOffers.length === 0 ? emptyState("No LTR 1 physical offers available for combo right now.")
                      : renderOfferRows(comboBundle.length ? comboOffers.filter((o) => o.countryCode === comboBundle[0].countryCode) : comboOffers, {
                          selectedIds: comboIds,
                          showServerBadge: true,
                          onSelect: (o) => setComboIds((prev) =>
                            prev.includes(offerKey(o))
                              ? prev.filter((id) => id !== offerKey(o))
                              : [...prev.filter((id) => {
                                  const existing = offers.find((x) => offerKey(x) === id)
                                    ?? offersFor("ltr1").find((x) => offerKey(x) === id);
                                  return existing?.serviceId !== o.serviceId;
                                }), offerKey(o)],
                          ),
                        })}
                  </div>
                  <p className="mt-4 text-sm text-slate-500">Quantity: <strong className="text-slate-900">1 number</strong> (fixed for combo) · {comboBundle.length} service{comboBundle.length === 1 ? "" : "s"} in bundle</p>
                </>
              )}
              {summaryBlock}
            </>
          )}

          {/* ---------- LTR 1 ---------- */}
          {server === "ltr1" && (
            <>
              <p className="mt-4 text-sm leading-6 text-slate-500">Long-term rentals. Grid shows live name, stock and price; the order total is below the controls.</p>
              {listStatus(listOffers.length)}
              <div className="mt-3">
                {pricesLoading ? <p className="py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</p>
                  : listOffers.length === 0 ? emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")
                  : renderOfferRows(listOffers, {
                      selectedIds: effectiveOffer ? [offerKey(effectiveOffer)] : [],
                      onSelect: (o) => { setSelectedOfferId(offerKey(o)); setAreaCodes([]); },
                    })}
              </div>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                {validitySelector(">15 days", "15-30")}
                <QuantityStepper value={quantity} onChange={setQuantity} />
              </div>
              <div className="mt-5">
                {cap("prefixes") && cap("areaCodes")
                  ? <PrefixPicker serverId={effectiveOffer?.serverId || server} offer={effectiveOffer} demoMode={demoMode} backendMode={backendMode} selected={areaCodes} onChange={setAreaCodes} />
                  : <p className="text-sm text-amber-700">Area-code selection is not supported on this server right now.</p>}
              </div>
              {/* Order bar (static — sits below the controls, never over the grid) */}
              <div className="mt-6 rounded-2xl border border-indigo-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-display text-base font-bold text-slate-900">{effectiveOffer ? effectiveOffer.serviceName : "Select a service"}</p>
                    <p className="mt-0.5 text-xs font-medium text-slate-500">
                      {validity === "random" ? "Random validity" : ">15 days (+10%)"} · ×{quantity}
                      {areaCodes.length ? ` · area ${areaCodes.join(", ")}` : ""}
                      {breakdown.length > 1 ? ` · ${breakdown.map((l) => `${l.label} ${fmt(l.amount)}`).join(" · ")}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-display text-2xl font-extrabold tabular-nums text-indigo-500">{total > 0 ? fmt(total) : "—"}</span>
                    <button type="button" onClick={doBuy} disabled={!canBuy} className="btn-primary !px-5 !py-3 shadow-md disabled:cursor-not-allowed disabled:opacity-50">
                      {buying ? "Buying…" : "Buy now"}
                    </button>
                  </div>
                </div>
                {priceChangedMsg && <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">{priceChangedMsg}</p>}
                {insufficient && <p className="mt-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700 ring-1 ring-inset ring-red-600/15">Insufficient balance ({fmt(balance)}). <Link href="/dashboard/wallet" className="font-semibold underline">Top up</Link></p>}
                {serverUnavailable && !pricesLoading && <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/15">LTR 1 is temporarily unavailable — please try another server.</p>}
                <p className="mt-2 text-[11px] text-slate-400">Balance {fmt(balance)} · No automatic refund — cancellation is subject to provider/server rules.</p>
              </div>
            </>
          )}

          {/* ---------- LTR 2 ---------- */}
          {server === "ltr2" && (
            <>
              <p className="mt-4 text-sm leading-6 text-slate-500">Real SIM cards, USA. Pick a service, then a duration from the live tiers.</p>
              {listStatus(serviceGroups.length)}
              <div className="scroll-slim mt-3 grid max-h-[24rem] grid-cols-1 gap-1.5 overflow-y-auto pb-1 pr-1 sm:grid-cols-2">
                {serviceGroups.slice(0, RENDER_LIMIT).map((g) => {
                  const from = Math.min(...g.offers.map((o) => o.price));
                  const available = Math.max(...g.offers.map((o) => o.stock ?? 0));
                  const selected = activeGroup?.serviceId === g.serviceId;
                  return (
                    <div
                      key={g.serviceId} role="button" tabIndex={0} aria-pressed={selected}
                      onClick={() => { setGroupServiceId(g.serviceId); setSelectedOfferId(""); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setGroupServiceId(g.serviceId); setSelectedOfferId(""); } }}
                      className={`flex min-h-[3.5rem] min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${selected ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/40" : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/40"}`}>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold ring-1 ring-inset ring-indigo-600/10 ${selected ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700"}`}>{g.serviceName.charAt(0)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold leading-5 text-slate-900" title={g.serviceName}>{g.serviceName}</span>
                          <span className="block truncate text-[11px] font-medium leading-4 text-slate-500">{available.toLocaleString()} left · {g.offers.length} duration{g.offers.length === 1 ? "" : "s"}</span>
                        </span>
                        {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white" aria-hidden="true">
                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                      </span>
                    )}
                        <span className="shrink-0 text-right text-[11px] leading-4 text-slate-400">from<span className="block font-display text-[15px] font-extrabold tabular-nums text-indigo-500">{fmt(from)}</span></span>
                        <span className="-mr-1 shrink-0"><Bookmark active={favourites.has(g.serviceId)} onToggle={() => toggleFavourite(g.serviceId)} label={g.serviceName} /></span>
                    </div>
                  );
                })}
                {!pricesLoading && serviceGroups.length === 0 && emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")}
                {pricesLoading && <p className="py-8 text-center text-sm font-medium text-slate-500 2xl:col-span-2">Loading live prices…</p>}
              </div>
              {activeGroup && (
                <div className="mt-5">
                  <p className="label">Duration — {activeGroup.serviceName}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[...activeGroup.offers]
                      .sort((a, b) => (a.minDays ?? 0) - (b.minDays ?? 0) || a.price - b.price)
                      .map((o) => (
                        <button
                          key={offerKey(o)} type="button" aria-pressed={effectiveOffer ? offerKey(effectiveOffer) === offerKey(o) : false}
                          onClick={() => setSelectedOfferId(offerKey(o))}
                          className={`rounded-2xl border px-4 py-3 text-left text-sm shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${effectiveOffer && offerKey(effectiveOffer) === offerKey(o) ? "border-indigo-600 bg-slate-50 ring-2 ring-indigo-600/20" : "border-slate-200 bg-white hover:border-indigo-300"}`}
                        >
                          <span className="font-semibold text-slate-900">{o.durationLabel || o.validityLabel || (o.minDays ? `${o.minDays} days` : "Rental")}</span>
                          <span className="ml-2 font-display font-extrabold tabular-nums text-indigo-500">{fmt(o.price)}</span>
                          <span className="mt-0.5 block text-xs font-medium text-slate-500">
                            {o.minDays !== null && o.maxDays !== null ? `${o.minDays}–${o.maxDays} days` : "terms per offer"}
                            {o.stock !== null ? ` · ${o.stock.toLocaleString()} in stock` : ""}
                          </span>
                        </button>
                      ))}
                  </div>
                  <div className="mt-5"><QuantityStepper value={quantity} onChange={setQuantity} /></div>
                </div>
              )}
              {summaryBlock}
            </>
          )}

          {/* ---------- STR 1 ---------- */}
          {server === "str1" && (
            <>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="str1-state">State <span className="font-normal text-slate-400">(+20% when selected)</span></label>
                  <select id="str1-state" value={stateCode} onChange={(e) => setStateCode(e.target.value)} className="input mt-1.5" disabled={!cap("state")}>
                    <option value="">Any state</option>
                    {US_STATES.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
                  </select>
                  {!cap("state") && <p className="mt-2 text-xs text-amber-700">State selection is not supported on this server right now.</p>}
                </div>
                <div>
                  <label className="label" htmlFor="str1-areas">Custom area codes <span className="font-normal text-slate-400">(+20% when set)</span></label>
                  <input
                    id="str1-areas" value={customAreaInput} onChange={(e) => setCustomAreaInput(e.target.value)}
                    placeholder="e.g. 262, 415, 312" className="input mt-1.5" disabled={!cap("areaCodes")}
                  />
                  {customAreaCodes.valid.length > 0 && (
                    <p className="mt-2 text-xs text-slate-500">Area codes: {customAreaCodes.valid.join(", ")} — preference subject to stock.</p>
                  )}
                  {customAreaCodes.invalid.length > 0 && (
                    <p className="mt-2 text-xs font-medium text-red-600">Area codes must be 3 digits — check: {customAreaCodes.invalid.join(", ")}</p>
                  )}
                  {!cap("areaCodes") && <p className="mt-2 text-xs text-amber-700">Custom area codes are not supported on this server right now.</p>}
                </div>
              </div>
              {listStatus(listOffers.length)}
              <div className="mt-3">
                {pricesLoading ? <p className="py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</p>
                  : listOffers.length === 0 ? emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")
                  : renderOfferRows(listOffers, {
                      selectedIds: effectiveOffer ? [offerKey(effectiveOffer)] : [],
                      onSelect: (o) => setSelectedOfferId(offerKey(o)),
                    })}
              </div>
              <div className="mt-5"><QuantityStepper value={quantity} onChange={setQuantity} /></div>
              <p className="mt-3 text-xs leading-5 text-slate-400">Surcharges stack additively: state +20% and custom area codes +20% combine to +40% on the unit price, itemised in the total below.</p>
              {summaryBlock}
            </>
          )}

          {/* ---------- STR 2 ---------- */}
          {server === "str2" && (
            <>
              <div className="mt-5 inline-flex flex-wrap gap-1 rounded-full border border-slate-200 bg-slate-100 p-1" role="tablist" aria-label="Order type">
                <Chip active={orderType === "single"} onClick={() => setOrderType("single")}>Single</Chip>
                <Chip active={orderType === "multiple"} onClick={() => setOrderType("multiple")}>Multiple</Chip>
                <Chip active={orderType === "specific"} onClick={() => setOrderType("specific")}>Specific number</Chip>
              </div>

              {orderType === "single" && (
                <>
                  {areaPreference && (
                    <p className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900 ring-1 ring-inset ring-indigo-600/10">
                      Area-code preference: <strong className="font-mono">{areaPreference}</strong> (+20% targeting, included below; exact number not guaranteed — subject to stock)
                      <button type="button" onClick={() => setAreaPreference("")} className="font-semibold text-indigo-600 underline">Remove</button>
                    </p>
                  )}
                  {listStatus(listOffers.length)}
                  <div className="mt-3">
                    {pricesLoading ? <p className="py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</p>
                      : listOffers.length === 0 ? emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")
                      : renderOfferRows(listOffers, {
                          selectedIds: effectiveOffer ? [offerKey(effectiveOffer)] : [],
                          onSelect: (o) => setSelectedOfferId(offerKey(o)),
                        })}
                  </div>
                  <div className="mt-5"><QuantityStepper value={quantity} onChange={setQuantity} /></div>
                  {summaryBlock}
                </>
              )}

              {orderType === "multiple" && (
                <>
                  <p className="mt-4 text-sm leading-6 text-slate-500">
                    Select at least two services and a quantity <strong>per service</strong>. Total numbers are capped at 20
                    ({multipleBundle.length} selected × {quantity} = {multipleBundle.length * quantity}).
                  </p>
                  {!cap("multiple") && <p className="mt-2 text-sm text-amber-700">Multiple orders are not supported on this server right now.</p>}
                  {multipleBundle.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2" aria-label="Selected services">
                      {multipleBundle.map((o) => (
                        <span key={offerKey(o)} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 py-1.5 pl-3 pr-1.5 text-xs font-semibold text-white">
                          {o.serviceName} · {fmt(o.price)} × {quantity}
                          <button type="button" aria-label={`Remove ${o.serviceName}`} onClick={() => setMultipleIds(multipleIds.filter((id) => id !== offerKey(o)))} className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 hover:bg-white/35">×</button>
                        </span>
                      ))}
                    </div>
                  )}
                  {listStatus(listOffers.length)}
                  <div className="mt-3">
                    {pricesLoading ? <p className="py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</p>
                      : listOffers.length === 0 ? emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")
                      : renderOfferRows(listOffers, {
                          selectedIds: multipleIds,
                          onSelect: (o) => setMultipleIds((prev) =>
                            prev.includes(offerKey(o))
                              ? prev.filter((id) => id !== offerKey(o))
                              : [...prev.filter((id) => offers.find((x) => offerKey(x) === id)?.serviceId !== o.serviceId), offerKey(o)]),
                        })}
                  </div>
                  <div className="mt-5"><QuantityStepper value={quantity} onChange={setQuantity} label="Quantity per service" /></div>
                  {summaryBlock}
                </>
              )}

              {orderType === "specific" && (
                <div className="mt-5 space-y-4">
                  <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800 ring-1 ring-inset ring-amber-600/15">
                    An exact number <strong>cannot be guaranteed</strong> — the provider does not offer exact-number
                    reservation. The check below only reports stock for that number&apos;s area code.
                  </p>
                  {!cap("specific") && <p className="text-sm text-amber-700">Specific-number check is not supported on this server right now.</p>}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="specific-service">Service</label>
                      <select
                        id="specific-service" className="input mt-1.5"
                        value={specificServiceId || effectiveOffer?.serviceId || ""}
                        onChange={(e) => setSpecificServiceId(e.target.value)}
                      >
                        {[...new Map(offers.map((o) => [o.serviceId, o])).values()].map((o) => (
                          <option key={o.serviceId} value={o.serviceId}>{o.serviceName} — {fmt(o.price)}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="specific-phone">Specific phone number</label>
                      <input
                        id="specific-phone" value={specificPhone} onChange={(e) => setSpecificPhone(e.target.value)}
                        placeholder="+1 262 555 0123" className="input mt-1.5" inputMode="tel" autoComplete="tel"
                      />
                    </div>
                  </div>
                  <button type="button" onClick={doCheckSpecific} disabled={checkingSpecific || !specificPhone.trim()} className="btn-primary disabled:cursor-not-allowed disabled:opacity-50">
                    {checkingSpecific ? "Checking…" : "Check availability"}
                  </button>
                  {specificError && <p className="input-error">{specificError}</p>}
                  {specificResult && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm leading-6 shadow-sm">
                      <p className="font-semibold text-slate-900">Exact number cannot be guaranteed.</p>
                      <p className="mt-1 text-slate-600">{specificResult.message}</p>
                      <dl className="mt-3 space-y-1">
                        <div className="flex justify-between"><dt className="text-slate-500">Area code</dt><dd className="font-mono font-semibold text-slate-900">{specificResult.areaCode ?? "—"}</dd></div>
                        <div className="flex justify-between"><dt className="text-slate-500">Area-code stock</dt><dd className="font-semibold text-slate-900">{specificResult.prefixStock !== null ? specificResult.prefixStock.toLocaleString() : "Not reported"}</dd></div>
                        <div className="flex justify-between"><dt className="text-slate-500">Exact number available</dt><dd className="font-semibold text-slate-900">Cannot be confirmed</dd></div>
                      </dl>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <button type="button" disabled className="btn-primary cursor-not-allowed !py-3 opacity-50" title="Exact numbers cannot be guaranteed">
                      Buy exact number — unavailable
                    </button>
                    <button type="button" onClick={switchToSingleWithArea} className="btn-outline !py-3">
                      Switch to Single{specificResult?.areaCode ? ` with area code ${specificResult.areaCode}` : ""}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ---------- Global OTP ---------- */}
          {server === "global" && (
            <>
              <p className="mt-4 text-sm leading-6 text-slate-500">
                Pick a service first, then a country and operator from the offers that actually exist.
                {catalog && !pricesLoading
                  ? ` The live catalog currently has ${(entry?.countryCount ?? new Set(offers.map((o) => o.countryCode)).size).toLocaleString()} countries on this server.`
                  : ""}
              </p>
              {listStatus(serviceGroups.length)}
              <div className="scroll-slim mt-3 grid max-h-[24rem] grid-cols-1 gap-1.5 overflow-y-auto pb-1 pr-1 sm:grid-cols-2">
                {serviceGroups.slice(0, RENDER_LIMIT).map((g) => {
                  const from = Math.min(...g.offers.map((o) => o.price));
                  const countryCount = new Set(g.offers.map((o) => o.countryCode)).size;
                  const selected = activeGroup?.serviceId === g.serviceId;
                  return (
                    <div
                      key={g.serviceId} role="button" tabIndex={0} aria-pressed={selected}
                      onClick={() => { setGroupServiceId(g.serviceId); setGlobalCountry(""); setOperator(""); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setGroupServiceId(g.serviceId); setGlobalCountry(""); setOperator(""); } }}
                      className={`flex min-h-[3.5rem] min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${selected ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/40" : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/40"}`}>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold ring-1 ring-inset ring-indigo-600/10 ${selected ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700"}`}>{g.serviceName.charAt(0)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold leading-5 text-slate-900" title={g.serviceName}>{g.serviceName}</span>
                          <span className="block truncate text-[11px] font-medium leading-4 text-slate-500">{countryCount} countr{countryCount === 1 ? "y" : "ies"}</span>
                        </span>
                        {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white" aria-hidden="true">
                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                      </span>
                    )}
                        <span className="shrink-0 text-right text-[11px] leading-4 text-slate-400">from<span className="block font-display text-[15px] font-extrabold tabular-nums text-indigo-500">{fmt(from)}</span></span>
                        <span className="-mr-1 shrink-0"><Bookmark active={favourites.has(g.serviceId)} onToggle={() => toggleFavourite(g.serviceId)} label={g.serviceName} /></span>
                    </div>
                  );
                })}
                {!pricesLoading && serviceGroups.length === 0 && emptyState(query || favOnly ? "No service matches your search/filter." : "No live offers available right now.")}
                {pricesLoading && <p className="py-8 text-center text-sm font-medium text-slate-500 2xl:col-span-2">Loading live prices…</p>}
              </div>

              {activeGroup && (
                <>
                  <p className="label mt-6 !text-[11px] uppercase tracking-wider">
                    Country — {activeGroup.serviceName}
                    <span className="ml-2 font-normal text-slate-400">{globalCountries.length} available for this service</span>
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                    {globalCountries.map((c) => {
                      const from = Math.min(...c.offers.map((o) => o.price));
                      const stock = c.offers.reduce((s, o) => s + (o.stock ?? 0), 0);
                      const selected = activeCountry?.code === c.code;
                      const dial = dialCodeForCountry(c.code);
                      return (
                        <button
                          key={c.code} type="button" aria-pressed={selected}
                          onClick={() => { setGlobalCountry(c.code); setOperator(""); }}
                          className={`flex min-h-[3.25rem] min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${selected ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/40" : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/40"}`}
                        >
                          <span className="w-7 shrink-0 text-center text-lg leading-none" aria-hidden="true">{flagForCountry(c.code)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold leading-5 text-slate-900" title={c.name}>{c.name}</span>
                            <span className="block truncate text-[11px] font-medium leading-4 text-slate-500">{dial || c.code} · {stock.toLocaleString()} in stock</span>
                          </span>
                          {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white" aria-hidden="true">
                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                      </span>
                    )}
                          <span className="shrink-0 font-display text-[15px] font-extrabold tabular-nums text-indigo-500">{fmt(from)}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-5">
                    <p className="label">Operator</p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <Chip active={operator === ""} onClick={() => setOperator("")}>Any operator</Chip>
                      {operatorOptions.map((op) => (
                        <Chip key={op} active={operator === op} onClick={() => setOperator(op)}>{op}</Chip>
                      ))}
                    </div>
                    {operatorOptions.length === 0 && (
                      <p className="mt-2 text-xs text-slate-400">This country&apos;s offers do not name an operator — Any operator applies.</p>
                    )}
                    {!cap("operator") && <p className="mt-2 text-xs text-amber-700">Operator selection is not supported on this server right now.</p>}
                  </div>
                  <div className="mt-5"><QuantityStepper value={quantity} onChange={setQuantity} /></div>
                </>
              )}
              {summaryBlock}
            </>
          )}
        </section>

      </div>

      {/* Your Numbers: right-side drawer, opens after a buy or via header button */}
      <YourNumbersDrawer
        open={numbersOpen}
        onClose={() => setNumbersOpen(false)}
        activations={activations}
        refresh={refresh}
        demoMode={demoMode}
      />
    </div>
  );
}

export default function Buy() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Loading buy page…</div>}>
      <BuyInner />
    </Suspense>
  );
}
