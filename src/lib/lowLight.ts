import { closestSupervision, type SupFix } from "./aerial";
import { esc } from "./html";
import { LOW_LIGHT_CITE, LOW_LIGHT_SOURCE, LOW_LIGHT_TEXT } from "./lowLightRule";
import { fmtClock, type SolarTimes } from "./solar";

export const LOW_LIGHT_TAG = "Low light, supervision required";
export const NO_SUPERVISION = "No aerial supervision we can see would get there before the cutoff.";
const MIN = 60000;
const shift = (d: Date | null, m: number) => (d ? new Date(d.getTime() + m * MIN) : null);

export type LightWindow = { start: Date; end: Date; event: "Sunrise" | "Sunset" | null; at: Date | null };
export type DayLight = { start: Date; cutoff: Date; windows: LightWindow[]; tz: string };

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

export type Arrival = { kind: "ok" | "early" | "late" } | { kind: "low"; window: LightWindow };

export function arrivalLight(day: DayLight | null, arr: Date): Arrival {
  if (!day) return { kind: "ok" };
  if (arr < day.start) return { kind: "early" };
  if (arr > day.cutoff) return { kind: "late" };
  const window = day.windows.find((w) => arr >= w.start && arr <= w.end);
  return window ? { kind: "low", window } : { kind: "ok" };
}

export function windowText(w: LightWindow, tz: string): string {
  const span = `Here today: ${fmtClock(w.start, tz)} to ${fmtClock(w.end, tz, true)}.`;
  return w.event ? `${span} ${w.event} at the fire is ${fmtClock(w.at, tz)}.` : `${span} The sun doesn't rise at the fire today.`;
}

export type LightRow = { arr: Date; who: string; seat?: boolean; off?: boolean; onRamp?: boolean };
export type LowLight = { day: DayLight; quotes: string[]; here: string[]; first: LightRow };

/** What the banner says for these rows, or null when no usable row arrives in low light. */
export function lowLightFor(day: DayLight | null, rows: LightRow[], opts: { alaska: boolean; unloaded?: boolean }): LowLight | null {
  if (!day || opts.unloaded) return null;
  const shown = rows.filter((r) => !r.off);
  const hits = shown.flatMap((r) => { const a = arrivalLight(day, r.arr); return a.kind === "low" ? [{ r, w: a.window }] : []; }).sort((a, b) => +a.r.arr - +b.r.arr);
  if (!hits.length) return null;
  const quotes = [LOW_LIGHT_TEXT.supervision];
  if (opts.alaska) quotes.push(LOW_LIGHT_TEXT.alaska);
  if (shown.some((r) => r.seat)) quotes.push(LOW_LIGHT_TEXT.seat);
  return { day, quotes, here: [...new Set(hits.map((h) => h.w))].map((w) => windowText(w, day.tz)), first: (hits.find((h) => h.r.onRamp) ?? hits[0]).r };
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
      const wait = Math.round((+arr - +ll.first.arr) / MIN);
      const note = late ? `Arrives ${at}, after the ${fmtClock(cutoff, tz)} cutoff` : wait >= 1 ? `Arrives ${at}, ${wait} min after ${ll.first.who}` : `Arrives ${at}`;
      return { fix: r.fix, dist: r.dist, eta, late, note };
    });
  return { rows, none: !rows.some((r) => !r.late) };
}
