"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore, type NotificationPrefs } from "@/lib/store";
import { fmt } from "@/lib/format";
import QrCode from "@/components/QrCode";

export default function Settings() {
  const store = useStore();
  const { user, updateUser, changePassword, updateNotifications, setNotify, backendMode, demoMode, balance, activations, logout } = store;
  const router = useRouter();
  const [name, setName] = useState(user?.name || "");
  const [prefs, setPrefs] = useState<NotificationPrefs>(user?.notifications ?? { email: true, sms: true, lowBalance: false });
  const [currentPw, setCurrentPw] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState("");
  // 2FA enable flow
  const [setupPw, setSetupPw] = useState("");
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  // 2FA disable
  const [disablePw, setDisablePw] = useState(""); const [disableCode, setDisableCode] = useState("");
  // Delete
  const [deletePw, setDeletePw] = useState(""); const [deleteConfirm, setDeleteConfirm] = useState("");

  useEffect(() => { if (user) { setName(user.name); setPrefs(user.notifications); } }, [user?.name, user?.email]); // eslint-disable-line react-hooks/exhaustive-deps
  const securityDisabled = !backendMode;
  const securityNote = demoMode
    ? "Demo mode — security actions are disabled; there is no real account."
    : "Server unavailable — security actions are disabled right now.";
  const activeCount = activations.filter((a) => a.status === "listening" || a.status === "received").length;

  const run = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key);
    try { await fn(); if (ok) setNotify(ok); }
    catch (e) { setNotify(e instanceof Error ? e.message : "Something went wrong — please try again."); }
    finally { setBusy(""); }
  };

  const Toggle = ({ k, label, desc }: { k: keyof NotificationPrefs; label: string; desc: string }) => (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-4 last:border-0 last:pb-1">
      <div>
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">{desc}</p>
      </div>
      <button type="button" role="switch" aria-checked={prefs[k]} aria-label={label}
        onClick={() => {
          const next = { ...prefs, [k]: !prefs[k] };
          setPrefs(next);
          void run("prefs", () => updateNotifications(next), `${label} ${next[k] ? "enabled" : "disabled"}${demoMode ? " (demo — local only)" : ""}.`)
            .catch(() => setPrefs(prefs));
        }}
        className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${prefs[k] ? "bg-indigo-600" : "bg-slate-300"}`}>
        <span className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-all ${prefs[k] ? "ml-5" : "ml-0"}`} />
      </button>
    </div>
  );

  return (
    <div className="max-w-3xl space-y-6 pb-2">
      <div>
        <h1 className="page-title">Profile</h1>
        <p className="page-sub">Manage your profile, notifications and security.</p>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (!name.trim()) { setNotify("Enter your name."); return; } void run("profile", () => updateUser({ name: name.trim(), email: user?.email || "", notifications: prefs, twoFactorEnabled: !!user?.twoFactorEnabled }), "Profile saved."); }} className="card p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 font-display text-lg font-bold text-white shadow-sm">{(user?.name || "N").charAt(0).toUpperCase()}</span>
          <div>
            <h2 className="section-title">Profile</h2>
            <p className="text-xs font-medium text-slate-500">How you appear across your dashboard.</p>
          </div>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="label">Display name
            <input value={name} onChange={(e) => setName(e.target.value)} className="input mt-1.5" autoComplete="name" />
          </label>
          <label className="label">Email
            <input type="email" value={user?.email || ""} readOnly disabled className="input mt-1.5 cursor-not-allowed opacity-70" autoComplete="email" />
            <span className="mt-1 block text-xs font-normal text-slate-400">Email cannot be changed here.</span>
          </label>
        </div>
        <button disabled={busy === "profile"} className="btn-primary mt-5 disabled:opacity-50">{busy === "profile" ? "Saving…" : "Save profile"}</button>
      </form>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Notifications</h2>
        <p className="mt-1 text-sm text-slate-500">Choose what we tell you about.{demoMode ? " Demo mode — preferences are stored locally only." : ""}</p>
        <div className="mt-2">
          <Toggle k="email" label="Email notifications" desc="Codes, receipts and referral earnings by email." />
          <Toggle k="sms" label="SMS received alerts" desc="Notify me the moment a code lands on a number." />
          <Toggle k="lowBalance" label="Low balance warning" desc="Warn me when my wallet balance is running low." />
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (pw.length < 6 || pw !== pw2) { setNotify("Passwords must match and be at least 6 characters."); return; } void run("pw", async () => { await changePassword(currentPw, pw); setCurrentPw(""); setPw(""); setPw2(""); }, "Password changed."); }} className="card p-5 sm:p-6">
        <h2 className="section-title">Change password</h2>
        <p className="mt-1 text-sm text-slate-500">Use a strong password you don&apos;t use anywhere else.{securityDisabled ? ` ${securityNote}` : ""}</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="label sm:col-span-2">Current password
            <input type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} disabled={securityDisabled} className="input mt-1.5" autoComplete="current-password" />
          </label>
          <label className="label">New password
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} disabled={securityDisabled} className="input mt-1.5" autoComplete="new-password" />
          </label>
          <label className="label">Confirm new password
            <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} disabled={securityDisabled} className="input mt-1.5" autoComplete="new-password" />
          </label>
        </div>
        <button disabled={securityDisabled || busy === "pw"} className="btn-primary mt-5 disabled:opacity-50">{busy === "pw" ? "Changing…" : "Change password"}</button>
      </form>

      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">Two-factor authentication (2FA)</h2>
          {user?.twoFactorEnabled ? <span className="badge-emerald">Enabled</span> : <span className="badge-slate">Not enabled</span>}
        </div>
        <p className="mt-1 text-sm leading-6 text-slate-500">Add an authenticator app code on top of your password when you log in.{securityDisabled ? ` ${securityNote}` : ""}</p>
        {!user?.twoFactorEnabled && !setup && (
          <form onSubmit={(e) => { e.preventDefault(); void run("2fa-setup", async () => { setSetup(await store.setup2fa(setupPw)); setSetupPw(""); }, ""); }} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="label flex-1">Confirm your password to set up 2FA
              <input type="password" required value={setupPw} onChange={(e) => setSetupPw(e.target.value)} disabled={securityDisabled} className="input mt-1.5" autoComplete="current-password" />
            </label>
            <button disabled={securityDisabled || busy === "2fa-setup"} className="btn-primary disabled:opacity-50">{busy === "2fa-setup" ? "Preparing…" : "Enable 2FA"}</button>
          </form>
        )}
        {!user?.twoFactorEnabled && setup && (
          <div className="mt-4 flex flex-col gap-5 sm:flex-row">
            <div className="shrink-0 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center shadow-sm">
              <QrCode value={setup.otpauthUrl} label="QR code to add this account to your authenticator app" />
              <p className="mt-2.5 text-center text-xs font-semibold text-slate-500">Scan with your authenticator app</p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-slate-500">Or enter this secret manually:</p>
              <p className="mt-1 break-all rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-xs font-medium text-slate-700">{setup.secret}</p>
              <form onSubmit={(e) => { e.preventDefault(); void run("2fa-verify", async () => { await store.verify2fa(verifyCode.trim()); setSetup(null); setVerifyCode(""); }, "Two-factor authentication enabled."); }} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                <label className="label flex-1">6-digit code from the app
                  <input inputMode="numeric" required value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)} placeholder="123456" className="input mt-1.5" autoComplete="one-time-code" />
                </label>
                <button disabled={busy === "2fa-verify"} className="btn-primary disabled:opacity-50">{busy === "2fa-verify" ? "Verifying…" : "Verify & enable"}</button>
              </form>
            </div>
          </div>
        )}
        {user?.twoFactorEnabled && (
          <form onSubmit={(e) => { e.preventDefault(); void run("2fa-disable", async () => { await store.disable2fa(disablePw, disableCode.trim()); setDisablePw(""); setDisableCode(""); }, "Two-factor authentication disabled."); }} className="mt-4 grid gap-3 sm:grid-cols-3 sm:items-end">
            <label className="label">Password
              <input type="password" required value={disablePw} onChange={(e) => setDisablePw(e.target.value)} disabled={securityDisabled} className="input mt-1.5" autoComplete="current-password" />
            </label>
            <label className="label">Authenticator code
              <input inputMode="numeric" required value={disableCode} onChange={(e) => setDisableCode(e.target.value)} disabled={securityDisabled} placeholder="123456" className="input mt-1.5" autoComplete="one-time-code" />
            </label>
            <button disabled={securityDisabled || busy === "2fa-disable"} className="btn-danger-outline !py-2.5 disabled:opacity-50">{busy === "2fa-disable" ? "Disabling…" : "Disable 2FA"}</button>
          </form>
        )}
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Sessions</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">Sign out everywhere to end every session on all devices, including this one.{securityDisabled ? ` ${securityNote}` : ""}</p>
        <button disabled={securityDisabled || busy === "sessions"}
          onClick={() => { if (confirm("Sign out on all devices? You will need to log in again here too.")) void run("sessions", async () => { await store.signOutEverywhere(); logout(); router.push("/login"); }, "Signed out everywhere."); }}
          className="btn-outline mt-4 disabled:opacity-50">{busy === "sessions" ? "Signing out…" : "Sign out everywhere"}</button>
      </div>

      <div className="card border-red-300 p-5 ring-1 ring-red-200 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title !text-red-600">Danger zone — delete account</h2>
          <span className="badge-red">Permanent</span>
        </div>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          Deleting your account is permanent. Your wallet balance ({fmt(balance)}) and {activeCount} active number{activeCount === 1 ? "" : "s"} will be lost — spend or use them first. This cannot be undone.
          {securityDisabled ? ` ${securityNote}` : ""}
        </p>
        <form onSubmit={(e) => { e.preventDefault(); if (deleteConfirm !== "DELETE") { setNotify("Type DELETE to confirm account deletion."); return; } void run("delete", async () => { await store.deleteAccount(deletePw); logout(); router.push("/"); }, "Account deleted."); }} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="label">Password
            <input type="password" required value={deletePw} onChange={(e) => setDeletePw(e.target.value)} disabled={securityDisabled} className="input mt-1.5" autoComplete="current-password" />
          </label>
          <label className="label">Type DELETE to confirm
            <input required value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} disabled={securityDisabled} placeholder="DELETE" className="input mt-1.5" />
          </label>
          <button disabled={securityDisabled || busy === "delete" || deleteConfirm !== "DELETE"} className="rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2">
            {busy === "delete" ? "Deleting…" : "Delete my account permanently"}
          </button>
        </form>
      </div>
    </div>
  );
}
