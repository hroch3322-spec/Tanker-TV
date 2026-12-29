import { contractSpan, STATES, type StateContract } from "./roster-rules.mjs";

export type MapRange = [string, string];

/** Base or tail calendar from the Fixed Wing Daily Report. */
export type WeekRow = { days: number[]; from?: string };

export type MapCal = {
  mp?: MapRange[];
  do?: string[];
  wk?: WeekRow[];
  wkAdd?: string[];
  wkSkip?: string[];
  staff7?: boolean;
  /** State contracts. Aircraft only. */
  sc?: StateContract[];
};

export type MapStatus = "open" | "closed" | "missing" | "none";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Short labels, Sunday = 0, matching Date.getUTCDay. */
export const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekdaysIn(dates: string[]): number[] {
  const set = new Set<number>();
  for (const d of dates) {
    const p = ymdParts(d);
    if (!p) continue;
    set.add(new Date(Date.UTC(p.y, p.m - 1, p.d, 12)).getUTCDay());
  }
  return [...set].sort((a, b) => a - b);
}

/** Every selected weekday inside the MAP windows. No windows means this calendar year. */
export function daysOffFromWeekdays(weekdays: number[], ranges: MapRange[], year = new Date().getFullYear()): string[] {
  const windows = ranges.length ? ranges : [[`${year}-01-01`, `${year}-12-31`] as MapRange];
  const want = new Set(weekdays);
  const out: string[] = [];
  for (const [a, b] of windows) {
    let cur = Date.parse(a + "T12:00:00Z");
    const end = Date.parse(b + "T12:00:00Z");
    if (Number.isNaN(cur) || Number.isNaN(end)) continue;
    for (; cur <= end; cur += 86400000) {
      const dt = new Date(cur);
      if (!want.has(dt.getUTCDay())) continue;
      out.push(dt.toISOString().slice(0, 10));
    }
  }
  return out;
}

function ymdParts(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3] };
}

const ymdFormatters = new Map<string, Intl.DateTimeFormat>();

function ymdFormatter(tz?: string): Intl.DateTimeFormat {
  const key = tz || "";
  let formatter = ymdFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      ...(tz ? { timeZone: tz } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    ymdFormatters.set(key, formatter);
  }
  return formatter;
}

export function ymdInZone(when: Date, tz?: string): string {
  if (Number.isNaN(when.getTime())) return "Invalid Date";
  return ymdFormatter(tz).format(when);
}

