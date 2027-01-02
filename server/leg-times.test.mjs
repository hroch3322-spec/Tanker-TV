import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fire, fly, GROUND, recorded, run, T0, tfr } from "./fire-fixtures.mjs";
import { createFireHistory } from "./fire-history.mjs";
import { legTrack } from "./leg-track.mjs";
import { buildDayItems, setLegFleet } from "./legs.mjs";
import { createRecorder, encodePoint, loadRecorderSettings, pacificDay } from "./recorder.mjs";
import { noteConflict, noteForLeg, unmatchedNotes, whoOnLeg } from "../src/lib/pilotLegs.mjs";
import bases from "../src/data/bases.json";

const settings = loadRecorderSettings();
const HEX = "a00f01";
const cos = bases.find((b) => b.c === "COS");
const abq = bases.find((b) => b.c === "ABQ");
const rdd = bases.find((b) => b.c === "RDD");
const abi = bases.find((b) => b.c === "ABI");

setLegFleet([{ id: "T-85", h: HEX, k: "lat", t: "S-2T" }]);
afterAll(() => setLegFleet([]));

function p(t, lat, lon, alt, extra = {}) {
  return { t, lat, lon, alt_baro: alt, gs: extra.gs ?? (alt === "ground" ? 0 : 180), track: extra.track ?? 90, nac_p: extra.nac_p ?? 10, nic: 8, rc: extra.rc ?? 10, ...extra };
}

function legsOf(points) {
  return buildDayItems(points, settings, HEX).filter((item) => item.kind === "leg");
}

function groundOf(points) {
  return buildDayItems(points, settings, HEX).filter((item) => item.kind === "ground" || item.kind === "possible");
}

