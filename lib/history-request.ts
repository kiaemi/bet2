export function readHistoryRequest(request: Request) {
  const params = new URL(request.url).searchParams;
  const filter = params.get("outcome") ?? "all";
  const before = params.get("before");
  if (filter !== "all" && filter !== "win" && filter !== "loss" && filter !== "neutral") {
    return { error: "Unknown outcome filter." } as const;
  }
  if (before !== null && (!/^\d{1,19}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
    return { error: "Invalid page cursor." } as const;
  }
  return { filter, before, view: params.get("view") } as const;
}
