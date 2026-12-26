import Link from "next/link";
import Logo from "@/components/Logo";

export default function SiteFooter() {
  return (
    <footer className="bg-slate-950 text-slate-400">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Logo dark />
          <p className="mt-4 max-w-sm text-sm leading-6">Virtual numbers for instant OTP verification. One account, five servers plus All in One, live provider catalog.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <span className="badge !bg-white/10 !text-slate-300 !ring-white/10">Live services</span>
            <span className="badge !bg-white/10 !text-slate-300 !ring-white/10">Live countries</span>
            <span className="badge !bg-white/10 !text-slate-300 !ring-white/10">Live prices &amp; stock</span>
          </div>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-white">Servers</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>All in One</li>
            <li>LTR 1 - LowRate Line</li>
            <li>LTR 2 - Real SIM</li>
            <li>STR 1 - USA Carrier 1</li>
            <li>STR 2 - USA Carrier 2</li>
            <li>Global OTP</li>
          </ul>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-white">Product</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link href="/dashboard/buy" className="transition-colors hover:text-white">Buy a number</Link></li>
            <li><Link href="/dashboard/wallet" className="transition-colors hover:text-white">Top up wallet</Link></li>
            <li><Link href="/dashboard/api" className="transition-colors hover:text-white">API access</Link></li>
            <li><Link href="/dashboard/referrals" className="transition-colors hover:text-white">Refer &amp; Earn</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-white">Account</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link href="/login" className="transition-colors hover:text-white">Log in</Link></li>
            <li><Link href="/register" className="transition-colors hover:text-white">Create account</Link></li>
            <li><Link href="/forgot-password" className="transition-colors hover:text-white">Forgot password</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:px-6">
          <span>© 2026 NEXTPVA. Services, countries, stock and prices are refreshed from the live provider catalog.</span>
          <span>Email only — no ID documents.</span>
        </div>
      </div>
    </footer>
  );
}
