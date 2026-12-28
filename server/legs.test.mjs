import { describe, expect, it } from "vitest";
import { buildDayItems, zoneForPoint } from "./legs.mjs";
import { BASE_TZ } from "../src/lib/tz-shared.mjs";
import { loadRecorderSettings } from "./recorder.mjs";
import bases from "../src/data/bases.json";

const settings = loadRecorderSettings();
const cos = bases.find((b) => b.c === "COS");
const abq = bases.find((b) => b.c === "ABQ");

function p(t, lat, lon, alt, extra = {}) {
  return { t, lat, lon, alt_baro: alt, gs: extra.gs ?? (alt === "ground" ? 0 : 180), track: extra.track ?? 90, nac_p: extra.nac_p ?? 10, nic: 8, rc: extra.rc ?? 10, ...extra };
}

describe("server legs", () => {
  it("keeps taxi out and taxi in inside one leg", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la + 0.002, cos.lo, "ground", { gs: 12 }),
      p(t + 120000, cos.la, cos.lo, 2000),
      p(t + 20 * 60000, abq.la, abq.lo, 3000),
      p(t + 21 * 60000, abq.la, abq.lo, "ground"),
      p(t + 22 * 60000, abq.la + 0.002, abq.lo, "ground", { gs: 10 }),
    ], settings);
    expect(items.filter((i) => i.kind === "leg")).toHaveLength(1);
    expect(items.filter((i) => i.kind === "ground" || i.kind === "possible")).toHaveLength(0);
  });

  it("lists a ground move only after a 5 minute sit", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const shortSit = buildDayItems([
      p(t, cos.la, cos.lo, 2000),
      p(t + 60000, cos.la, cos.lo, "ground"),
      p(t + 4 * 60000, cos.la, cos.lo, "ground"),
      p(t + 5 * 60000, cos.la + 0.003, cos.lo, "ground", { gs: 8 }),
    ], settings);
    expect(shortSit.filter((i) => i.kind === "ground")).toHaveLength(0);
    const longSit = buildDayItems([
      p(t, cos.la, cos.lo, 2000),
      p(t + 60000, cos.la, cos.lo, "ground"),
      p(t + 11 * 60000, cos.la, cos.lo, "ground"),
      p(t + 12 * 60000, cos.la + 0.004, cos.lo, "ground", { gs: 8, nac_p: 11 }),
      p(t + 13 * 60000, cos.la + 0.008, cos.lo, "ground", { gs: 8, nac_p: 11 }),
      p(t + 16 * 60000, cos.la + 0.008, cos.lo, "ground"),
    ], settings);
    expect(longSit.filter((i) => i.kind === "ground").length).toBeGreaterThan(0);
  });

  it("classifies move distances and ignores a small wobble", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const move = (feet, gs = 8) => {
      const dLat = feet / 364000;
      return buildDayItems([
        p(t, cos.la, cos.lo, "ground", { gs, nac_p: 11, track: 0 }),
        p(t + 30000, cos.la + dLat / 2, cos.lo, "ground", { gs, nac_p: 11, track: 0 }),
        p(t + 60000, cos.la + dLat, cos.lo, "ground", { gs, nac_p: 11, track: 0 }),
        p(t + 90000, cos.la + dLat, cos.lo, "ground", { gs: 4, nac_p: 11, track: 0 }),
        p(t + 240000, cos.la + dLat, cos.lo, "ground", { nac_p: 11 }),
      ], settings);
    };
    expect(move(410).some((i) => i.kind === "ground" && i.feet >= 50)).toBe(true);
    expect(move(60).some((i) => i.kind === "ground")).toBe(true);
    expect(move(30).some((i) => i.kind === "ground" || i.kind === "possible")).toBe(false);
    expect(move(10).some((i) => i.kind === "ground" || i.kind === "possible")).toBe(false);
  });

  it("does not invent normal ground moves from a day of drift", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const drift = (nac) => {
      const pts = [];
      for (let i = 0; i < 48; i++) pts.push(p(t + i * 30 * 60000, cos.la + (i % 2) * 0.00005, cos.lo, "ground", { nac_p: nac, gs: 0 }));
      return buildDayItems(pts, settings);
    };
    expect(drift(11).filter((i) => i.kind === "ground")).toHaveLength(0);
    expect(drift(6).filter((i) => i.kind === "ground")).toHaveLength(0);
    expect(drift(6).filter((i) => i.kind === "possible")).toHaveLength(0);
  });

  it("splits two moves ten minutes apart", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground", { nac_p: 11 }),
      p(t + 30000, cos.la + 0.002, cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 60000, cos.la + 0.004, cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 4 * 60000, cos.la + 0.004, cos.lo, "ground", { nac_p: 11 }),
      p(t + 14 * 60000, cos.la + 0.004, cos.lo, "ground", { nac_p: 11 }),
      p(t + 14.5 * 60000, cos.la + 0.006, cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 15 * 60000, cos.la + 0.008, cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 18 * 60000, cos.la + 0.008, cos.lo, "ground", { nac_p: 11 }),
    ], settings);
    expect(items.filter((i) => i.kind === "ground").length).toBe(2);
  });

  it("lists a no-speed change of spot as one possible move", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const gapMove = (feet, nac) => buildDayItems([
      p(t, cos.la, cos.lo, "ground", { gs: 0, nac_p: nac, rc: 1 }),
      p(t + 60000, cos.la + feet / 364000, cos.lo, "ground", { gs: 0, nac_p: nac, rc: 1 }),
    ], settings);
    expect(gapMove(200, 10).filter((i) => i.kind === "possible")).toHaveLength(1);
    expect(gapMove(200, 10).some((i) => i.kind === "ground")).toBe(false);
    expect(gapMove(200, 7).filter((i) => i.kind === "possible" || i.kind === "ground")).toHaveLength(0);
    expect(gapMove(30, 10).filter((i) => i.kind === "possible" || i.kind === "ground")).toHaveLength(0);
  });

  it("splits a reload when the landing was not seen and leaves cruise gaps alone", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const reload = buildDayItems([
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la, cos.lo, 3000),
      p(t + 120000, cos.la + 0.01, cos.lo, 5000),
      p(t + 180000, cos.la + 0.02, cos.lo, cos.el + 800),
      p(t + 15 * 60000, cos.la + 0.03, cos.lo, 6000),
      p(t + 16 * 60000, cos.la + 0.02, cos.lo, 2500),
      p(t + 18 * 60000, cos.la, cos.lo, "ground"),
    ], settings);
    expect(reload.filter((i) => i.kind === "leg" && i.landingNotSeen).length).toBe(1);
    expect(reload.filter((i) => i.kind === "leg" && i.takeoffNotSeen).length).toBe(1);
    const cruise = buildDayItems([
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la, cos.lo, 12000),
      p(t + 10 * 60000, 37.5, -105.5, 14000),
      p(t + 30 * 60000, 36.2, -106.2, 14000),
      p(t + 45 * 60000, abq.la, abq.lo, "ground"),
    ], settings);
    expect(cruise.filter((i) => i.kind === "leg")).toHaveLength(1);
    const low = buildDayItems([
      p(t, cos.la, cos.lo, 4000),
      p(t + 4 * 60000, cos.la + 0.02, cos.lo, 3500),
      p(t + 7 * 60000, cos.la, cos.lo, "ground"),
    ], settings);
    expect(low.filter((i) => i.kind === "leg" && i.landingNotSeen)).toHaveLength(0);
  });

  it("lists a leg that was never seen", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la, cos.lo, "ground"),
      p(t + 90 * 60000, abq.la, abq.lo, "ground"),
      p(t + 91 * 60000, abq.la, abq.lo, "ground"),
    ], settings);
    expect(items.some((i) => i.kind === "unseen" && i.from === "COS" && i.to === "ABQ")).toBe(true);
  });

  it("sees a ramp move when the aircraft never sends ground", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const items = buildDayItems([
      p(t, cos.la, cos.lo, 6200, { gs: 5, nac_p: 11 }),
      p(t + 60000, cos.la + 0.0008, cos.lo, 6200, { gs: 6, nac_p: 11, track: 0 }),
      p(t + 120000, cos.la + 0.0016, cos.lo, 6200, { gs: 6, nac_p: 11, track: 0 }),
      p(t + 180000, cos.la + 0.0016, cos.lo, 6200, { gs: 0, nac_p: 11 }),
      p(t + 360000, cos.la + 0.0016, cos.lo, 6200, { gs: 0, nac_p: 11 }),
    ], settings);
    expect(items.some((i) => i.kind === "ground" || i.kind === "possible")).toBe(true);
  });

  it("keeps a midnight leg and ground move on the day they started", () => {
    const t = Date.parse("2026-12-28T06:40:00Z"); // 11:40 PM MST
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la, cos.lo, 4000),
      p(t + 40 * 60000, abq.la, abq.lo, 4000),
      p(t + 50 * 60000, abq.la, abq.lo, "ground"),
      p(t + 70 * 60000, abq.la, abq.lo, "ground", { nac_p: 11 }),
      p(t + 71 * 60000, abq.la + 0.003, abq.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 72 * 60000, abq.la + 0.006, abq.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 76 * 60000, abq.la + 0.006, abq.lo, "ground", { nac_p: 11 }),
    ], settings);
    const leg = items.find((i) => i.kind === "leg");
    expect(leg.day).toBe("2026-12-27");
  });

  it("keeps one leg and no ground moves when taxi ends in a long silence", () => {
    const out = (start) => start + 43 * 60000 + 180000;
    const day = (start, taxiFrom) => [
      p(start, taxiFrom.la, taxiFrom.lo, "ground", { gs: 13, nac_p: 11, track: 0 }),
      p(start + 60000, taxiFrom.la + 0.0015, taxiFrom.lo, "ground", { gs: 12, nac_p: 11, track: 0 }),
      p(start + 180000, taxiFrom.la, taxiFrom.lo, 2500, { gs: 140 }),
      p(start + 20 * 60000, 37.0, -105.6, 12000, { gs: 180 }),
      p(out(start), abq.la, abq.lo, 2800, { gs: 130 }),
      p(out(start) + 60000, abq.la, abq.lo, "ground", { gs: 8, nac_p: 11 }),
      p(out(start) + 120000, abq.la + 0.0012, abq.lo, "ground", { gs: 4, nac_p: 11, track: 0 }),
    ];
    const first = Date.parse("2026-12-27T16:00:00Z");
    const second = out(first) + 120000 + 23.5 * 3600000;
    // Day 2 is first seen already taxiing, about 900 ft from the last taxi-in spot.
    const items = buildDayItems([...day(first, cos), ...day(second, { la: abq.la + 0.0012 + 900 / 364000, lo: abq.lo })], settings);
    for (const key of ["2026-12-27", "2026-12-28"]) {
      const dayItems = items.filter((item) => item.day === key);
      expect(dayItems.filter((item) => item.kind === "leg"), key).toHaveLength(1);
      expect(dayItems.filter((item) => item.kind === "ground" || item.kind === "possible"), key).toHaveLength(0);
    }
  });

  it("lists one about-time ground move when seen again already moving and not taking off", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground", { gs: 4, nac_p: 11 }),
      p(t + 23.5 * 3600000, cos.la + 900 / 364000, cos.lo, "ground", { gs: 13, nac_p: 11, track: 0 }),
      p(t + 23.5 * 3600000 + 60000, cos.la + 900 / 364000 + 400 / 364000, cos.lo, "ground", { gs: 13, nac_p: 11, track: 0 }),
      p(t + 23.5 * 3600000 + 120000, cos.la + 900 / 364000 + 400 / 364000, cos.lo, "ground", { gs: 0, nac_p: 11 }),
    ], settings);
    const moves = items.filter((item) => item.kind === "ground" || item.kind === "possible");
    expect(moves).toHaveLength(1);
    expect(moves[0].unknownTime).toBeFalsy();
    expect(moves[0].aboutStart).toBe(true);
    expect(moves[0].feet).toBeLessThan(700);
    expect(moves[0].feet).toBeGreaterThan(300);
  });

  it("keeps parked drift from becoming a normal ground move", () => {
    const wobble = (hours, stepMs, feet, nac) => {
      const t = Date.parse("2026-12-28T08:00:00Z");
      const pts = [];
      const n = Math.round((hours * 3600000) / stepMs);
      for (let i = 0; i <= n; i++) {
        const sign = i % 2 ? 1 : -1;
        pts.push(p(t + i * stepMs, cos.la + (sign * feet) / 364000, cos.lo, "ground", { gs: 0, nac_p: nac, nic: 8, rc: 1 }));
      }
      return buildDayItems(pts, settings);
    };
    for (const items of [wobble(24, 5 * 60000, 150, 7), wobble(6, 20000, 120, 7), wobble(6, 20000, 30, 10)]) {
      expect(items.filter((item) => item.kind === "ground")).toHaveLength(0);
      expect(items.filter((item) => item.kind === "possible")).toHaveLength(0);
    }
  });

  it("uses the shared base time zone for every base", () => {
    for (const base of bases) {
      expect(zoneForPoint(base.la, base.lo), base.c).toBe(BASE_TZ[base.c]);
    }
    expect(zoneForPoint(bases.find((b) => b.c === "BOI").la, bases.find((b) => b.c === "BOI").lo)).toBe("America/Boise");
    expect(zoneForPoint(bases.find((b) => b.c === "MSO").la, bases.find((b) => b.c === "MSO").lo)).toBe("America/Denver");
  });

  it("names the base when a landing and the next takeoff were not seen", () => {
    const t = Date.parse("2026-07-15T15:30:00Z");
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground"),
      p(t + 60000, cos.la, cos.lo, 3000),
      p(t + 120000, cos.la + 0.01, cos.lo, 5000),
      p(t + 180000, cos.la + 0.02, cos.lo, cos.el + 800),
      p(t + 15 * 60000, cos.la + 0.03, cos.lo, 6000),
      p(t + 16 * 60000, cos.la + 0.02, cos.lo, 2500),
      p(t + 18 * 60000, cos.la, cos.lo, "ground"),
    ], settings);
    const legs = items.filter((item) => item.kind === "leg");
    expect(legs).toHaveLength(2);
    expect(legs[0].from).toBe("COS");
    expect(legs[0].to).toBe("COS");
    expect(legs[0].landingNotSeen).toBe(true);
    expect(legs[1].from).toBe("COS");
    expect(legs[1].to).toBe("COS");
    expect(legs[1].takeoffNotSeen).toBe(true);
  });

  it("does not store airborne now on an open leg", () => {
    const t = Date.now() - 60000;
    const items = buildDayItems([
      p(t - 120000, cos.la, cos.lo, "ground"),
      p(t, cos.la, cos.lo, 4000),
    ], settings);
    const leg = items.find((item) => item.kind === "leg");
    expect(leg.to).toBe("signal lost");
    expect(leg.open).toBe(true);
  });

  it("does not list a taxi again as a possible move", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const ft = (n) => n / 364000;
    const parked = (at, north, gs = 0) => p(at, cos.la + ft(north), cos.lo, "ground", { gs, nac_p: 11, track: 0 });
    const taxi = (at, from, to) => [
      parked(at, from, 8),
      parked(at + 30000, (from + to) / 2, 8),
      parked(at + 60000, to, 8),
    ];
    const counts = (items) => ({
      legs: items.filter((item) => item.kind === "leg").length,
      ground: items.filter((item) => item.kind === "ground").length,
      possible: items.filter((item) => item.kind === "possible").length,
    });
    expect(counts(buildDayItems([parked(t, 0), ...taxi(t + 60000, 0, 410), parked(t + 180000, 410)], settings))).toEqual({ legs: 0, ground: 1, possible: 0 });
    expect(counts(buildDayItems([
      parked(t, 0),
      ...taxi(t + 60000, 0, 410),
      parked(t + 180000, 410),
      parked(t + 10 * 60000, 410),
      ...taxi(t + 11 * 60000, 410, 900),
      parked(t + 13 * 60000, 900),
    ], settings))).toEqual({ legs: 0, ground: 2, possible: 0 });
    expect(counts(buildDayItems([
      p(t, cos.la, cos.lo, 2000),
      parked(t + 60000, 0),
      parked(t + 11 * 60000, 0),
      ...taxi(t + 12 * 60000, 0, 700),
      parked(t + 14 * 60000, 700),
    ], settings))).toEqual({ legs: 1, ground: 1, possible: 0 });
    expect(counts(buildDayItems([
      parked(t, 0),
      parked(t + 30000, 0, 8),
      parked(t + 60000, 200, 8),
      parked(t + 90000, 200),
      parked(t + 150000, 200, 8),
      parked(t + 180000, 500, 8),
      parked(t + 240000, 500),
    ], settings))).toEqual({ legs: 0, ground: 1, possible: 0 });
    expect(counts(buildDayItems([
      parked(t, 0),
      ...taxi(t + 60000, 0, 410),
      parked(t + 180000, 410),
      parked(t + 180000 + 2 * 3600000, 900),
    ], settings))).toEqual({ legs: 0, ground: 1, possible: 1 });
    expect(counts(buildDayItems([
      parked(t, 0),
      parked(t + 30000, 80, 8),
      parked(t + 90000, 400),
    ], settings))).toEqual({ legs: 0, ground: 0, possible: 1 });
  });

  it("shows the farthest distance on an out and back taxi", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const ft = (n) => n / 364000;
    const items = buildDayItems([
      p(t, cos.la, cos.lo, "ground", { nac_p: 11 }),
      p(t + 30000, cos.la, cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 60000, cos.la + ft(1400), cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 90000, cos.la + ft(2800), cos.lo, "ground", { gs: 8, nac_p: 11, track: 0 }),
      p(t + 120000, cos.la + ft(1400), cos.lo, "ground", { gs: 8, nac_p: 11, track: 180 }),
      p(t + 150000, cos.la + ft(100), cos.lo, "ground", { gs: 8, nac_p: 11, track: 180 }),
      p(t + 180000, cos.la + ft(100), cos.lo, "ground", { nac_p: 11 }),
    ], settings);
    const ground = items.filter((item) => item.kind === "ground");
    expect(ground).toHaveLength(1);
    expect(ground[0].feet).toBeGreaterThan(2700);
    expect(ground[0].feet).toBeLessThan(2900);
    expect(items.filter((item) => item.kind === "possible")).toHaveLength(0);
  });

  it("reads old points that have no squawk", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const items = buildDayItems([
      { t, lat: cos.la, lon: cos.lo, alt_baro: "ground" },
      { t: t + 60000, lat: cos.la, lon: cos.lo, alt_baro: 3000, gs: 120 },
      { t: t + 20 * 60000, lat: abq.la, lon: abq.lo, alt_baro: "ground" },
    ], settings);
    expect(items.some((i) => i.kind === "leg")).toBe(true);
  });
});
