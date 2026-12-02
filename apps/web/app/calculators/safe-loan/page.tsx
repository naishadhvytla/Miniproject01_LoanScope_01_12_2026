import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { SafeLoanCalculator, SafeLoanCalculatorFromUrl } from "@/components/calculators/tools/safe-loan-calculator";

export const metadata: Metadata = {
  title: "Safe loan estimator",
  description: "Find the EMI and loan amount your budget can carry comfortably, with safe, stretch and risky zones.",
};

export default function Page() {
  return (
    <CalcPage title="Safe loan estimator" intro="Work out how much you can borrow without stretching your budget, using the same income ratio lenders use.">
      <Suspense fallback={<SafeLoanCalculator initial={{}} />}>
        <SafeLoanCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
