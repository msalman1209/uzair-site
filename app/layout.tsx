import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
const inter = Inter({ subsets: ["latin"] });
export const metadata: Metadata = { title: "NEXTPVA — Virtual Numbers for Instant OTP Verification", description: "VoIP and Non-VoIP numbers. Verified in seconds. One account, four servers, thousands of numbers." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className={inter.className}><StoreProvider>{children}</StoreProvider></body></html>);
}
