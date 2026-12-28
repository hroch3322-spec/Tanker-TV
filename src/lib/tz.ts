/** IANA timezone for each ATBD base. Used so pumpkin / ETE clocks follow the fire, not the phone. */
export { BASE_TZ, tzFallback, tzFor } from "./tz-shared.mjs";

export function civilDate(when: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(when);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: g("year"), month: g("month"), day: g("day") };
}
