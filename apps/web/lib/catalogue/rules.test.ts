import { describe, expect, it } from "vitest";
import { catalogue } from "../../../../supabase/catalogue/catalogue";
import { productContentSchema, productRulesSchema } from "./rules";

// Guards the seed: every product in supabase/seed.sql must satisfy the
// runtime rules schema that the eligibility engine relies on.
const products = catalogue.flatMap((c) => c.products);

describe("catalogue seed", () => {
  it("has 4 categories and every PRD §6 entry", () => {
    expect(catalogue.map((c) => c.slug)).toEqual(["personal-loan", "business-loan", "home-loan", "other-loans"]);
    expect(products).toHaveLength(70);
  });

  it.each(products.filter((p) => p.kind === "product").map((p) => [p.slug, p] as const))(
    "%s has valid rules",
    (_slug, product) => {
      const result = productRulesSchema.safeParse(product.rules);
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    },
  );

  it.each(products.map((p) => [p.slug, p] as const))("%s has valid content", (_slug, product) => {
    expect(productContentSchema.safeParse(product.content).success).toBe(true);
  });

  it("uses unique slugs", () => {
    expect(new Set(products.map((p) => p.slug)).size).toBe(products.length);
  });
});
