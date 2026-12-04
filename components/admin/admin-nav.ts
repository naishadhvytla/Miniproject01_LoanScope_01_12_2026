export const adminLinks = [
  { href: "/admin", label: "Overview", adminOnly: false },
  { href: "/admin/applications", label: "Applications", adminOnly: false },
  { href: "/admin/reports", label: "Report reviews", adminOnly: false },
  { href: "/admin/support", label: "Support", adminOnly: false },
  { href: "/admin/products", label: "Products", adminOnly: true },
  { href: "/admin/knowledge", label: "Knowledge base", adminOnly: true },
  { href: "/admin/models", label: "Models", adminOnly: true },
  { href: "/admin/ai", label: "AI models", adminOnly: true },
  { href: "/admin/audit", label: "Audit log", adminOnly: true },
  { href: "/admin/users", label: "Users", adminOnly: true },
] as const;
