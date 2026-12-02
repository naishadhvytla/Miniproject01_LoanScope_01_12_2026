import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Page-width wrapper: 1200px max with a 16px gutter on phones. */
export function Container({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mx-auto w-full max-w-[1200px] px-4 sm:px-6", className)} {...props} />;
}
