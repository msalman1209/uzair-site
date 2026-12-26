import type { Metadata } from "next";
import { Inter, Sora } from "next/font/google";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
import StatusBanner from "@/components/StatusBanner";
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const sora = Sora({ subsets: ["latin"], variable: "--font-sora", weight: ["500", "600", "700", "800"] });
export const metadata: Metadata = { title: "NEXTPVA — Virtual Numbers for Instant OTP Verification", description: "VoIP and Non-VoIP numbers. Verified in seconds. One account, five servers plus All in One, live provider numbers." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className={`${inter.variable} ${sora.variable} font-sans`}><StoreProvider>{children}<StatusBanner /></StoreProvider></body></html>);
}
