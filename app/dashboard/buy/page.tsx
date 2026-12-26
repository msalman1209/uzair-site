"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { getCatalog, type ApiCatalog, type ApiCatalogOffer } from "@/lib/api";
import { demoCatalog } from "@/lib/demoCatalog";
import { flagForCountry, fmt } from "@/lib/format";
import { SERVERS, serverById, type ServerId } from "@/lib/servers";

const RENDER_LIMIT = 200;

export default function Buy() {
  const { balance, buy, setNotify, backendMode, demoMode, offline } = useStore();
  const router = useRouter();
  const [server, setServer] = useState<ServerId>("global");
  const [query, setQuery] = useState("");
  const [serviceId, setServiceId] = useState<string>("");
  const [countryCode, setCountryCode] = useState<string>("");
  const [catalog, setCatalog] = useState<ApiCatalog | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const srv = serverById(server);

  // Dynamic catalog only: backend mode renders provider-derived services,
  // countries, stock and prices from GET /api/catalog. Explicit demo mode
  // synthesizes the same shape locally. Offline shows no fake catalog.
  useEffect(() => {
    if (demoMode) {
      setCatalog(demoCatalog());
      setCatalogFailed(false);
      return;
    }
    if (!backendMode) {
      setCatalog(null);
      setCatalogFailed(false);
      return;
    }
    let cancelled = false;
    setCatalogFailed(false);
    getCatalog()
      .then((c) => { if (!cancelled) setCatalog(c); })
      .catch(() => { if (!cancelled) { setCatalog(null); setCatalogFailed(true); } });
    return () => { cancelled = true; };
  }, [backendMode, demoMode]);

  const serverCatalog = catalog?.catalog?.servers?.[server] ?? null;
  const countries = serverCatalog?.countries ?? [];
  const offers = useMemo(() => serverCatalog?.offers ?? [], [serverCatalog]);

  // Keep country/service selections valid as the dynamic catalog changes
  // (server switch, live refresh): prefer US, then the first real country.
  useEffect(() => {
    if (countries.length === 0) return;
    if (!countries.some((c) => c.code === countryCode)) {
      setCountryCode(countries.find((c) => c.code === "US")?.code ?? countries[0].code);
    }
  }, [countries, countryCode]);

  const country = countries.find((c) => c.code === countryCode) ?? countries[0] ?? null;
  const countryOffers = useMemo(
    () => (country ? offers.filter((o) => o.countryCode === country.code) : []),
    [offers, country],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Preserve catalog order (recognizable services first, then stock —
    // sorted server-side; demo catalog is built in the same order).
    // Sorting by price here put the cheapest obscure listings first.
    return q
      ? countryOffers.filter(
          (o) =>
            o.serviceName.toLowerCase().includes(q) ||
            o.serviceId.toLowerCase().includes(q) ||
            o.countryName.toLowerCase().includes(q),
        )
      : countryOffers;
  }, [countryOffers, query]);

  useEffect(() => {
    if (countryOffers.length === 0) return;
    if (!countryOffers.some((o) => o.serviceId === serviceId)) {
      const preferred = countryOffers.find((o) => o.serviceId === "whatsapp") ?? countryOffers[0];
      setServiceId(preferred.serviceId);
    }
  }, [countryOffers, serviceId]);

  const selected: ApiCatalogOffer | null =
    countryOffers.find((o) => o.serviceId === serviceId) ?? filtered[0] ?? countryOffers[0] ?? null;
  const price = selected?.price ?? null;
  const pricesLoading = !demoMode && !offline && (!backendMode || (!catalog && !catalogFailed));
  const unavailable = !pricesLoading && (!serverCatalog?.available || !selected);
  const insufficient = price !== null && balance < price;

  const doBuy = async () => {
    if (!selected || price === null || !country) {
      setNotify("This number is temporarily unavailable — please try another service, country or server.");
      return;
    }
    try {
      const act = await buy({
        serviceId: selected.serviceId,
        service: selected.serviceName,
        country: { code: selected.countryCode, name: selected.countryName },
        server,
        serverName: srv.name,
        price,
        refundable: srv.refundable,
      });
      if (!act) { setNotify("Insufficient balance — please top up first."); return; }
      setNotify(`Number bought for ${selected.serviceName} — listening for SMS.`);
      router.push("/dashboard/numbers");
    } catch (e) {
      setNotify(e instanceof Error && e.message ? e.message : "Could not buy the number — please try again.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Buy a number</h1>
          <p className="page-sub">Live services, countries, stock and prices from the provider catalog. Fees are shown before you confirm — never added after.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-1.5 text-sm font-bold text-white shadow-sm">Balance {fmt(balance)}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SERVERS.map((s) => {
          const selectedServer = server === s.id;
          const counts = catalog?.catalog?.servers?.[s.id];
          return (
            <button key={s.id} onClick={() => setServer(s.id)} className={`relative rounded-2xl border p-4 text-left transition-all duration-150 ${selectedServer ? "border-indigo-600 bg-indigo-50/60 shadow-glow ring-2 ring-indigo-600/20" : "border-slate-200/80 bg-white shadow-card hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-lift"}`}>
              {selectedServer && (
                <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                </span>
              )}
              <span className="badge-indigo">{s.badge}</span>
              <p className="mt-2.5 font-display font-bold tracking-tight text-slate-900">{s.name}</p>
              <p className="text-xs leading-5 text-slate-500">{s.tag}</p>
              <p className="mt-1.5 text-xs font-medium text-slate-400">
                {counts?.available
                  ? `${counts.serviceCount.toLocaleString()} services · ${counts.countryCount.toLocaleString()} countries`
                  : pricesLoading
                    ? "Loading live catalog…"
                    : "Catalog unavailable"}
              </p>
            </button>
          );
        })}
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-indigo-200/70 bg-indigo-50/70 px-4 py-3.5">
        <svg className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12v-.008z" /></svg>
        <div className="text-sm">
          <p className="font-semibold text-slate-900">{srv.name}: {srv.desc}</p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">{srv.refundable ? "Refundable: cancel with no code for a wallet refund, subject to provider rules." : "Non-refundable: please check the service and number carefully before buying."}</p>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a service — WhatsApp, TikTok, Google…" className="input !pl-10" />
            </div>
            <select
              value={country?.code ?? ""}
              onChange={(e) => setCountryCode(e.target.value)}
              className="input sm:w-64"
              aria-label="Country"
              disabled={countries.length === 0}
            >
              {countries.length === 0 && <option value="">{pricesLoading ? "Loading countries…" : "No countries available"}</option>}
              {countries.map((c) => (
                <option key={c.code} value={c.code}>{flagForCountry(c.code)} {c.name}</option>
              ))}
            </select>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">
            {pricesLoading
              ? "Loading live catalog…"
              : `${filtered.length.toLocaleString()} service${filtered.length === 1 ? "" : "s"} · ${srv.name}${country ? ` · ${country.name}` : ""}${filtered.length > RENDER_LIMIT ? ` · showing first ${RENDER_LIMIT}, search to narrow` : ""}`}
          </p>
          <div className="scroll-slim mt-3 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {filtered.slice(0, RENDER_LIMIT).map((offer) => {
              const isSelected = selected?.serviceId === offer.serviceId && selected?.countryCode === offer.countryCode;
              return (
                <button key={`${offer.serviceId}|${offer.countryCode}`} onClick={() => setServiceId(offer.serviceId)} className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left transition-all ${isSelected ? "border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-600/15" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"}`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold ${isSelected ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700"}`}>{offer.serviceName.charAt(0)}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-900">{offer.serviceName}</span>
                      <span className="text-xs text-slate-400">
                        {offer.stock !== null ? `${offer.stock.toLocaleString()} in stock` : "Stock not reported"}
                        {offer.validityLabel ? ` · ${offer.validityLabel}` : ""}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-display font-bold text-slate-900">{fmt(offer.price)}</span>
                </button>
              );
            })}
            {!pricesLoading && filtered.length === 0 && (
              <div className="col-span-2 rounded-2xl border-2 border-dashed border-slate-200 py-8 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  {query ? `No service matches “${query}”.` : "No live offers available on this server right now."}
                </p>
                <p className="mt-1 text-sm text-slate-500">Try another search, country or server.</p>
              </div>
            )}
            {pricesLoading && (
              <div className="col-span-2 py-8 text-center text-sm font-medium text-slate-500">Loading live prices…</div>
            )}
          </div>
        </div>

        <div className="card overflow-hidden lg:sticky lg:top-24">
          <div className="bg-slate-950 px-5 py-4">
            <h2 className="font-display font-bold tracking-tight text-white">Order summary</h2>
            <p className="mt-0.5 text-xs text-slate-400">Review before you confirm — fees included.</p>
          </div>
          <div className="p-5">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Service</dt><dd className="font-semibold text-slate-900">{selected?.serviceName ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Server</dt><dd className="font-semibold text-slate-900">{srv.name}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Country</dt><dd className="font-semibold text-slate-900">{country ? `${flagForCountry(country.code)} ${country.name}` : "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Stock</dt><dd className="text-slate-700">{selected?.stock !== null && selected?.stock !== undefined ? selected.stock.toLocaleString() : "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Validity</dt><dd className="text-slate-700">{selected?.validityLabel ?? srv.validity}</dd></div>
              <div className="flex justify-between gap-3 border-t border-slate-100 pt-3"><dt className="font-semibold text-slate-900">Total (fees included)</dt><dd className="font-display text-xl font-bold text-slate-900">{price === null ? (pricesLoading ? "Loading…" : "Unavailable") : fmt(price)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Wallet balance</dt><dd className={insufficient ? "font-bold text-red-600" : "font-semibold text-slate-900"}>{fmt(balance)}</dd></div>
            </dl>
            {unavailable && (
              <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/15">
                <span>Temporarily unavailable on {srv.name}. Please try another service, country or server.</span>
              </p>
            )}
            {insufficient && (
              <p className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/15">
                <span>Insufficient balance. <Link href="/dashboard/wallet" className="font-semibold underline">Top up your wallet</Link> to continue.</span>
              </p>
            )}
            <button onClick={doBuy} disabled={insufficient || price === null} className="btn-primary mt-5 w-full !py-3 !text-base">{price === null ? (pricesLoading ? "Loading prices…" : "Temporarily unavailable") : `Buy number — ${fmt(price)}`}</button>
            <p className="mt-3 text-center text-xs leading-5 text-slate-400">The number appears in My Numbers instantly and starts listening for SMS.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
