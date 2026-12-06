import { DashboardHeader } from "@/components/dashboard-header";
import { RoundHistory } from "@/components/round-history";
import { getHistory } from "@/lib/dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Round History | Aviator Monitor" };

export default async function HistoryPage() {
  const firstPage = await getHistory().catch(() => null);
  return (
    <>
      <DashboardHeader section="Round history" />
      <main className="main-content page-enter">
        <div className="overview-heading"><h1>Round history</h1></div>
        <RoundHistory initial={firstPage} />
      </main>
    </>
  );
}
