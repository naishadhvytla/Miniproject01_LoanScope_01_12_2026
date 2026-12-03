import Link from "next/link";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <Container className="max-w-xl py-24 text-center">
      <h1 className="text-3xl font-semibold">This page does not exist</h1>
      <p className="mt-3 text-muted-foreground">
        The link may be old, or the page may not be built yet. Start from the home page or browse loans by category.
      </p>
      <Link href="/" className={`${buttonVariants()} mt-8`}>
        Go to the home page
      </Link>
    </Container>
  );
}
