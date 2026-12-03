import type { ProductContent, ProductRules } from "./rules";

export type ProductGroup = "overview" | "by_amount" | "by_type" | "by_need" | "by_schemes" | "by_profession";

export const groupLabels: Record<ProductGroup, string> = {
  overview: "Overview",
  by_amount: "By amount",
  by_type: "By type",
  by_need: "By need",
  by_schemes: "By schemes",
  by_profession: "By profession",
};

/** Display order of mega-menu columns (PRD §6/§17). */
export const groupOrder: ProductGroup[] = ["overview", "by_amount", "by_type", "by_need", "by_schemes", "by_profession"];

export type ProductSummary = {
  slug: string;
  name: string;
  group: ProductGroup;
  kind: "product" | "guide";
};

export type CategoryWithProducts = {
  slug: string;
  name: string;
  icon: string;
  tagline: string;
  description: string;
  products: ProductSummary[];
};

export type ProductDetail = ProductSummary & {
  description: string;
  rules: ProductRules | null;
  content: ProductContent;
  category: { slug: string; name: string };
  parent: { slug: string; name: string } | null;
};
