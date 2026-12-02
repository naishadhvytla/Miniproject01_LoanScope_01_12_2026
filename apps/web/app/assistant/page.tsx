import type { Metadata } from "next";
import { AssistantChat } from "@/components/assistant/chat";
import { Container } from "@/components/layout/container";

export const metadata: Metadata = {
  title: "LoanScope Assistant",
  description: "Ask about loans, EMIs, eligibility and credit scores. Personal answers when you are signed in.",
};

export default function AssistantPage() {
  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">Ask the LoanScope Assistant</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Plain answers about loans and credit. Signed in, it can use your own eligibility results and credit report summary.
      </p>
      <div className="mt-8 max-w-3xl">
        <AssistantChat />
      </div>
    </Container>
  );
}
