import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { EmiCalculator, EmiCalculatorFromUrl } from "@/components/calculators/tools/emi-calculator";

export const metadata: Metadata = {
  title: "EMI calculator",
  description: "Work out your monthly EMI, total interest and full repayment schedule for any loan amount, rate and tenure.",
};

export default function Page() {
  return (
    <CalcPage title="EMI calculator" intro="See your monthly instalment, how much of it is interest, and how the loan reduces year by year.">
      {/* Static page; the URL's values are applied in the browser (shareable links). */}
      <Suspense fallback={<EmiCalculator initial={{}} />}>
        <EmiCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
