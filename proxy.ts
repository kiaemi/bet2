import { NextResponse, type NextRequest } from "next/server";
import { isDashboardAuthorized } from "./lib/dashboard-auth";

export function proxy(request: NextRequest) {
  if (!process.env.DASHBOARD_PASSWORD || isDashboardAuthorized(request)) return NextResponse.next();

  return new NextResponse("Dashboard access requires authentication.", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="Aviator Round Monitor", charset="UTF-8"',
      "Cache-Control": "private, no-store",
    },
  });
}

export const config = {
  matcher: ["/", "/history/:path*", "/repeats/:path*", "/api/dashboard", "/api/collector", "/api/history", "/api/repeats", "/api/export"],
};
