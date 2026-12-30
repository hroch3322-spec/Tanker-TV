import { closestSupervision, type SupFix } from "./aerial";
import { ETE_ALLOW_MIN } from "./ete";
import { distNM, nearest } from "./geo";
import { esc } from "./html";
import { LOW_LIGHT_CITE, LOW_LIGHT_SOURCE, LOW_LIGHT_TEXT } from "./lowLightRule";
import { fmtClock, solarTimes, type SolarTimes } from "./solar";

export const LOW_LIGHT_TAG = "Low light, supervision required";
export const NO_SUPERVISION = "No aerial supervision we can see would get there before the cutoff.";
const MIN = 60000;
const shift = (d: Date | null, m: number) => (d ? new Date(d.getTime() + m * MIN) : null);

export type LightWindow = { start: Date; end: Date; event: "Sunrise" | "Sunset" | null; at: Date | null };
export type DayLight = { start: Date; cutoff: Date; windows: LightWindow[]; tz: string; place?: string; alaska?: boolean; sunrise?: Date | null; sunset?: Date | null; base?: Spot & { nm: number } };

type Spot = { c: string; n: string; la: number; lo: number; s?: boolean };

/** SEATs use the sun at the nearest base that can load one. */
export function seatLight(bases: Spot[], fire: [number, number], when: Date, zoneOf: (la: number, lo: number) => string, alaskaAt: (la: number, lo: number) => boolean): DayLight | null {
  const hit = nearest(fire[0], fire[1], bases.filter((b) => b.s && Number.isFinite(b.la) && Number.isFinite(b.lo)), (b) => b.la, (b) => b.lo);
  if (!hit) return null;
  const { la, lo, n, c } = hit.item;
  const sun = solarTimes(la, lo, when, zoneOf(la, lo));
  const alaska = alaskaAt(la, lo);
  const day = dayLight(sun, alaska);
  return day && { ...day, base: { ...hit.item, nm: hit.d }, place: `${n} (${c})`, alaska, sunrise: sun.sunrise, sunset: sun.sunset };
}

/** "Sunset at Amarillo (AMA) is 5:42 PM" for a SEAT row. */
export function seatSunText(day: DayLight, arr: Date, withZone = false): string {
  const clock = (d: Date) => fmtClock(d, day.tz, withZone);
  const morning = +arr < (+day.start + +day.cutoff) / 2;
  if (day.alaska) return `${morning ? "Civil dawn" : "End of civil twilight"} at ${day.place} is ${clock(morning ? day.start : day.cutoff)}`;
  const at = morning ? day.sunrise : day.sunset;
  return `${morning ? "Sunrise" : "Sunset"} at ${day.place} is ${clock(at!)}`;
}

/** Drop limits and low light periods. Null when the app has no limits for the day. */
export function dayLight(sun: SolarTimes, alaska: boolean): DayLight | null {
  const start = alaska ? sun.civilStart : shift(sun.sunrise, -30);
  const cutoff = alaska ? sun.civilEnd : shift(sun.sunset, 30);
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
const leaveBy = (day: DayLight, nm: number, kt: number) => new Date(+day.cutoff - ((nm / kt) * 60 + ETE_ALLOW_MIN) * MIN);

/** Landing limits for a SEAT. Limits only, never a prediction of where it goes. */
export function seatReturn(day: DayLight, arr: Date, from: Spot, fromNm: number, kt: number, withZone = false) {
  const near = day.base!;
  const same = near.c === from.c;
  const home = `${from.n} (${from.c})`;
  const clock = (d: Date) => fmtClock(d, day.tz, withZone);
  const last = leaveBy(day, same ? fromNm : near.nm, kt);
  const back = leaveBy(day, fromNm, kt);
  const lines = [`Must be over the fire by ${clock(last)} to land at ${day.place} by pumpkin, ${clock(day.cutoff)}`];
  if (!same) lines.push(`By ${clock(back)} to get back to ${home}`);
  const late = arr > last;
  return { late, lines, warn: !late && arr > back ? `Can't get back to ${home} by pumpkin. Would have to stay at ${day.place}.` : "" };
}

export type Arrival = { kind: "ok" | "early" | "late" } | { kind: "low"; window: LightWindow };

export function arrivalLight(day: DayLight | null, arr: Date): Arrival {
  if (!day) return { kind: "ok" };
  if (arr < day.start) return { kind: "early" };
  if (arr > day.cutoff) return { kind: "late" };
  const window = day.windows.find((w) => arr >= w.start && arr <= w.end);
  return window ? { kind: "low", window } : { kind: "ok" };
}

export function windowText(w: LightWindow, tz: string, place?: string): string {
  const span = `Here today${place ? " for SEATs" : ""}: ${fmtClock(w.start, tz)} to ${fmtClock(w.end, tz, true)}.`;
  const where = place || "the fire";
  return w.event ? `${span} ${w.event} at ${where} is ${fmtClock(w.at, tz)}.` : `${span} The sun doesn't rise at ${where} today.`;
}

/** `day` overrides the fire's times. `listed` is false when no such aircraft is on the roster. */
export type LightRow = { arr: Date; who: string; noDrops?: boolean; seat?: boolean; off?: boolean; onRamp?: boolean; listed?: boolean; day?: DayLight | null };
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
  const here = [...new Set(hits.map((h) => windowText(h.w, h.d.tz, h.d.place)))];
  const real = hits.filter((h) => h.r.listed !== false);
  const pick = real.find((h) => h.r.onRamp) ?? real[0];
  // One cutoff for the shared list: the fire's when a multi-engine row is in low light.
  const shared = (hits.find((h) => !h.d.place) ?? hits[0]).d;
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
      const eta = r.eta!, arr = new Date(now + eta * MIN), at = fmtClock(arr, tz);
      const late = arr > cutoff;
      const wait = ll.first ? Math.round((+arr - +ll.first.arr) / MIN) : 0;
      const note = late ? `Arrives ${at}, after the ${fmtClock(cutoff, tz)} cutoff` : wait >= 1 ? `Arrives ${at}, ${wait} min after ${ll.first!.who}` : `Arrives ${at}`;
      return { fix: r.fix, dist: r.dist, eta, late, note };
    });
  return { rows, none: !rows.some((r) => !r.late) };
}
