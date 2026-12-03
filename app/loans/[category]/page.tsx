import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryIcon } from "@/components/layout/category-icon";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { getCatalogue, getCategory } from "@/lib/catalogue/queries";
import { productPath } from "@/lib/catalogue/paths";
import { groupLabels, groupOrder } from "@/lib/catalogue/types";

export const revalidate = 3600;

export async function generateStaticParams() {
  const catalogue = await getCatalogue();
  return catalogue.map((c) => ({ category: c.slug }));
}

type Props = { params: Promise<{ category: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const category = await getCategory((await params).category);
  if (!category) return {};
  return { title: category.name, description: category.description };
}

export default async function CategoryPage({ params }: Props) {
  const category = await getCategory((await params).category);
  if (!category) notFound();

  return (
    <>
      <section className="border-b border-line bg-rail">
        <Container className="py-10 md:py-14">
          <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: category.name }]} />
          <div className="mt-6 flex items-start gap-4">
            <CategoryIcon name={category.icon} className="mt-1 size-9 shrink-0 text-accent" />
            <div className="max-w-2xl">
              <h1 className="text-4xl font-semibold">{category.name}</h1>
              <p className="mt-3 text-lg leading-relaxed text-muted-foreground">{category.description}</p>
              <Link href="/credit-report/upload" className={`${buttonVariants()} mt-6`}>
                Check my eligibility
              </Link>
            </div>
          </div>
        </Container>
      </section>

      <Container className="py-12">
        <div className="grid gap-12 md:grid-cols-2">
          {groupOrder.map((group) => {
            const items = category.products.filter((p) => p.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} aria-labelledby={`group-${group}`}>
                <h2 id={`group-${group}`} className="text-xl font-semibold">
                  {groupLabels[group]}
                </h2>
                <ul className="mt-4 divide-y divide-line border-y border-line">
                  {items.map((p) => (
                    <li key={p.slug}>
                      <Link
                        href={productPath(category.slug, p.slug)}
                        className="flex items-center justify-between gap-4 py-3.5 hover:text-accent"
                      >
                        <span className="font-medium">{p.name}</span>
                        {p.kind === "guide" && <span className="text-xs text-muted-foreground">Guide</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </Container>
    </>
  );
}
