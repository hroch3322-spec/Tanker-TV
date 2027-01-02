import { closestSupervision, type SupFix } from "./aerial";
import { ETE_ALLOW_MIN } from "./ete";
import { distNM, nearest } from "./geo";
import { esc } from "./html";
import { LOW_LIGHT_CITE, LOW_LIGHT_SOURCE, LOW_LIGHT_TEXT } from "./lowLightRule";
import { dropCutoff, fmtClock, solarTimes, type SolarTimes } from "./solar";

export const LOW_LIGHT_TAG = "Low light, supervision required";
export const NO_SUPERVISION = "No aerial supervision we can see would get there before the cutoff.";
const MIN = 60000;
const shift = (d: Date | null, m: number) => (d ? new Date(d.getTime() + m * MIN) : null);

export type LightWindow = { start: Date; end: Date; event: "Sunrise" | "Sunset" | null; at: Date | null };
export type DayLight = { start: Date; cutoff: Date; windows: LightWindow[]; tz: string; place?: string; alaska?: boolean; takeoff?: Date; land?: Date; sunrise?: Date | null; sunset?: Date | null; base?: Spot & { nm: number }; skipNote?: string };

type Spot = { c: string; n: string; la: number; lo: number; s?: boolean; off?: boolean };

/** SEATs use the sun at the nearest base that can load one. Unavailable bases are skipped unless they are the only choice. */
export function seatLight(bases: Spot[], fire: [number, number], when: Date, zoneOf: (la: number, lo: number) => string, alaskaAt: (la: number, lo: number) => boolean): DayLight | null {
  const able = bases.filter((b) => b.s && Number.isFinite(b.la) && Number.isFinite(b.lo));
  const open = able.filter((b) => !b.off);
  const pool = open.length ? open : able;
  const hit = nearest(fire[0], fire[1], pool, (b) => b.la, (b) => b.lo);
  if (!hit) return null;
  const skipped = !open.length ? null : nearest(fire[0], fire[1], able.filter((b) => b.off), (b) => b.la, (b) => b.lo);
  const skipNote = !open.length && hit.item.off
    ? `${hit.item.n} (${hit.item.c}) is unavailable and is the only base that can load a SEAT.`
    : skipped && skipped.d < hit.d
      ? `${skipped.item.n} (${skipped.item.c}) is closer but unavailable, so SEAT times use ${hit.item.n} (${hit.item.c}).`
      : "";
  const { la, lo, n, c } = hit.item;
  const sun = solarTimes(la, lo, when, zoneOf(la, lo));
  const alaska = alaskaAt(la, lo);
  const where = { base: { ...hit.item, nm: hit.d }, place: `${n} (${c})`, alaska, sunrise: sun.sunrise, sunset: sun.sunset, skipNote };
  // Flight is limited to official daylight. In Alaska drops must also be inside civil twilight.
  const flight = dayLight(sun, false);
  if (!flight) {
    // No sunrise: no official daylight. No sunset: no limit.
    const civil = alaska ? dayLight(sun, true) : null;
    return civil && { ...civil, ...where, takeoff: new Date(8.64e15), land: new Date(0) };
  }
  const later = (a: Date, b: Date | null) => (b && b > a ? b : a);
  const sooner = (a: Date, b: Date | null) => (b && b < a ? b : a);
  const start = alaska ? later(flight.start, sun.civilStart) : flight.start;
  const cutoff = alaska ? sooner(flight.cutoff, sun.civilEnd) : flight.cutoff;
  const windows = flight.windows.map((w) => ({ ...w, start: later(w.start, start), end: sooner(w.end, cutoff) }));
  return { start, cutoff, windows, tz: sun.tz, ...where, takeoff: flight.start, land: flight.cutoff };
}

export const SEAT_NOTE = "SEAT landing times are estimates: 10 minutes for the drop and landing, plus the flight at unloaded speed.";

