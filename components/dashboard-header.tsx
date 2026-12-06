import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export function DashboardHeader({ section, children }: { section: string; children?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="breadcrumb">
        <span>Aviator Monitor</span>
        <ChevronRight size={14} aria-hidden="true" />
        <strong>{section}</strong>
      </div>
      {children}
    </header>
  );
}
