const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function cleanDaysOff(dates: string[] | undefined): string[] {
  return [...new Set((dates || []).filter((d) => ISO.test(d)))].sort();
}

/** Save exactly the dates that were chosen. 7 day staffing is stored only when chosen. */
export function daysOffToSave(dates: string[], staff7: boolean): { do?: string[]; staff7?: boolean } {
  if (staff7) return { staff7: true, do: [] };
  const clean = cleanDaysOff(dates);
  if (!clean.length) return {};
  return { do: clean };
}

export function daysOffOutsideMap(dates: string[], ranges: [string, string][] | undefined): string[] {
  const windows = (ranges || []).filter((r) => r[0] && r[1]);
  if (!windows.length) return [];
  return cleanDaysOff(dates).filter((day) => !windows.some(([a, b]) => day >= a && day <= b));
}

function addDays(iso: string, days: number): string {
  const t = Date.parse(iso + "T12:00:00Z") + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Repeating pattern: `onDays` working days, then `offDays` days off, from start through end. */
export function patternDaysOff(start: string, end: string, onDays: number, offDays: number): string[] {
  if (!ISO.test(start) || !ISO.test(end) || start > end) return [];
  if (!(onDays >= 0) || !(offDays >= 1)) return [];
  const out: string[] = [];
  let day = start;
  let step = 0;
  const cycle = onDays + offDays;
  while (day <= end) {
    if (step % cycle >= onDays) out.push(day);
    day = addDays(day, 1);
    step += 1;
  }
  return out;
}

export function sameDaysOff(a: { do?: string[]; staff7?: boolean }, b: { do?: string[]; staff7?: boolean }): boolean {
  if (!!a.staff7 !== !!b.staff7) return false;
  return cleanDaysOff(a.do).join(",") === cleanDaysOff(b.do).join(",");
}

/**
 * Old weekday editor saved every matching weekday inside the MAP.
 * A later calendar edit is not treated as that damage.
 */
export function likelyOldDaysOffDamage(
  saved: { do?: string[]; staff7?: boolean },
  bundled: { do?: string[]; mp?: [string, string][] },
  expand: (weekdays: number[], ranges: [string, string][]) => string[],
  weekdaysOf: (dates: string[]) => number[],
): boolean {
  if (saved.staff7 || sameDaysOff(saved, bundled)) return false;
  const savedDates = cleanDaysOff(saved.do);
  if (!savedDates.length) return false;
  const expanded = cleanDaysOff(expand(weekdaysOf(bundled.do || []), bundled.mp || []));
  if (!expanded.length || expanded.join(",") === cleanDaysOff(bundled.do).join(",")) return false;
  return savedDates.join(",") === expanded.join(",");
}
