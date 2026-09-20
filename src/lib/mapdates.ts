export type MapRange = [string, string];

/** Base or tail calendar from the 2026 Fixed Wing Daily Report. */
export type MapCal = {
  mp?: MapRange[];
  do?: string[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function ymdParts(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3] };
}

export function ymdInZone(when: Date, tz?: string): string {
  return when.toLocaleDateString("en-CA", tz ? { timeZone: tz } : undefined);
}

export function fmtMapDay(iso: string, withYear = false): string {
  const p = ymdParts(iso);
  if (!p) return iso;
  const s = `${MONTHS[p.m - 1]} ${p.d}`;
  return withYear ? `${s}, ${p.y}` : s;
}

function weekdayName(iso: string): string {
  const p = ymdParts(iso);
  if (!p) return "";
  return WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d, 12)).getUTCDay()];
}

function dayDiff(a: string, b: string): number {
  const pa = ymdParts(a);
  const pb = ymdParts(b);
  if (!pa || !pb) return NaN;
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

export function mapWindow(h: MapCal): { open: string; close: string } | null {
  if (!h.mp || !h.mp.length) return null;
  return { open: h.mp[0][0], close: h.mp[h.mp.length - 1][1] };
}

export function onMap(h: MapCal, when: Date = new Date(), tz?: string): boolean | null {
  if (h.mp == null) return null;
  if (!h.mp.length) return false;
  const day = ymdInZone(when, tz);
  return h.mp.some(([a, c]) => day >= a && day <= c);
}

export function isDayOff(h: MapCal, when: Date = new Date(), tz?: string): boolean {
  if (!h.do?.length) return false;
  return h.do.includes(ymdInZone(when, tz));
}

export function mapDatesLabel(h: MapCal): string | null {
  if (h.mp && !h.mp.length) return "no MAP days listed";
  const w = mapWindow(h);
  if (!w) return null;
  const sameYear = w.open.slice(0, 4) === w.close.slice(0, 4);
  const open = fmtMapDay(w.open, !sameYear);
  const close = fmtMapDay(w.close, true);
  if (w.open === w.close) return open;
  return `${open} – ${close}`;
}

/** Collapse weekly rest days (e.g. every Wednesday) into a short label. */
export function compactDaysOff(dates: string[]): string {
  const runs: { start: string; end: string; n: number; wd: string }[] = [];
  for (const d of dates) {
    const wd = weekdayName(d);
    const last = runs[runs.length - 1];
    if (last && last.wd === wd && dayDiff(last.end, d) === 7) {
      last.end = d;
      last.n++;
    } else {
      runs.push({ start: d, end: d, n: 1, wd });
    }
  }
  return runs
    .map((r) => {
      const sameYear = r.start.slice(0, 4) === r.end.slice(0, 4);
      if (r.n === 1) return fmtMapDay(r.start, true);
      if (r.n === 2) return `${fmtMapDay(r.start)}, ${fmtMapDay(r.end, true)}`;
      return `${r.wd}s, ${fmtMapDay(r.start, !sameYear)} – ${fmtMapDay(r.end, true)}`;
    })
    .join("; ");
}

export function daysOffLabel(h: MapCal): string | null {
  if (h.do == null) return null;
  if (!h.do.length) return "no days off listed";
  return compactDaysOff(h.do);
}

export function mapClosedNote(h: MapCal, when: Date = new Date(), tz?: string): string | null {
  const open = onMap(h, when, tz);
  if (open !== false) return null;
  if (h.mp && !h.mp.length) return "Closed — no MAP days on the 2026 daily report.";
  const w = mapWindow(h);
  if (!w) return null;
  const day = ymdInZone(when, tz);
  if (day < w.open) return `Closed — MAP starts ${fmtMapDay(w.open, true)}.`;
  if (day > w.close) return `Closed — MAP ended ${fmtMapDay(w.close, true)}.`;
  return `Closed — off MAP today. 2026 MAP ${fmtMapDay(w.open)} – ${fmtMapDay(w.close, true)} (gaps in the daily report).`;
}

export function tankerMapNote(h: MapCal, when: Date = new Date(), tz?: string): string | null {
  if (isDayOff(h, when, tz)) return "Day off today.";
  const open = onMap(h, when, tz);
  if (open !== false) return null;
  if (h.mp && !h.mp.length) return "Off MAP — no MAP days on the 2026 daily report.";
  const w = mapWindow(h);
  if (!w) return null;
  const day = ymdInZone(when, tz);
  if (day < w.open) return `Off MAP — MAP starts ${fmtMapDay(w.open, true)}.`;
  if (day > w.close) return `Off MAP — MAP ended ${fmtMapDay(w.close, true)}.`;
  return `Off MAP today. 2026 MAP ${fmtMapDay(w.open)} – ${fmtMapDay(w.close, true)}.`;
}
