import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { HomeAffordabilityCalculator, HomeAffordabilityCalculatorFromUrl } from "@/components/calculators/tools/home-affordability-calculator";

export const metadata: Metadata = {
  title: "Home loan affordability",
  description: "Work out the home loan you can get from the property price, down payment, income and RBI loan-to-value limits.",
};

export default function Page() {
  return (
    <CalcPage title="Home loan affordability" intro="Three things cap a home loan: what you need, RBI loan-to-value limits and your income. See which one limits you.">
      <Suspense fallback={<HomeAffordabilityCalculator initial={{}} />}>
        <HomeAffordabilityCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
