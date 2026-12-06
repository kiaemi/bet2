import { Monitor } from "@/components/monitor";
import { getDashboard } from "@/lib/dashboard";
import type { Dashboard } from "@/lib/dashboard-types";

export const dynamic = "force-dynamic";

export default async function Page() {
  let dashboard: Dashboard | null = null;
  try {
    dashboard = await getDashboard("all", null, false);
  } catch {
    // The dashboard will retry the database connection through its polling route.
  }
  return <Monitor initial={dashboard} />;
}
