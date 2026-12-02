import type { ProductRules } from "@/lib/catalogue/rules";

/** Product families the ML models know (ml-service/app/models/schema.py). */
export type ProductFamily = "personal" | "business" | "home" | "lap" | "vehicle" | "two_wheeler" | "gold" | "education" | "micro";

/**
 * Map a catalogue product to its model family. The catalogue is organised by
 * category; "Other loans" products are told apart by collateral and slug.
 */
export function productFamily(categorySlug: string, productSlug: string, rules: Pick<ProductRules, "collateral_type">): ProductFamily {
  switch (categorySlug) {
    case "personal-loan":
      return "personal";
    case "business-loan":
      return "business";
    case "home-loan":
      return "home";
  }
  if (productSlug.includes("two-wheeler")) return "two_wheeler";
  if (productSlug.includes("education")) return "education";
  if (productSlug.includes("micro")) return "micro";
  switch (rules.collateral_type) {
    case "gold_jewellery":
      return "gold";
    case "vehicle_hypothecation":
      return "vehicle";
    case "residential_or_commercial_property":
    case "residential_property":
      return "lap";
  }
  return "personal";
}
