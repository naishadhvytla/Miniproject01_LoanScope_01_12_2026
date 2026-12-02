import "server-only";
import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { productContentSchema, productRulesSchema } from "./rules";
import type { CategoryWithProducts, ProductDetail, ProductGroup, ProductSummary } from "./types";

/**
 * Catalogue reads. The catalogue is public data, so these use the cookie-less
 * client and can run during static generation (product pages are SSG + ISR).
 * React's cache() dedupes calls within one render (header + page).
 */
export const getCatalogue = cache(async (): Promise<CategoryWithProducts[]> => {
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("loan_categories")
    .select('slug, name, icon, tagline, description, loan_products(slug, name, "group", kind, sort_order, active)')
    .order("sort_order");
  if (error) throw new Error(`Failed to load catalogue: ${error.message}`);

  return data.map((category) => ({
    slug: category.slug,
    name: category.name,
    icon: category.icon,
    tagline: category.tagline,
    description: category.description,
    products: [...category.loan_products]
      .filter((p) => p.active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(
        (p): ProductSummary => ({
          slug: p.slug,
          name: p.name,
          group: p.group as ProductGroup,
          kind: p.kind as ProductSummary["kind"],
        }),
      ),
  }));
});

export const getCategory = cache(async (slug: string) => {
  const catalogue = await getCatalogue();
  return catalogue.find((c) => c.slug === slug) ?? null;
});

export const getProduct = cache(async (slug: string): Promise<ProductDetail | null> => {
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("loan_products")
    .select(
      'slug, name, "group", kind, description, rules, content, category:loan_categories(slug, name), parent:parent_id(slug, name)',
    )
    .eq("slug", slug)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error(`Failed to load product ${slug}: ${error.message}`);
  // PostgREST embeds can be typed as object or array; normalise to one row.
  const category = one(data?.category);
  if (!data || !category) return null;

  return {
    slug: data.slug,
    name: data.name,
    group: data.group as ProductGroup,
    kind: data.kind as ProductDetail["kind"],
    description: data.description,
    rules: data.kind === "product" ? productRulesSchema.parse(data.rules) : null,
    content: productContentSchema.parse(data.content),
    category: { slug: category.slug, name: category.name },
    parent: one(data.parent),
  };
});

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
