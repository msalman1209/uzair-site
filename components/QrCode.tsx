"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** Client-side QR of an exact string (deposit address / otpauth URL).
 *  Generated locally with the `qrcode` package — nothing is sent out. */
export default function QrCode({ value, size = 176, label }: { value: string; size?: number; label?: string }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    QRCode.toDataURL(value, { width: size * 2, margin: 1 })
      .then((url) => { if (!cancelled) setSrc(url); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [value, size]);
  if (failed) return <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">QR code unavailable — copy the value below instead.</p>;
  if (!src) return <div aria-hidden className="mx-auto animate-pulse rounded-2xl bg-slate-100 ring-1 ring-slate-200" style={{ width: size, height: size }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={label || "QR code"} width={size} height={size} className="mx-auto rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200" />;
}
