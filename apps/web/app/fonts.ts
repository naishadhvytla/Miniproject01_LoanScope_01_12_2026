import localFont from "next/font/local";

// Fonts are self-hosted from @fontsource packages: no request to Google at
// build or run time, and no layout shift (next/font sets size-adjust).
// Outfit is the closest open-licence match to the LoanScope wordmark.
export const inter = localFont({
  src: [
    { path: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", weight: "100 900" },
  ],
  variable: "--font-inter",
  display: "swap",
});

export const outfit = localFont({
  src: [
    { path: "../node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2", weight: "100 900" },
  ],
  variable: "--font-outfit",
  display: "swap",
});