/** Drop limits and low light periods. Null when the app has no limits for the day. */
export function dayLight(sun: SolarTimes, alaska: boolean): DayLight | null {
  const start = alaska ? sun.civilStart : shift(sun.sunrise, -30);
  const cutoff = dropCutoff(sun, alaska);
  if (!start || !cutoff) return null;
  if (!sun.sunrise || !sun.sunset) return { start, cutoff, tz: sun.tz, windows: [{ start, end: cutoff, event: null, at: null }] };
  const amEnd = shift(sun.sunrise, 30)!, pmStart = shift(sun.sunset, -30)!;
  return {
    start, cutoff, tz: sun.tz,
    windows: [
      { start, end: amEnd < cutoff ? amEnd : cutoff, event: "Sunrise", at: sun.sunrise },
      { start: pmStart > start ? pmStart : start, end: cutoff, event: "Sunset", at: sun.sunset },
    ],
  };
}

/** Latest time over the fire that still leaves time to land by pumpkin. */
const leaveBy = (day: DayLight, nm: number, kt: number) => new Date(+(day.land ?? day.cutoff) - ((nm / kt) * 60 + ETE_ALLOW_MIN) * MIN);

/** Landing limits for a SEAT. Limits only, never a prediction of where it goes. */
export function seatReturn(day: DayLight, arr: Date, from: Spot, fromNm: number, kt: number, withZone = false) {
  const near = day.base!;
  const same = near.c === from.c;
  const home = `${from.n} (${from.c})`;
  const clock = (d: Date) => fmtClock(d, day.tz, true);
  void withZone;
  const last = leaveBy(day, same ? fromNm : near.nm, kt);
  const land = day.land ?? day.cutoff;
  const back = leaveBy(day, fromNm, kt);
  const lines = [`Must be over the fire by ${clock(last)} to land at ${day.place} by pumpkin, ${clock(land)}`];
  if (!same) lines.push(`By ${clock(back)} to get back to ${home}`);
  const late = arr > last;
  return { last, late, lines, warn: !late && arr > back ? `Can't get back to ${home} by pumpkin. Would have to stay at ${day.place}.` : "" };
}

export type Arrival = { kind: "ok" | "early" | "late" } | { kind: "low"; window: LightWindow };

/** Everything a SEAT row says about light. */
export function seatRow(day: DayLight, o: { now: Date; arr: Date; from: Spot; nm: number; kt: number; unloaded?: boolean; withZone?: boolean }) {
  const zoned = (d: Date) => fmtClock(d, day.tz, true);
  const out = { stop: "", low: false, lines: [] as string[], warn: "", last: undefined as Date | undefined };
  const land = day.land ?? day.cutoff;
  if (!day.sunset) return { ...out, stop: "No sunrise today, SEATs can't fly" };
  if (o.now < (day.takeoff ?? day.start)) return { ...out, stop: `Can't take off before ${zoned(day.takeoff ?? day.start)}` };
  if (o.unloaded) return o.arr > land ? { ...out, stop: `Arrives after pumpkin (${zoned(land)}), SEATs must be on the ground` } : out;
  const ret = seatReturn(day, o.arr, o.from, o.nm, o.kt, o.withZone);
  const lit = arrivalLight(day, o.arr);
  out.last = ret.last;
  out.low = lit.kind === "low" && !ret.late;
  if (o.arr > land) out.stop = `Arrives after pumpkin (${zoned(land)}), no drops`;
  else if (lit.kind === "late") out.stop = `Arrives after civil twilight (${zoned(day.cutoff)}), no drops`;
  else if (ret.late) out.stop = "Too late to land by pumpkin, no drops";
  const morning = +o.arr < (+day.start + +day.cutoff) / 2;
  if (morning && !out.stop) out.lines = [`Sunrise at ${day.place} is ${fmtClock(day.sunrise, day.tz, true)}`];
  else { out.lines = ret.lines; out.warn = ret.warn; }
  return out;
}

export function arrivalLight(day: DayLight | null, arr: Date): Arrival {
  if (!day) return { kind: "ok" };
  if (arr < day.start) return { kind: "early" };
  if (arr > day.cutoff) return { kind: "late" };
  const window = day.windows.find((w) => arr >= w.start && arr <= w.end);
  return window ? { kind: "low", window } : { kind: "ok" };
}

export function windowText(w: LightWindow, tz: string, place?: string): string {
  const span = `Here today${place ? " for SEATs" : ""}: ${fmtClock(w.start, tz, true)} to ${fmtClock(w.end, tz, true)}.`;
  const where = place || "the fire";
  return w.event ? `${span} ${w.event} at ${where} is ${fmtClock(w.at, tz, true)}.` : `${span} The sun doesn't rise at ${where} today.`;
}

