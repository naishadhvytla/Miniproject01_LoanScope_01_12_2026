import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AssistantWidget } from "@/components/assistant/widget";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { ChunkReload } from "@/components/pwa/chunk-reload";
import { RegisterServiceWorker } from "@/components/pwa/register-sw";
import { publicEnv } from "@/lib/env";
import { inter, outfit } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(publicEnv.NEXT_PUBLIC_APP_URL),
  title: { default: "LoanScope — know what you can safely borrow", template: "%s | LoanScope" },
  description:
    "Upload your credit report and see your loan eligibility, safe borrowing amount, likely interest rate and the reasons behind each decision.",
  applicationName: "LoanScope",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/brand/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/brand/apple-touch-icon-180x180.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b192c" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${outfit.variable}`}>
      <body className="min-h-dvh antialiased">
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <AssistantWidget />
        <RegisterServiceWorker />
        <ChunkReload />
      </body>
    </html>
  );
}
