"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { categoryPath, productPath } from "@/lib/catalogue/paths";
import { groupLabels, groupOrder, type CategoryWithProducts } from "@/lib/catalogue/types";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";

/**
 * Desktop "Loans" mega-menu (PRD §17): a light-grey rail of the 4 categories
 * on the left and the active category's grouped links on the right.
 *
 * Keyboard: the trigger toggles the panel, focusing a rail item switches the
 * right-hand panel, Tab continues into its links, Escape closes and returns
 * focus to the trigger.
 */
export function MegaMenu({ catalogue }: { catalogue: CategoryWithProducts[] }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(catalogue[0]?.slug ?? "");
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();

  // Close when navigating to another page.
  useEffect(() => setOpen(false), [pathname]);

  // Close on outside click and on Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Small delay before closing on mouse-out, so moving diagonally from the
  // trigger into the panel does not flicker it shut.
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };

  const category = catalogue.find((c) => c.slug === active) ?? catalogue[0];

  return (
    <div
      ref={rootRef}
      onPointerEnter={(e) => e.pointerType === "mouse" && (cancelClose(), setOpen(true))}
      onPointerLeave={(e) => e.pointerType === "mouse" && scheduleClose()}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(event) => {
          // A mouse has already opened the panel on hover, so a click keeps it
          // open. Touch and keyboard (Enter/Space) toggle it.
          const pointerType = (event.nativeEvent as PointerEvent).pointerType;
          setOpen((v) => (pointerType === "mouse" ? true : !v));
        }}
        className={cn(
          "inline-flex h-10 items-center gap-1 rounded-md px-3 text-[0.95rem] font-medium hover:text-accent",
          open && "text-accent",
        )}
      >
        Loans
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      <div
        id={panelId}
        hidden={!open}
        className="absolute inset-x-0 top-full z-40 border-t border-line bg-surface shadow-pop"
      >
        <div className="mx-auto flex max-w-[1200px]">
          <ul className="w-64 shrink-0 bg-rail py-3" aria-label="Loan categories">
            {catalogue.map((c) => {
              const isActive = c.slug === category?.slug;
              return (
                <li key={c.slug}>
                  <Link
                    href={categoryPath(c.slug)}
                    onFocus={() => setActive(c.slug)}
                    onPointerEnter={() => setActive(c.slug)}
                    aria-current={isActive ? "true" : undefined}
                    className={cn(
                      "relative flex items-center gap-3 px-5 py-3 text-[0.95rem] font-medium",
                      isActive
                        ? "bg-surface text-accent before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r before:bg-teal"
                        : "text-foreground hover:text-accent",
                    )}
                  >
                    <CategoryIcon name={c.icon} className="size-5" />
                    {c.name}
                  </Link>
                </li>
              );
            })}
          </ul>

          {category && (
            <div className="min-w-0 flex-1 px-8 py-6">
              <p className="mb-5 max-w-xl text-sm text-muted-foreground">{category.tagline}</p>
              <div className="grid grid-cols-4 gap-x-8 gap-y-6">
                {groupOrder.map((group) => {
                  const items = category.products.filter((p) => p.group === group);
                  if (items.length === 0) return null;
                  return (
                    <section key={group} aria-labelledby={`${panelId}-${group}`}>
                      <h3
                        id={`${panelId}-${group}`}
                        className="mb-2 font-sans text-sm font-semibold text-muted-foreground"
                      >
                        {groupLabels[group]}
                      </h3>
                      <ul className="space-y-1.5">
                        {items.map((p) => (
                          <li key={p.slug}>
                            <Link
                              href={productPath(category.slug, p.slug)}
                              className="text-sm text-foreground hover:text-accent hover:underline"
                            >
                              {p.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
