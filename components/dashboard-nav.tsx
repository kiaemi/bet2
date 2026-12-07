"use client";

import { History, LayoutGrid, Repeat2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const pages = [
  { href: "/", label: "Overview", Icon: LayoutGrid },
  { href: "/history", label: "Round history", Icon: History },
  { href: "/repeats", label: "Repeats", Icon: Repeat2 },
];

export function DashboardNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Dashboard" className="sidebar-nav">
      {pages.map(({ href, label, Icon }) => (
        <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
          <Icon size={18} aria-hidden="true" /> {label}
        </Link>
      ))}
    </nav>
  );
}
