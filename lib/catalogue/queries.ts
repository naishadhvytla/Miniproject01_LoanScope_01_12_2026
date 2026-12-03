import "server-only";
import { cache } from "react";
import { catalogue as sourceCatalogue } from "@/db/catalogue/catalogue";
import { sql } from "@/lib/db";
import { productContentSchema, productRulesSchema } from "./rules";
import type { CategoryWithProducts, ProductDetail, ProductGroup, ProductSummary } from "./types";

/**
 * Catalogue reads from Postgres (admins can edit products there). If the
 * database is not reachable, for example while Voroa builds the site, the
 * same catalogue is read from db/catalogue (the source of db/seed.sql), so
 * static pages can still be generated.
 */
type ProductRow = {
  slug: string;
  name: string;
  group: string;
  kind: string;
  description: string;
  rules: unknown;
  content: unknown;
  category_slug: string;
  category_name: string;
  parent_slug: string | null;
  parent_name: string | null;
  sort_order: number;
};

async function loadFromDb() {
  const categories = await sql<{ slug: string; name: string; icon: string; tagline: string; description: string }>(
    "select slug, name, icon, tagline, description from public.loan_categories order by sort_order",
  );
  const products = await sql<ProductRow>(
    `select p.slug, p.name, p."group", p.kind, p.description, p.rules, p.content, p.sort_order,
            c.slug as category_slug, c.name as category_name, pp.slug as parent_slug, pp.name as parent_name
       from public.loan_products p
       join public.loan_categories c on c.id = p.category_id
       left join public.loan_products pp on pp.id = p.parent_id
      where p.active
      order by p.sort_order`,
  );
  return { categories, products };
}

function loadFromSource() {
  const categories = sourceCatalogue.map((c) => ({ slug: c.slug, name: c.name, icon: c.icon, tagline: c.tagline, description: c.description }));
  const products: ProductRow[] = sourceCatalogue.flatMap((c) =>
    c.products.map((p, i) => {
      const parent = p.parent ? c.products.find((x) => x.slug === p.parent) : undefined;
      return {
        slug: p.slug,
        name: p.name,
        group: p.group,
        kind: p.kind,
        description: p.description,
        rules: p.rules,
        content: p.content,
        sort_order: i,
        category_slug: c.slug,
        category_name: c.name,
        parent_slug: parent?.slug ?? null,
        parent_name: parent?.name ?? null,
      };
    }),
  );
  return { categories, products };
}

const loadAll = cache(async () => {
  try {
    return await loadFromDb();
  } catch (err) {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
      console.error("catalogue_db_unavailable", err instanceof Error ? err.message : err);
    }
    return loadFromSource();
  }
});

export const getCatalogue = cache(async (): Promise<CategoryWithProducts[]> => {
  const { categories, products } = await loadAll();
  return categories.map((category) => ({
    ...category,
    products: products
      .filter((p) => p.category_slug === category.slug)
      .map((p): ProductSummary => ({ slug: p.slug, name: p.name, group: p.group as ProductGroup, kind: p.kind as ProductSummary["kind"] })),
  }));
});

export const getCategory = cache(async (slug: string) => {
  const catalogue = await getCatalogue();
  return catalogue.find((c) => c.slug === slug) ?? null;
});

export const getProduct = cache(async (slug: string): Promise<ProductDetail | null> => {
  const { products } = await loadAll();
  const p = products.find((x) => x.slug === slug);
  if (!p) return null;
  return {
    slug: p.slug,
    name: p.name,
    group: p.group as ProductGroup,
    kind: p.kind as ProductDetail["kind"],
    description: p.description,
    rules: p.kind === "product" ? productRulesSchema.parse(p.rules) : null,
    content: productContentSchema.parse(p.content),
    category: { slug: p.category_slug, name: p.category_name },
    parent: p.parent_slug ? { slug: p.parent_slug, name: p.parent_name! } : null,
  };
});
