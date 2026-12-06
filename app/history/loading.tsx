import { DashboardHeader } from "@/components/dashboard-header";

export default function HistoryLoading() {
  return (
    <>
      <DashboardHeader section="Round history" />
      <main className="main-content">
        <div className="overview-heading"><h1>Round history</h1></div>
        <div className="panel history-placeholder" role="status">Loading rounds…</div>
      </main>
    </>
  );
}
