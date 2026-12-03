import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LoanScope: know what you can safely borrow",
    short_name: "LoanScope",
    description: "Check loan eligibility from your credit report, understand why, and track your EMIs.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#007a57",
    lang: "en-IN",
    categories: ["finance"],
    icons: [
      { src: "/brand/icon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Check eligibility", url: "/eligibility" },
      { name: "My EMIs", url: "/repayments" },
      { name: "Ask the assistant", url: "/assistant" },
    ],
  };
}
