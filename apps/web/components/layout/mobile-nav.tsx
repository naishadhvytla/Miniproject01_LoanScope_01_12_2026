"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Accordion, Dialog } from "radix-ui";
import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { categoryPath, productPath } from "@/lib/catalogue/paths";
import { groupLabels, groupOrder, type CategoryWithProducts } from "@/lib/catalogue/types";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";
import { primaryLinks } from "./nav-links";

/** Mobile navigation: a full-height drawer with one accordion per category. */
export function MobileNav({ catalogue }: { catalogue: CategoryWithProducts[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "lg:hidden")}>
        <Menu className="!size-6" aria-hidden="true" />
        <span className="sr-only">Open menu</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-navy/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col bg-surface shadow-pop data-[state=open]:animate-in data-[state=open]:slide-in-from-right"
          aria-describedby={undefined}
        >
          <div className="flex h-16 items-center justify-between border-b border-line px-4">
            <Dialog.Title asChild>
              <span>
                <Logo markClassName="size-7" />
              </span>
            </Dialog.Title>
            <Dialog.Close className={buttonVariants({ variant: "ghost", size: "icon" })}>
              <X className="!size-6" aria-hidden="true" />
              <span className="sr-only">Close menu</span>
            </Dialog.Close>
          </div>

          <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
            <Accordion.Root type="single" collapsible>
              {catalogue.map((category) => (
                <Accordion.Item key={category.slug} value={category.slug} className="border-b border-line">
                  <Accordion.Header>
                    <Accordion.Trigger className="group flex w-full items-center gap-3 px-3 py-3.5 text-left font-medium">
                      <CategoryIcon name={category.icon} className="size-5 text-accent" />
                      <span className="flex-1">{category.name}</span>
                      <ChevronDown
                        className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
                        aria-hidden="true"
                      />
                    </Accordion.Trigger>
                  </Accordion.Header>
                  <Accordion.Content className="overflow-hidden bg-rail px-3 pb-3">
                    <Link
                      href={categoryPath(category.slug)}
                      className="block py-2.5 text-sm font-medium text-accent"
                    >
                      All {category.name.toLowerCase()} options
                    </Link>
                    {groupOrder.map((group) => {
                      const items = category.products.filter((p) => p.group === group);
                      if (items.length === 0) return null;
                      return (
                        <div key={group} className="pt-2">
                          <p className="pb-1 text-xs font-semibold text-muted-foreground">{groupLabels[group]}</p>
                          <ul>
                            {items.map((p) => (
                              <li key={p.slug}>
                                <Link href={productPath(category.slug, p.slug)} className="block py-1.5 text-sm">
                                  {p.name}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </Accordion.Content>
                </Accordion.Item>
              ))}
            </Accordion.Root>

            <ul className="mt-2">
              {primaryLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="block px-3 py-3.5 font-medium">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="grid gap-2 border-t border-line p-4">
            <Link href="/credit-report/upload" className={buttonVariants({ size: "lg" })}>
              Check my eligibility
            </Link>
            <Link href="/login" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              Log in
            </Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
