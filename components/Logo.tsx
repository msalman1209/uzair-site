import Link from "next/link";

export default function Logo({ dark = false, href = "/" }: { dark?: boolean; href?: string }) {
  return (
    <Link href={href} className="group flex shrink-0 items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 font-display text-base font-extrabold text-white shadow-lg shadow-indigo-600/30 transition-transform duration-200 group-hover:scale-105">N</span>
      <span className={`font-display text-lg font-extrabold tracking-tight ${dark ? "text-white" : "text-slate-900"}`}>
        NEXT<span className={dark ? "text-indigo-400" : "text-indigo-600"}>PVA</span>
      </span>
    </Link>
  );
}
