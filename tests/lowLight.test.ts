import { describe, expect, it } from "vitest";
import raw from "./fixtures/pms505-low-light.txt?raw";
import type { SupFix } from "../src/lib/aerial";
import { rankingBriefing } from "../src/lib/briefing";
import { seatReturn, seatLight, seatSunText, arrivalLight, dayLight, lowLightBanner, lowLightFor, lowLightText, supervisionArrivals, windowText } from "../src/lib/lowLight";
import { LOW_LIGHT_CITE, LOW_LIGHT_TEXT as T } from "../src/lib/lowLightRule";
import { fmtClock, solarTimes } from "../src/lib/solar";

const MIN = 60000;
const POST: [number, number] = [33.4796, -101.5137];
const TZ = "America/Chicago";
const at = (d: Date, m: number) => new Date(+d + m * MIN);
const count = (s: string, x: string) => s.split(x).length - 1;

it("matches the text extracted from the PDF", () => {
  const L = new Map(raw.trim().split("\n").map((l) => [l.split("|")[0], l.slice(l.indexOf("|") + 1)]));
  expect(T.figSingle).toBe(L.get("fig1"));
  expect(T.figMulti).toBe(L.get("fig2"));
  const j = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => L.get(String(a + i))).join(" ");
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

describe("SEAT sun times", () => {
  const when = new Date("2026-12-29T22:00:00Z");
  const fire = dayLight(solarTimes(...POST, when, TZ), false)!;
  const east = { c: "ZZE", n: "Eastfield", la: 33.5, lo: -98.5, s: true };
  const closer = { c: "ZZL", n: "Latonly", la: 33.5, lo: -101.5, s: false };

  it("uses the nearest SEAT base", () => {
    const seat = seatLight([closer, east], POST, when, () => TZ, () => false)!;
    const arr = at(fire.cutoff, -5);
    expect(arrivalLight(fire, arr).kind).toBe("low");
    expect(arrivalLight(seat, arr).kind).toBe("late");
    expect(seatSunText(seat, arr)).toMatch(/^Sunset at Eastfield \(ZZE\) is \d+:\d\d PM$/);
    const early = at(seat.cutoff, -5);
    const ll = lowLightFor(fire, [{ arr: early, who: "LAT" }, { arr: early, who: "SEAT", seat: true, day: seat }], { alaska: false })!;
    expect(ll.here).toHaveLength(2);
    expect(ll.here[1]).toContain("Sunset at Eastfield (ZZE)");
    expect(ll.quotes).not.toContain(T.figSingle);
    expect(ll.quotes).not.toContain(T.figMulti);
  });

  it("uses the base's time zone and Alaska twilight", () => {
    const seat = seatLight([east], POST, when, () => "America/Denver", () => false)!;
    expect(seatSunText(seat, seat.cutoff, true)).toMatch(/PM MST$/);
    const ak = seatLight([{ c: "ZZA", n: "North", la: 64.8, lo: -147.7, s: true }], [64, -146], new Date("2026-12-21T21:00:00Z"), () => "America/Anchorage", () => true)!;
    expect(ak.cutoff).toEqual(solarTimes(64.8, -147.7, new Date("2026-12-21T21:00:00Z"), "America/Anchorage").civilEnd);
  });

  it("compares only with a type on the roster", () => {
    const now = +at(fire.cutoff, -50);
    const fix: SupFix = { id: "A", kind: "Air Attack", where: "", lat: POST[0] + 1, lon: POST[1], spd: 240, gs: 240, airborne: true, launchMin: 0 };
    const ghost = { arr: new Date(now + 5 * MIN), who: "B-737", listed: false };
    const note = (rows: object[]) => supervisionArrivals([fix], POST, now, lowLightFor(fire, rows as never, { alaska: false })!).rows[0].note;
    expect(note([ghost, { arr: new Date(now + 10 * MIN), who: "MD-87" }])).toMatch(/5 min after MD-87$/);
    expect(note([ghost])).toMatch(/^Arrives \d+:\d\d PM$/);
  });
});

describe("SEAT on the ground by pumpkin", () => {
  const near = { c: "ZZN", n: "Nearfield", la: 33.5, lo: -101.5, s: true };
  const far = { c: "ZZF", n: "Farfield", la: 35, lo: -101.5, s: true };
  const day = seatLight([near, far], [33.5, -101.5 + 0.5], new Date("2026-12-29T22:00:00Z"), () => TZ, () => false)!;
  // 120 kt: 30 NM takes 15 + 10 = 25 min, 90 NM takes 45 + 10 = 55 min.
  day.base!.nm = 30;
  const run = (m: number) => seatReturn(day, at(day.cutoff, -m), far, 90, 120);
  it("covers both, only the closest, and neither", () => {
    expect(run(60)).toMatchObject({ late: false, warn: "" });
    expect(run(60).lines).toEqual([`Must be over the fire by ${fmtClock(at(day.cutoff, -25), TZ)} to land at Nearfield (ZZN) by pumpkin, ${fmtClock(day.cutoff, TZ)}`, `By ${fmtClock(at(day.cutoff, -55), TZ)} to get back to Farfield (ZZF)`]);
    expect(run(40)).toMatchObject({ late: false, warn: "Can't get back to Farfield (ZZF) by pumpkin. Would have to stay at Nearfield (ZZN)." });
    expect(run(20)).toMatchObject({ late: true, warn: "" });
    expect(lowLightFor(null, [{ arr: at(day.cutoff, -20), who: "x", seat: true, day, noDrops: true }], { alaska: false })).toBe(null);
  });
  it("shows one line when both are the same base", () => {
    const r = seatReturn(day, at(day.cutoff, -40), near, 30, 120);
    expect(r.lines).toHaveLength(1);
    expect(r).toMatchObject({ late: false, warn: "" });
  });
});
