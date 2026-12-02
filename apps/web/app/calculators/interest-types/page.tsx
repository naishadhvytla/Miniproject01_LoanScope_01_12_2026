import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { InterestTypesCalculator, InterestTypesCalculatorFromUrl } from "@/components/calculators/tools/interest-types-calculator";

export const metadata: Metadata = {
  title: "Interest types explained",
  description: "Compare flat vs reducing balance, fixed vs floating rates, simple vs compound interest, and APR with fees.",
};

export default function Page() {
  return (
    <CalcPage title="Interest types explained" intro="The same headline rate can cost very different amounts. See how the way interest is charged changes what you pay.">
      <Suspense fallback={<InterestTypesCalculator initial={{}} />}>
        <InterestTypesCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
