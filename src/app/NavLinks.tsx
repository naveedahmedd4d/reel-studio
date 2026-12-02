"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/discover", label: "Discover" },
  { href: "/studio", label: "My Studio" },
  { href: "/reels", label: "Reels" },
  { href: "/settings", label: "Settings" },
] as const;

/** The main navigation. The page you are on is marked, so you always know where you are (a reel page counts as Reels). */
export function NavLinks() {
  const path = usePathname() ?? "";
  const here = (href: string) => path === href || path.startsWith(`${href}/`) || (href === "/reels" && path.startsWith("/reel/"));
  return (
    <nav className="nav" aria-label="Main">
      {LINKS.map((l) => <Link key={l.href} href={l.href} aria-current={here(l.href) ? "page" : undefined}>{l.label}</Link>)}
      <Link href="/new" className="nav-new" aria-current={path === "/new" ? "page" : undefined}>+ New reel</Link>
    </nav>
  );
}