describe("leg times", () => {
  it("starts at taxi out and ends when the aircraft stops, including taxi in", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const points = [
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la + 0.002, cos.lo, "ground", { gs: 12 }),
      p(t + 4 * 60000, cos.la, cos.lo, 2000),
      p(t + 8 * 60000, abq.la, abq.lo, 3000),
      p(t + 9 * 60000, abq.la, abq.lo, "ground"),
      p(t + 10 * 60000, abq.la + 0.002, abq.lo, "ground", { gs: 10 }),
      p(t + 13 * 60000, abq.la + 0.003, abq.lo, "ground"),
      p(t + 19 * 60000, abq.la + 0.003, abq.lo, "ground"),
    ];
    const [leg] = legsOf(points);
    expect(leg.start).toBe(t + 60000);
    expect(leg.end).toBe(t + 13 * 60000);
    expect(leg.minutes).toBe(12);
    expect(groundOf(points)).toHaveLength(0);
  });

  it("keeps three full stops with taxi back as three legs", () => {
    const t = Date.parse("2026-12-28T16:00:00Z");
    const hop = (start, from, to) => [
      p(start, from.la, from.lo, "ground"),
      p(start + 60000, from.la + 0.002, from.lo, "ground", { gs: 12 }),
      p(start + 3 * 60000, from.la, from.lo, 2500),
      p(start + 18 * 60000, to.la, to.lo, 2800),
      p(start + 19 * 60000, to.la, to.lo, "ground"),
      p(start + 20 * 60000, to.la + 0.002, to.lo, "ground", { gs: 10 }),
      p(start + 22 * 60000, to.la + 0.002, to.lo, "ground"),
    ];
    const points = [
      ...hop(t, cos, abq),
      p(t + 28 * 60000, abq.la + 0.002, abq.lo, "ground"),
      ...hop(t + 30 * 60000, abq, cos),
      p(t + 58 * 60000, cos.la + 0.002, cos.lo, "ground"),
      ...hop(t + 60 * 60000, cos, abq),
    ];
    const legs = legsOf(points);
    expect(legs).toHaveLength(3);
    expect(legs[0].end).toBeLessThan(legs[1].start);
    expect(legs[1].end).toBeLessThan(legs[2].start);
    expect(groundOf(points)).toHaveLength(0);
  });

  it("keeps touch-and-goes as one leg", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const points = [
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la + 0.001, cos.lo, "ground", { gs: 14 }),
      p(t + 2 * 60000, cos.la, cos.lo, 1800, { gs: 110 }),
      p(t + 6 * 60000, cos.la + 0.04, cos.lo, 2200, { gs: 120 }),
      p(t + 8 * 60000, cos.la, cos.lo, "ground", { gs: 80 }),
      p(t + 9 * 60000, cos.la + 0.03, cos.lo, 1600, { gs: 110 }),
      p(t + 12 * 60000, cos.la, cos.lo, "ground", { gs: 75 }),
      p(t + 13 * 60000, cos.la + 0.02, cos.lo, 1700, { gs: 115 }),
      p(t + 16 * 60000, cos.la, cos.lo, "ground"),
      p(t + 17 * 60000, cos.la + 0.002, cos.lo, "ground", { gs: 9 }),
      p(t + 19 * 60000, cos.la + 0.002, cos.lo, "ground"),
      p(t + 25 * 60000, cos.la + 0.002, cos.lo, "ground"),
    ];
    expect(legsOf(points)).toHaveLength(1);
  });

  it("keeps a 3 minute wait while taxiing out inside the leg", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const points = [
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la + 0.001, cos.lo, "ground", { gs: 12 }),
      p(t + 2 * 60000, cos.la + 0.0015, cos.lo, "ground"),
      p(t + 5 * 60000, cos.la + 0.0015, cos.lo, "ground"),
      p(t + 6 * 60000, cos.la + 0.002, cos.lo, "ground", { gs: 11 }),
      p(t + 8 * 60000, cos.la, cos.lo, 2200),
      p(t + 20 * 60000, abq.la, abq.lo, 2800),
      p(t + 21 * 60000, abq.la, abq.lo, "ground"),
      p(t + 22 * 60000, abq.la + 0.002, abq.lo, "ground", { gs: 10 }),
      p(t + 24 * 60000, abq.la + 0.002, abq.lo, "ground"),
      p(t + 30 * 60000, abq.la + 0.002, abq.lo, "ground"),
    ];
    const [leg] = legsOf(points);
    expect(leg.start).toBe(t + 60000);
    expect(leg.end).toBe(t + 24 * 60000);
    expect(leg.minutes).toBe(23);
  });

  it("keeps a tanker reload of 20 minutes as two legs", () => {
    const t = Date.parse("2026-07-15T16:00:00Z");
    const sortie = (start) => [
      p(start, cos.la, cos.lo, "ground"),
      p(start + 60000, cos.la + 0.002, cos.lo, "ground", { gs: 12 }),
      p(start + 3 * 60000, cos.la, cos.lo, 3000),
      p(start + 20 * 60000, cos.la + 0.4, cos.lo, 4500),
      p(start + 35 * 60000, cos.la, cos.lo, 2800),
      p(start + 36 * 60000, cos.la, cos.lo, "ground"),
      p(start + 38 * 60000, cos.la + 0.002, cos.lo, "ground"),
    ];
    const points = [
      ...sortie(t),
      p(t + 50 * 60000, cos.la + 0.002, cos.lo, "ground"),
      ...sortie(t + 58 * 60000),
      p(t + 58 * 60000 + 50 * 60000, cos.la + 0.002, cos.lo, "ground"),
    ];
    expect(legsOf(points)).toHaveLength(2);
  });

  it("starts a new leg when a SEAT reloads in 3 minutes after going more than 10 NM", () => {
    const t = Date.parse("2026-07-15T16:00:00Z");
    const sortie = (start) => [
      p(start, cos.la, cos.lo, "ground"),
      p(start + 30000, cos.la + 0.001, cos.lo, "ground", { gs: 14 }),
      p(start + 2 * 60000, cos.la, cos.lo, 1800),
      p(start + 12 * 60000, cos.la + 0.35, cos.lo, 2500),
      p(start + 20 * 60000, cos.la, cos.lo, "ground"),
      p(start + 21 * 60000, cos.la, cos.lo, "ground"),
    ];
    const points = [
      ...sortie(t),
      p(t + 23 * 60000, cos.la, cos.lo, "ground"),
      ...sortie(t + 24 * 60000),
      p(t + 24 * 60000 + 27 * 60000, cos.la, cos.lo, "ground"),
    ];
    const legs = legsOf(points);
    expect(legs).toHaveLength(2);
    expect(legs[0].end).toBeLessThan(legs[1].start);
  });

  it("says RDD to ABI, landing not seen, when the last point is low over Abilene", async () => {
    const t = Date.parse("2026-07-15T16:00:00Z");
    const points = [
      p(t, rdd.la, rdd.lo, "ground"),
      p(t + 60000, rdd.la + 0.002, rdd.lo, "ground", { gs: 12 }),
      p(t + 3 * 60000, rdd.la, rdd.lo, 2500),
      p(t + 40 * 60000, rdd.la - 4, rdd.lo + 8, 14000),
      p(t + 80 * 60000, (rdd.la + abi.la) / 2, (rdd.lo + abi.lo) / 2, 16000),
      p(t + 120 * 60000, abi.la + 0.4, abi.lo, 12000),
      p(t + 150 * 60000, abi.la + 0.1, abi.lo, 6000),
      p(t + 170 * 60000, abi.la, abi.lo, abi.el + 800),
    ];
    const [leg] = legsOf(points);
    expect(leg.from).toBe("RDD");
    expect(leg.to).toBe("ABI");
    expect(leg.landingNotSeen).toBe(true);
    expect(leg.crossZone).toBe(true);
    expect(leg.zoneShort).toMatch(/P[DS]T/);
    expect(leg.endZoneShort).toMatch(/C[DS]T/);
    expect(leg.dayCross).toBe(true);
    const dataDir = mkdtempSync(join(tmpdir(), "atv-leg-label-"));
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    writeFileSync(join(dataDir, "points", HEX, pacificDay(t) + ".pts"), points.map(encodePoint).join("\n") + "\n");
    const recorder = createRecorder({ dataDir, settings, nowMs: () => t + 86400000 });
    recorder.openStorage();
    const track = await legTrack({ recorder, dataDir, hex: HEX, start: leg.start, today: false, settings, now: t + 86400000 });
    expect(track.body.from).toBe("RDD");
    expect(track.body.to).toBe("ABI");
    expect(track.body.endLabel).toBe("ABI");
    expect(track.body.landingNotSeen).toBe(true);
  });

  it("keeps a leg past midnight on the day it started", () => {
    const t = Date.parse("2026-12-28T06:40:00Z");
    const points = [
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la + 0.002, cos.lo, "ground", { gs: 12 }),
      p(t + 3 * 60000, cos.la, cos.lo, 4000),
      p(t + 40 * 60000, abq.la, abq.lo, 4000),
      p(t + 50 * 60000, abq.la, abq.lo, "ground"),
      p(t + 52 * 60000, abq.la + 0.002, abq.lo, "ground"),
      p(t + 58 * 60000, abq.la + 0.002, abq.lo, "ground"),
    ];
    const [leg] = legsOf(points);
    expect(leg.day).toBe("2026-12-27");
    expect(leg.start).toBe(t + 60000);
  });

  it("ends at the last point seen when the signal is lost on the ground", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const points = [
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la + 0.002, cos.lo, "ground", { gs: 12 }),
      p(t + 3 * 60000, cos.la, cos.lo, 2500),
      p(t + 18 * 60000, abq.la, abq.lo, 2800),
      p(t + 19 * 60000, abq.la, abq.lo, "ground"),
      p(t + 20 * 60000, abq.la + 0.002, abq.lo, "ground", { gs: 10 }),
    ];
    const [leg] = legsOf(points);
    expect(leg.end).toBe(t + 20 * 60000);
    expect(leg.landed !== false).toBe(true);
  });

  it("still lists a taxi with no takeoff by itself", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const ft = (n) => n / 364000;
    const points = [
      p(t, cos.la, cos.lo, "ground", { nac_p: 11 }),
      p(t + 30000, cos.la, cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 60000, cos.la + ft(1400), cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 90000, cos.la + ft(2800), cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 120000, cos.la + ft(1400), cos.lo, "ground", { gs: 8, nac_p: 11, track: 180 }),
      p(t + 150000, cos.la + ft(100), cos.lo, "ground", { gs: 8, nac_p: 11, track: 180 }),
      p(t + 180000, cos.la + ft(100), cos.lo, "ground", { nac_p: 11 }),
    ];
    expect(legsOf(points)).toHaveLength(0);
    expect(groundOf(points).some((item) => item.kind === "ground")).toBe(true);
  });

  it("matches an old Change pilot note to the leg that contains that time", () => {
    const start = Date.parse("2026-12-30T19:00:00Z");
    const notes = [
      { hex: HEX, start: start + 4 * 60000, pilots: ["Z-18"], at: 1 },
      { hex: HEX, start: start + 5 * 60000, pilots: ["Z-19"], at: 2 },
    ];
    const leg = { start, end: start + 20 * 60000 };
    expect(noteForLeg(notes, HEX, start, [leg]).pilots).toEqual(["Z-19"]);
    expect(noteConflict(notes, HEX, leg)).toBe(true);
    expect(unmatchedNotes(notes, HEX, [leg])).toHaveLength(0);
    expect(whoOnLeg({ hex: HEX, startMs: start, endMs: leg.end, day: "2026-12-30", assigns: [], spans: [], notes, legStarts: [leg], pilots: [{ id: "Z-18" }, { id: "Z-19" }] }).noteWords).toMatch(/newest/);
  });
});

