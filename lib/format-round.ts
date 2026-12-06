export function displayMultiplier(multiplier: string) {
  const [whole, fraction = ""] = multiplier.split(".");
  return `${whole}.${fraction.replace(/0+$/, "").padEnd(2, "0")}×`;
}

export function displayTimestamp(timestamp: string) {
  const [date, time] = timestamp.replace(/Z$/, "").split("T");
  const [hour, fraction = ""] = time.split(".");
  return { date, time: `${hour}.${fraction.replace(/0+$/, "").padEnd(3, "0")}` };
}
