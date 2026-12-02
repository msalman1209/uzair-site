import Link from "next/link";
import Logo from "@/components/Logo";

export default function SiteFooter() {
  return (
    <footer className="bg-slate-950 text-slate-400">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Logo dark />
          <p className="mt-4 max-w-sm text-sm leading-6">Virtual numbers for instant OTP verification. One account, four servers, thousands of numbers.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <span className="badge !bg-white/10 !text-slate-300 !ring-white/10">1,000+ services</span>
            <span className="badge !bg-white/10 !text-slate-300 !ring-white/10">200+ countries</span>
            <span className="badge !bg-white/10 !text-slate-300 !ring-white/10">From $0.10</span>
          </div>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-white">Servers</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>Real Sim — Non-VoIP</li>
            <li>API Server</li>
            <li>Area Code</li>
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
          <span>© 2026 NEXTPVA demo. Demo clone built for illustration — SMS codes are simulated. No real phone numbers or SMS provider are connected.</span>
          <span>Email only — no ID documents.</span>
        </div>
      </div>
    </footer>
  );
}