export function yearInZone(when: Date = new Date(), tz?: string): string {
  return ymdInZone(when, tz).slice(0, 4);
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

function overlapsYear(range: MapRange, year: string): boolean {
  return range[0].slice(0, 4) <= year && range[1].slice(0, 4) >= year;
}

export function datesNotLoaded(when: Date = new Date(), tz?: string): string {
  return `${yearInZone(when, tz)} dates not loaded`;
}

export function daysOffNotLoaded(when: Date = new Date(), tz?: string): string {
  return `${yearInZone(when, tz)} days off not loaded`;
}

/** Open, closed, missing this year's dates, or no dates were ever entered. */
export function mapStatus(h: MapCal, when: Date = new Date(), tz?: string): MapStatus {
  if (h.mp == null) return "none";
  const day = ymdInZone(when, tz);
  const year = day.slice(0, 4);
  if (h.mp.some(([a, c]) => day >= a && day <= c)) return "open";
  if (h.mp.some(([a]) => a.slice(0, 4) === year)) return "closed";
  return "missing";
}

export function mapWindow(h: MapCal): { open: string; close: string } | null {
  if (!h.mp || !h.mp.length) return null;
  return { open: h.mp[0][0], close: h.mp[h.mp.length - 1][1] };
}

export function onMap(h: MapCal, when: Date = new Date(), tz?: string): boolean | null {
  const status = mapStatus(h, when, tz);
  if (status === "open") return true;
  if (status === "closed") return false;
  return null;
}

export const HOUSE_OPEN = "#2E7D4F";
export const HOUSE_CLOSED = "#C4281C";
export const HOUSE_MISSING = "#8A8478";

/** Green when open. Gray when this year's dates are not loaded or the base never had MAP dates. */
export function baseHouseColor(open: boolean | null, missing = false): string {
  if (missing || open == null) return HOUSE_MISSING;
  return open === true ? HOUSE_OPEN : HOUSE_CLOSED;
}

function weekdayOf(iso: string): number {
  const p = ymdParts(iso);
  if (!p) return -1;
  return new Date(Date.UTC(p.y, p.m - 1, p.d, 12)).getUTCDay();
}

function weekRowOn(rows: WeekRow[], day: string): WeekRow | null {
  let current: WeekRow | null = null;
  for (const row of rows) {
    if (!row.from || row.from <= day) current = row;
  }
  return current;
}

function insideMap(h: MapCal, day: string): boolean {
  return !!h.mp?.some(([a, c]) => day >= a && day <= c);
}

/** One shared day-off answer for every board. Records with only do dates keep the old date list. */
export function isDayOff(h: MapCal, when: Date = new Date(), tz?: string): boolean {
  if (h.staff7) return false;
  const day = ymdInZone(when, tz);
  if (h.wk) {
    if (h.wkSkip?.includes(day)) return false;
    const added = !!h.wkAdd?.includes(day);
    const row = weekRowOn(h.wk, day);
    const weekdayHit = !!row?.days.includes(weekdayOf(day));
    if (!added && !weekdayHit) return false;
    if (h.sc?.length) return insideMap(h, day) || h.sc.some((c) => day >= c.from && day <= c.to);
    if (h.mp == null) return true;
    if (mapStatus(h, when, tz) === "missing") return false;
    if (!h.mp.length) return false;
    return insideMap(h, day);
  }
  if (!h.do?.length) return false;
  return h.do.includes(day);
}

export function weekdayWords(days: number[]): string {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return [...new Set(days)].filter((day) => day >= 0 && day <= 6).sort((a, b) => a - b).map((day) => names[day]).join(", ");
}

/** First days of MAP windows that are also weekday days off. */
export function mapFirstDayNotes(h: MapCal): { day: string; text: string }[] {
  if (h.staff7 || !h.wk || (!h.mp?.length && !h.sc?.length)) return [];
  const notes: { day: string; text: string }[] = [];
  const starts: [string, string][] = [...(h.mp || []).map(([s]): [string, string] => [s, "MAP"]), ...(h.sc || []).map((c): [string, string] => [c.from, `${c.st} contract`])];
  for (const [start, what] of starts) {
    if (!ymdParts(start) || h.wkSkip?.includes(start)) continue;
    const row = weekRowOn(h.wk, start);
    const weekdayHit = !!row?.days.includes(weekdayOf(start));
    const added = !!h.wkAdd?.includes(start);
    if (!weekdayHit && !added) continue;
    notes.push({ day: start, text: `${DOW_SHORT[weekdayOf(start)]}, ${fmtMapDay(start)} is the first day of the ${what} and a day off.` });
  }
  return notes;
}

/** Skips added for a MAP first day that is no longer a first day. */
export function staleFirstDaySkips(skips: string[], starts: string[]): string[] {
  const keep = new Set(starts);
  return skips.filter((day) => !keep.has(day));
}

function everyWeekdayWords(days: number[]): string {
  const words = weekdayWords(days);
  return words ? words.split(", ").join(" and ") : "";
}

/** Federal windows plus state contracts, for days-off labels. */
function withContracts(h: MapCal): MapCal {
  return h.sc?.length ? { ...h, mp: [...(h.mp || []), ...h.sc.map((c): MapRange => [c.from, c.to])] } : h;
}
const whileOn = (h: MapCal) => (h.sc?.length ? "while on MAP or contract" : "while on MAP");

function labelDay(h: MapCal, when: Date, tz?: string): string {
  const today = ymdInZone(when, tz);
  if (!h.mp?.length) return today;
  if (h.mp.some(([a, c]) => today >= a && today <= c)) return today;
  const next = h.mp.filter((range) => range[0] > today).sort((a, b) => a[0].localeCompare(b[0]))[0];
  return next ? next[0] : today;
}

function changeInsideMap(h: MapCal, day: string): boolean {
  if (!h.mp?.length) return true;
  return h.mp.some(([a, c]) => day >= a && day <= c);
}

/** Row in effect on the label day, plus the next change that falls inside the MAP. */
export function weekdayOffLabel(cal: MapCal, when: Date = new Date(), tz?: string): string | null {
  const h = withContracts(cal);
  if (h.staff7) return "7 day staffing";
  if (!h.wk?.length) return null;
  const day = labelDay(h, when, tz);
  const row = weekRowOn(h.wk, day) || h.wk[0];
  const every = everyWeekdayWords(row?.days || []);
  let text = !every ? "no days off listed" : h.mp == null ? `Off every ${every}` : `Off every ${every} ${whileOn(h)}`;
  const coming = h.wk.find((item) => item.from && item.from > day && changeInsideMap(h, item.from));
  if (coming?.from) {
    const name = everyWeekdayWords(coming.days) || "no days off";
    text += `. ${name} starting ${fmtMapDay(coming.from)}.`;
  }
  return text;
}

/** Every weekday row, for the editor. */
export function weekdayRowsWords(cal: MapCal): string {
  const h = withContracts(cal);
  if (h.staff7) return "7 day staffing";
  if (!h.wk?.length) return "Days off not entered";
  return h.wk.map((row, index) => {
    const every = everyWeekdayWords(row.days) || "no days off";
    if (index === 0 || !row.from) return h.mp == null ? `Off every ${every}` : `Off every ${every} ${whileOn(h)}`;
    return `${every} starting ${fmtMapDay(row.from, true)}`;
  }).join(". ");
}

function rangeLabel(ranges: MapRange[]): string {
  const open = ranges[0][0];
  const close = ranges[ranges.length - 1][1];
  const sameYear = open.slice(0, 4) === close.slice(0, 4);
  const start = fmtMapDay(open, !sameYear);
  const end = fmtMapDay(close, true);
  if (open === close && ranges.length === 1) return start;
  return `${start} – ${end}`;
}

function windowsToShow(h: MapCal, when: Date, tz?: string): MapRange[] {
  const mp = h.mp || [];
  const day = ymdInZone(when, tz);
  const year = day.slice(0, 4);
  const next = String(Number(year) + 1);
  const thisYear = mp.filter((range) => overlapsYear(range, year));
  const nextYear = mp.filter((range) => overlapsYear(range, next));
  const yearOver = thisYear.length > 0 && thisYear.every((range) => day > range[1]);
  if (thisYear.length && !yearOver && mapStatus(h, when, tz) !== "missing") return thisYear;
  if (nextYear.length) return nextYear;
  return thisYear;
}

export function mapDatesLabel(h: MapCal, when: Date = new Date(), tz?: string): string | null {
  if (h.mp == null) return null;
  if (mapStatus(h, when, tz) === "missing") return datesNotLoaded(when, tz);
  const shown = windowsToShow(h, when, tz);
  if (!shown.length) return datesNotLoaded(when, tz);
  const years = new Set(shown.flatMap((range) => [range[0].slice(0, 4), range[1].slice(0, 4)]));
  if (years.size === 1) return rangeLabel(shown);
  return shown.map((range) => rangeLabel([range])).join("; ");
}

/** Board label. Empty dates are not 7 day staffing unless that choice was saved. */
export function daysOffLabel(h: MapCal, when: Date = new Date(), tz?: string): string | null {
  if (h.staff7) return "7 day staffing";
  if (h.wk) return weekdayOffLabel(h, when, tz);
  if (h.do == null) return "Days off not entered";
  if (!h.do.length) return "no days off listed";
  const year = yearInZone(when, tz);
  const days = h.do.filter((day) => day.slice(0, 4) === year);
  if (!days.length) return daysOffNotLoaded(when, tz);
  const seen: string[] = [];
  for (const d of [...days].sort()) {
    const wd = weekdayName(d);
    if (wd && !seen.includes(wd)) seen.push(wd);
  }
  return seen.length ? seen.join(", ") : "Days off not entered";
}

function nextWindow(h: MapCal, day: string): MapRange | null {
  const upcoming = (h.mp || []).filter((range) => range[0] > day).sort((a, b) => a[0].localeCompare(b[0]));
  return upcoming[0] || null;
}

export function mapClosedNote(h: MapCal, when: Date = new Date(), tz?: string): string | null {
  const status = mapStatus(h, when, tz);
  if (status === "missing") return datesNotLoaded(when, tz);
  if (status !== "closed") return null;
  const day = ymdInZone(when, tz);
  const next = nextWindow(h, day);
  if (next) return `Closed. MAP starts ${fmtMapDay(next[0], true)}.`;
  const shown = windowsToShow(h, when, tz);
  if (!shown.length) return "Closed.";
  const w = { open: shown[0][0], close: shown[shown.length - 1][1] };
  if (day < w.open) return `Closed. MAP starts ${fmtMapDay(w.open, true)}.`;
  if (day > w.close) return `Closed — MAP ended ${fmtMapDay(w.close, true)}.`;
  return `Closed — off MAP today. MAP ${fmtMapDay(w.open)} – ${fmtMapDay(w.close, true)} (gaps in the daily report).`;
}

export function tankerMapNote(h: MapCal, when: Date = new Date(), tz?: string): string | null {
  if (isDayOff(h, when, tz)) return "Day off today.";
  const status = mapStatus(h, when, tz);
  if (status === "missing") return datesNotLoaded(when, tz);
  if (status !== "closed") return null;
  const day = ymdInZone(when, tz);
  const next = nextWindow(h, day);
  if (next) return `Off MAP. MAP starts ${fmtMapDay(next[0], true)}.`;
  const shown = windowsToShow(h, when, tz);
  if (!shown.length) return "Off MAP.";
  const w = { open: shown[0][0], close: shown[shown.length - 1][1] };
  if (day < w.open) return `Off MAP — MAP starts ${fmtMapDay(w.open, true)}.`;
  if (day > w.close) return `Off MAP — MAP ended ${fmtMapDay(w.close, true)}.`;
  return `Off MAP today. MAP ${fmtMapDay(w.open)} – ${fmtMapDay(w.close, true)}.`;
}

export function missingThisYear(h: MapCal, when: Date = new Date(), tz?: string): boolean {
  return mapStatus(h, when, tz) === "missing";
}

export type DutyStatus = {
  federal: MapStatus;
  dayOff: boolean;
  /** State contracts running today. */
  contracts: StateContract[];
  /** On a state contract and not on federal MAP. */
  contractOnly: boolean;
  /** One per running contract, such as "TX". */
  states: string[];
  /** "Texas contract Jan 5 - Mar 31, 2027" */
  lines: string[];
  /** "Texas contract starts Jan 5, 2027." when nothing is running. */
  upcoming: string;
  /** "TX contract, check availability" when only on a state contract. */
  check: string;
  /** Duty words for the Tac Report. */
  duty: string;
};

/** The one answer every screen uses for an aircraft's federal MAP and state contracts. */
export function dutyStatus(h: MapCal, when: Date = new Date(), tz?: string): DutyStatus {
  const federal = mapStatus(h, when, tz);
  const dayOff = isDayOff(h, when, tz);
  const day = h.sc?.length ? ymdInZone(when, tz) : "";
  const contracts = (h.sc || []).filter((c) => day >= c.from && day <= c.to);
  const states = [...new Set(contracts.map((c) => c.st))];
  const contractOnly = states.length > 0 && federal !== "open";
  const name = (c: StateContract) => STATES[c.st] || c.st;
  const words = states.join("/") + " contract";
  const next = !states.length && federal !== "open" ? (h.sc || []).filter((c) => c.from > day).sort((a, b) => a.from.localeCompare(b.from))[0] : undefined;
  const plain = federal === "missing" ? datesNotLoaded(when, tz) : federal === "closed" ? "Off MAP" : federal === "open" ? "On MAP" : "—";
  return {
    federal,
    dayOff,
    contracts,
    contractOnly,
    states,
    lines: contracts.map((c) => `${name(c)} contract ${contractSpan(c)}`),
    upcoming: next ? `${name(next)} contract starts ${fmtMapDay(next.from, true)}.` : "",
    check: contractOnly ? `${words}, check availability` : "",
    duty: dayOff ? "Day off" : contractOnly ? words : states.length ? `On MAP · ${words}` : plain,
  };
}
