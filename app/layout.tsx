import type { Metadata, Viewport } from "next";
import { Inter, Sora } from "next/font/google";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
import StatusBanner from "@/components/StatusBanner";
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const sora = Sora({ subsets: ["latin"], variable: "--font-sora", weight: ["500", "600", "700", "800"] });
export const viewport: Viewport = { themeColor: "#4f46e5" };
export const metadata: Metadata = { title: "NEXTPVA — Virtual Numbers for Instant OTP Verification", description: "VoIP and Non-VoIP numbers. Verified in seconds. One account, five servers plus All in One, live provider numbers." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // No-flash theme init: apply the persisted dark class before paint.
  const themeInit = `(function(){try{var t=localStorage.getItem("uzair-theme");if(t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark");}}catch(e){}})();`;
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeInit }} /></head>
      <body className={`${inter.variable} ${sora.variable} bg-white font-sans text-slate-900 antialiased`}>
        <StoreProvider>{children}<StatusBanner /></StoreProvider>
      </body>
    </html>
  );
}