describe("fire matches after the leg times change", () => {
  const bear = fire("Bear Creek");
  const events = { fires: [bear], tfrs: [tfr()] };

  function taxiWrap(leg) {
    const first = leg.points[0];
    const last = leg.points[leg.points.length - 1];
    const taxiOut = [4, 3, 2, 1].map((i) => ({
      t: first.t - i * 20000, lat: first.lat - i * 0.0004, lon: first.lon,
      ground: true, gs: 12, groundFt: GROUND, altFt: null, heightFt: null, baroFt: null,
    }));
    const taxiIn = [1, 2, 3, 4].map((i) => ({
      t: last.t + i * 20000, lat: last.lat + i * 0.0004, lon: last.lon,
      ground: true, gs: 10, groundFt: GROUND, altFt: null, heightFt: null, baroFt: null,
    }));
    return { ...leg, points: [...taxiOut, ...leg.points, ...taxiIn] };
  }

  async function fireTexts(leg) {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-leg-fire-"));
    const pts = recorded(leg, HEX);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    writeFileSync(join(dataDir, "points", HEX, pacificDay(pts[0].t) + ".pts"), pts.map(encodePoint).join("\n") + "\n");
    for (const [kind, rows] of Object.entries(events)) writeFileSync(join(dataDir, kind + ".jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const recorder = createRecorder({ dataDir, settings, nowMs: () => T0 + 86400000 });
    recorder.openStorage();
    const items = buildDayItems(recorder.readHistory(HEX), settings, HEX);
    const svc = createFireHistory({ recorder, dataDir, settings, nowMs: () => T0 + 86400000, elevations: async (rows) => ({ feet: rows.map(() => GROUND) }) });
    svc.answers(HEX, items, { full: true });
    await svc.idle();
    const got = svc.answers(HEX, items, { full: true });
    return items.filter((item) => item.kind === "leg").map((item) => {
      const fireAnswer = got.get(item.start);
      return fireAnswer && fireAnswer !== "checking" ? (fireAnswer.items || []).map((row) => row.text) : [];
    });
  }

  it("finds the same fires as before, and taxi does not count as fire work", async () => {
    expect(await fireTexts(fly(run()))).toEqual([["Likely dropped · Bear Creek Fire"]]);
    expect(await fireTexts(taxiWrap(fly(run())))).toEqual([["Likely dropped · Bear Creek Fire"]]);
    const first = taxiWrap(fly(run()));
    const last = first.points[first.points.length - 1];
    const sit = Array.from({ length: 60 }, (_, i) => ({
      t: last.t + (i + 1) * 20000, lat: last.lat, lon: last.lon,
      ground: true, gs: 0, groundFt: GROUND, altFt: null, heightFt: null, baroFt: null,
    }));
    const second = taxiWrap(fly(run(), { t0: sit[sit.length - 1].t + 20000 }));
    expect(await fireTexts({ ...first, points: [...first.points, ...sit, ...second.points] })).toEqual([
      ["Likely dropped · Bear Creek Fire"],
      ["Likely dropped · Bear Creek Fire"],
    ]);
  });
});
