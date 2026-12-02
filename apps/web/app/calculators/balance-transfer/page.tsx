import type { Metadata } from "next";
import { Suspense } from "react";
import { CalcPage } from "@/components/calculators/calc-layout";
import { BalanceTransferCalculator, BalanceTransferCalculatorFromUrl } from "@/components/calculators/tools/balance-transfer-calculator";

export const metadata: Metadata = {
  title: "Balance transfer calculator",
  description: "See how much you save by moving your loan to a lower rate, after the new lender's fees.",
};

export default function Page() {
  return (
    <CalcPage title="Balance transfer calculator" intro="A lower rate only helps if the savings beat the switching costs. Check before you move your loan.">
      <Suspense fallback={<BalanceTransferCalculator initial={{}} />}>
        <BalanceTransferCalculatorFromUrl />
      </Suspense>
    </CalcPage>
  );
}
