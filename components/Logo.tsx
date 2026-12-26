import Link from "next/link";

export default function Logo({ dark = false, href = "/" }: { dark?: boolean; href?: string }) {
  return (
    <Link href={href} className="group flex shrink-0 items-center gap-2.5 rounded-xl">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-violet-600 font-display text-base font-extrabold text-white shadow-primary ring-1 ring-inset ring-white/25 transition-transform duration-200 group-hover:scale-105">N</span>
      <span className={`font-display text-lg font-extrabold tracking-tight ${dark ? "text-white" : "text-slate-900"}`}>
        NEXT<span className={dark ? "bg-gradient-to-r from-indigo-300 to-violet-300 bg-clip-text text-transparent" : "text-gradient"}>PVA</span>
      </span>
    </Link>
  );
}
