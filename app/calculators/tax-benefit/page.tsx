import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { TaxBenefitCalculator, TaxBenefitCalculatorFromUrl } from "@/components/calculators/tools/tax-benefit-calculator";

export const metadata: Metadata = {
  title: "Tax benefit estimator",
  description: "Estimate tax saved on home and education loans under Sections 24(b), 80C and 80E.",
};

export default function Page() {
  return (
    <CalcPage title="Tax benefit estimator" intro="An indicative estimate of the tax your loan can save under the old regime.">
      <Suspense fallback={<TaxBenefitCalculator initial={{}} />}>
        <TaxBenefitCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