/** `day` overrides the fire's times. `listed` is false when no such aircraft is on the roster. */
export type LightRow = { arr: Date; who: string; noDrops?: boolean; last?: Date; seat?: boolean; off?: boolean; onRamp?: boolean; listed?: boolean; day?: DayLight | null };
export type LowLight = { day: DayLight; quotes: string[]; here: string[]; first: LightRow | null };

/** What the banner says for these rows, or null when no usable row arrives in low light. */
export function lowLightFor(day: DayLight | null, rows: LightRow[], opts: { alaska: boolean; unloaded?: boolean }): LowLight | null {
  if (opts.unloaded) return null;
  const shown = rows.filter((r) => !r.off);
  const hits = shown.flatMap((r) => { const d = r.day === undefined ? day : r.day; const a = arrivalLight(d, r.arr); return a.kind === "low" && !r.noDrops ? [{ r, w: a.window, d: d! }] : []; }).sort((a, b) => +a.r.arr - +b.r.arr);
  if (!hits.length) return null;
  const quotes = [LOW_LIGHT_TEXT.supervision];
  if (opts.alaska) quotes.push(LOW_LIGHT_TEXT.alaska);
  if (shown.some((r) => r.seat)) quotes.push(LOW_LIGHT_TEXT.seat);
  const lasts = shown.filter((r) => r.seat && r.last).map((r) => +r.last!);
  const lastOver = lasts.length ? new Date(Math.max(...lasts)) : null;
  const here = [...new Set(hits.map((h) => h.d.place && lastOver && h.w.event === "Sunset"
    ? `Here today for SEATs: ${fmtClock(h.w.start, h.d.tz, true)} to ${fmtClock(lastOver, h.d.tz, true)}. On the ground by ${fmtClock(h.d.land ?? h.d.cutoff, h.d.tz, true)}.`
    : windowText(h.w, h.d.tz, h.d.place)))];
  const real = hits.filter((h) => h.r.listed !== false);
  const pick = real.find((h) => h.r.onRamp) ?? real[0];
  // One cutoff for the shared list: the fire's when a multi-engine row is in low light.
  const multi = hits.find((h) => !h.d.place);
  const shared = multi ? multi.d : lastOver && lastOver < hits[0].d.cutoff ? { ...hits[0].d, cutoff: lastOver } : hits[0].d;
  return { day: shared, quotes, here, first: pick ? pick.r : null };
}

export function lowLightBanner(ll: LowLight | null): string {
  if (!ll) return "";
  return `<div class="lowlight">${ll.quotes.map((q) => `<p class="llquote">“${esc(q)}”</p>`).join("")}<a class="llcite" href="${LOW_LIGHT_SOURCE.url}" target="_blank" rel="noopener noreferrer">${esc(LOW_LIGHT_CITE)}</a>${ll.here.map((h) => `<p class="llhere">${esc(h)}</p>`).join("")}</div>`;
}

export function lowLightText(ll: LowLight | null): string[] {
  return ll ? [...ll.quotes.map((q) => `“${q}”`), `${LOW_LIGHT_CITE} ${LOW_LIGHT_SOURCE.url}`, ...ll.here] : [];
}

export type SupArrival = { fix: SupFix; dist: number; eta: number; late: boolean; note: string };

/** Supervision by arrival. Those in time come first. */
export function supervisionArrivals(fixes: SupFix[], fire: [number, number], now: number, ll: LowLight): { rows: SupArrival[]; none: boolean } {
  const { cutoff, tz } = ll.day;
  const rows = closestSupervision(fixes.filter((f) => f.kind !== "HLCO"), fire[0], fire[1], Infinity)
    .filter((r) => r.eta != null)
    .map((r) => {
      const eta = r.eta!, arr = new Date(now + eta * MIN), at = fmtClock(arr, tz, true);
      const late = arr > cutoff;
      const wait = ll.first ? Math.round((+arr - +ll.first.arr) / MIN) : 0;
      const note = late ? `Arrives ${at}, after the ${fmtClock(cutoff, tz, true)} cutoff` : wait >= 1 ? `Arrives ${at}, ${wait} min after ${ll.first!.who}` : `Arrives ${at}`;
      return { fix: r.fix, dist: r.dist, eta, late, note };
    });
  return { rows, none: !rows.some((r) => !r.late) };
}
