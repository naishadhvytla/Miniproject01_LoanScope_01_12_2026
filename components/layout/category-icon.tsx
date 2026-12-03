import { BriefcaseBusiness, House, Layers, Wallet, type LucideIcon } from "lucide-react";

// Explicit map instead of importing every Lucide icon by name, which would
// pull the whole icon set into the bundle.
const icons: Record<string, LucideIcon> = {
  wallet: Wallet,
  "briefcase-business": BriefcaseBusiness,
  house: House,
  layers: Layers,
};

export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = icons[name] ?? Layers;
  return <Icon className={className} strokeWidth={1.75} aria-hidden="true" />;
}
