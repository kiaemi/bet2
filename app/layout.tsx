import type { Metadata } from "next";
import { Database, Plane } from "lucide-react";
import Link from "next/link";
import { DashboardNav } from "@/components/dashboard-nav";
import "@fontsource-variable/geist";
import "./globals.css";

export const metadata: Metadata = {
  title: "Aviator Monitor",
  description: "Track Aviator crash multipliers, round history, and loss cycles.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <Link href="/" className="brand">
              <span className="brand-mark"><Plane size={20} strokeWidth={2.2} aria-hidden="true" /></span>
              <span>Aviator<span className="brand-sub">MONITOR</span></span>
            </Link>
            <DashboardNav />
            <div className="sidebar-foot">
              <span className="sidebar-foot-icon"><Database size={16} aria-hidden="true" /></span>
              <div><strong>Round storage</strong><span>{process.env.DATABASE_URL ? "PostgreSQL" : "Sample mode"}</span></div>
            </div>
          </aside>
          <div className="workspace">{children}</div>
        </div>
      </body>
    </html>
  );
}
