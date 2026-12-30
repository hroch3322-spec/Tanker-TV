import { describe, expect, it } from "vitest";
import raw from "./fixtures/pms505-low-light.txt?raw";
import type { SupFix } from "../src/lib/aerial";
import { rankingBriefing } from "../src/lib/briefing";
import { arrivalLight, dayLight, lowLightBanner, lowLightFor, lowLightText, supervisionArrivals, windowText } from "../src/lib/lowLight";
import { LOW_LIGHT_CITE, LOW_LIGHT_TEXT as T } from "../src/lib/lowLightRule";
import { fmtClock, solarTimes } from "../src/lib/solar";

const MIN = 60000;
const POST: [number, number] = [33.4796, -101.5137];
const TZ = "America/Chicago";
const at = (d: Date, m: number) => new Date(+d + m * MIN);
const count = (s: string, x: string) => s.split(x).length - 1;

it("matches the text extracted from the PDF", () => {
  const L = new Map(raw.trim().split("\n").map((l) => [Number(l.split("|")[0]), l.slice(l.indexOf("|") + 1)]));
  const j = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => L.get(a + i)).join(" ");
  expect(`${T.daylight} ${T.supervision}`).toBe(j(8, 14));
  expect(T.alaska).toBe(j(16, 17));
  expect(T.seat).toBe(j(21, 22));
  expect(T.sunSource).toBe(j(23, 24));
});

describe("low light", () => {
  const now = Date.parse("2026-12-29T22:59:00Z");
  const sun = solarTimes(...POST, new Date(now), TZ);
  const day = dayLight(sun, false)!;
  const kind = (d: Date) => arrivalLight(day, d).kind;

  it("has the right edges", () => {
    const offs = [-31, -30, -29, 0, 29, 30, 31];
    expect(offs.map((m) => kind(at(sun.sunset!, m)))).toEqual(["ok", "low", "low", "low", "low", "low", "late"]);
    expect(offs.map((m) => kind(at(sun.sunrise!, m)))).toEqual(["early", "low", "low", "low", "low", "low", "ok"]);
  });

  it("shows one banner near Post, Texas", () => {
    const rows = [5, 25, 40, 120].map((m) => ({ arr: new Date(now + m * MIN), who: "T-" + m }));
    expect(rows.map((r) => kind(r.arr))).toEqual(["ok", "low", "low", "late"]);
    const ll = lowLightFor(day, rows, { alaska: false })!;
    const html = lowLightBanner(ll);
    expect(count(html, 'class="lowlight"')).toBe(1);
    expect(html).toContain(T.supervision);
    expect(html).not.toContain(T.sunSource);
    expect(html).toContain('target="_blank"');
    expect(ll.here[0]).toMatch(/^Here today: \d+:\d\d PM to \d+:\d\d PM CST\. Sunset at the fire is \d+:\d\d PM\.$/);
    const fix = (id: string, min: number, kind: SupFix["kind"] = "Air Attack"): SupFix => ({ id, kind, where: "", lat: POST[0] + (min / 60) * 240 / 60.04, lon: POST[1], spd: 240, gs: 240, airborne: true, launchMin: 0 });
    const s = supervisionArrivals([fix("late", 95), fix("mid", 38), fix("early", 10), fix("h", 5, "HLCO")], POST, now, ll);
    expect(s.rows.map((r) => r.fix.id)).toEqual(["early", "mid", "late"]);
    expect(s.rows[1].note).toMatch(/13 min after T-25$/);
    expect(s.rows[2]).toMatchObject({ late: true, note: `Arrives 6:34 PM, after the ${fmtClock(day.cutoff, TZ)} cutoff` });
    expect(supervisionArrivals([fix("late", 95)], POST, now, ll).none).toBe(true);
    expect(lowLightFor(day, rows, { alaska: false, unloaded: true })).toBe(null);
  });

  it("shows nothing at noon", () => {
    expect(lowLightBanner(lowLightFor(day, [{ arr: new Date("2026-12-29T18:30:00Z"), who: "x" }], { alaska: false }))).toBe("");
  });

  it("adds the Alaska and SEAT passages only when they apply", () => {
    const r = { arr: sun.sunset!, who: "x" };
    expect(lowLightFor(day, [r], { alaska: false })!.quotes).toEqual([T.supervision]);
    expect(lowLightFor(day, [{ ...r, seat: true }], { alaska: true })!.quotes).toEqual([T.supervision, T.alaska, T.seat]);
  });

  it("handles Alaska in June and December", () => {
    const ak = (la: number, lo: number, d: string) => { const s = solarTimes(la, lo, new Date(d), "America/Anchorage"); return { s, l: dayLight(s, true) }; };
    const june = ak(64.8, -147.7, "2026-06-21T20:00:00Z");
    expect(june.l).toBe(null);
    expect(arrivalLight(june.l, new Date("2026-06-22T10:00:00Z")).kind).toBe("ok");
    const dec = ak(64.8, -147.7, "2026-12-21T21:00:00Z");
    expect(dec.l!.cutoff).toEqual(dec.s.civilEnd);
    expect(arrivalLight(dec.l, at(dec.s.sunset!, 45)).kind).toBe("low");
    const dark = ak(71.3, -156.8, "2026-12-21T22:00:00Z");
    expect(dark.s.sunset).toBe(null);
    expect(arrivalLight(dark.l, at(dark.s.civilStart!, 20)).kind).toBe("low");
    expect(windowText(dark.l!.windows[0], dark.l!.tz)).toContain("doesn't rise");
  });

  it("uses the fire's own clock", () => {
    const s = solarTimes(46.4, -116.9, new Date(now), "America/Los_Angeles");
    expect(windowText(dayLight(s, false)!.windows[1], s.tz)).toContain("PST.");
  });

  it("puts the same words in the copied briefing", () => {
    const ll = lowLightFor(day, [{ arr: sun.sunset!, who: "x" }], { alaska: false })!;
    const text = rankingBriefing({ fire: POST, fireName: null, cls: "L", reqHL: false, reqFL: false, reqM: false, results: [], lowLight: lowLightText(ll) });
    for (const part of [T.supervision, LOW_LIGHT_CITE, ll.here[0]]) {
      expect(text).toContain(part);
      expect(lowLightBanner(ll)).toContain(part);
    }
  });
});
