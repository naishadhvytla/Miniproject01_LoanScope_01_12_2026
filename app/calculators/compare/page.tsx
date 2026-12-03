import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { CompareCalculator, CompareCalculatorFromUrl } from "@/components/calculators/tools/compare-calculator";

export const metadata: Metadata = {
  title: "Loan comparison",
  description: "Compare up to 3 loan offers side by side: EMI, total interest, fees, total cost and APR.",
};

export default function Page() {
  return (
    <CalcPage title="Loan comparison" intro="Enter up to three offers. Fees are included, so the cheapest loan is the one that really costs least.">
      <Suspense fallback={<CompareCalculator initial={{}} />}>
        <CompareCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
