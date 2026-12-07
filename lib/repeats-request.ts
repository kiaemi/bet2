export function readRepeatsQuery(
  page: string | string[] | null | undefined,
  multiplier: string | string[] | null | undefined,
  view: string | string[] | null | undefined,
) {
  const search = typeof multiplier === "string" ? multiplier.trim().replace(/\s*[x×]$/i, "") : "";
  if (Array.isArray(page) || (page && !/^[1-9]\d{0,6}$/.test(page))) {
    return { error: "Enter a valid page number." } as const;
  }
  if (Array.isArray(multiplier) || (search && !/^\d{1,20}(\.\d{1,30})?$/.test(search))) {
    return { error: "Enter a multiplier such as 1.40." } as const;
  }
  if (view != null && view !== "all" && view !== "repeated") {
    return { error: "Choose all multipliers or repeated only." } as const;
  }
  return { page: Number(page || 1), multiplier: search || null, repeatedOnly: view === "repeated" };
}
