import { timingSafeEqual } from "node:crypto";

export function isDashboardAuthorized(request: Request) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password) return false;
  const expected = Buffer.from(`Basic ${Buffer.from(`aviator:${password}`).toString("base64")}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
