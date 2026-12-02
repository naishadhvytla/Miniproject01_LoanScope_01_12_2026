import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { PrepaymentCalculator, PrepaymentCalculatorFromUrl } from "@/components/calculators/tools/prepayment-calculator";

export const metadata: Metadata = {
  title: "Prepayment calculator",
  description: "See how much interest a part-prepayment saves, whether you reduce your EMI or your tenure.",
};

export default function Page() {
  return (
    <CalcPage title="Prepayment calculator" intro="Paying extra on your loan cuts interest. Compare finishing early with keeping the end date and lowering the EMI.">
      <Suspense fallback={<PrepaymentCalculator initial={{}} />}>
        <PrepaymentCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
