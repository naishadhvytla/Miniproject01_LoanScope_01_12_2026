// Generates supabase/seed.sql from catalogue.ts.
// Usage (from repo root): pnpm seed:generate
//
// The generated SQL is committed so `supabase db reset` works without Node.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogue } from "./catalogue.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "seed.sql");

/** Escape a value as a SQL string literal. */
const lit = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const json = (value: unknown): string => `${lit(JSON.stringify(value))}::jsonb`;

const lines: string[] = [
  "-- =============================================================================",
  "-- GENERATED FILE — do not edit by hand.",
  "-- Source: supabase/catalogue/catalogue.ts (run `pnpm seed:generate`).",
  "-- Seeds the 4 loan categories and every product listed in PRD §6.",
  "-- =============================================================================",
  "",
  "begin;",
  "",
];

// Validate the catalogue before writing anything.
const slugs = new Set<string>();
for (const category of catalogue) {
  for (const product of category.products) {
    if (slugs.has(product.slug)) throw new Error(`Duplicate product slug: ${product.slug}`);
    slugs.add(product.slug);
    if (product.kind === "guide" && !product.parent) {
      throw new Error(`Guide ${product.slug} needs a parent product`);
    }
    if (product.kind === "product") {
      const r = product.rules as { min_amount: number; max_amount: number; base_rate_min: number; base_rate_max: number };
      if (r.min_amount > r.max_amount) throw new Error(`${product.slug}: min_amount > max_amount`);
      if (r.base_rate_min > r.base_rate_max) throw new Error(`${product.slug}: base_rate_min > base_rate_max`);
    }
  }
}

catalogue.forEach((category, categoryIndex) => {
  lines.push(`-- ${category.name}`);
  lines.push(
    "insert into public.loan_categories (slug, name, icon, tagline, description, sort_order) values (" +
      [lit(category.slug), lit(category.name), lit(category.icon), lit(category.tagline), lit(category.description), categoryIndex].join(", ") +
      ")\non conflict (slug) do update set name = excluded.name, icon = excluded.icon, tagline = excluded.tagline, description = excluded.description, sort_order = excluded.sort_order;",
  );

  category.products.forEach((product, productIndex) => {
    lines.push(
      'insert into public.loan_products (category_id, slug, name, "group", kind, parent_id, description, rules, content, sort_order)\n' +
        `select c.id, ${lit(product.slug)}, ${lit(product.name)}, ${lit(product.group)}, ${lit(product.kind)}, ` +
        (product.parent ? `(select id from public.loan_products where slug = ${lit(product.parent)}), ` : "null, ") +
        `${lit(product.description)}, ${json(product.rules)}, ${json(product.content)}, ${productIndex}\n` +
        `from public.loan_categories c where c.slug = ${lit(category.slug)}\n` +
        'on conflict (slug) do update set name = excluded.name, "group" = excluded."group", kind = excluded.kind, ' +
        "parent_id = excluded.parent_id, description = excluded.description, rules = excluded.rules, content = excluded.content, sort_order = excluded.sort_order;",
    );
  });
  lines.push("");
});

const guides = catalogue.flatMap((c) => c.products).filter((p) => p.kind === "guide");
const parentIndex = new Map(catalogue.flatMap((c) => c.products).map((p, i) => [p.slug, i]));
for (const guide of guides) {
  // Parents must be inserted before their guides (they are, in catalogue order).
  const parentAt = parentIndex.get(guide.parent!);
  if (parentAt === undefined || parentAt > parentIndex.get(guide.slug)!) {
    throw new Error(`Guide ${guide.slug}: parent ${guide.parent} must exist and come first`);
  }
}

lines.push("", "commit;", "");
writeFileSync(out, lines.join("\n"));

const total = catalogue.reduce((n, c) => n + c.products.length, 0);
console.log(`Wrote ${out}: ${catalogue.length} categories, ${total} products (${guides.length} guides).`);
