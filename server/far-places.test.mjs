import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import bases from "../src/data/bases.json" with { type: "json" };
import { lastSeenRows } from "./last-seen.mjs";
import { buildDayItems, rulesVersion, setLegBases, setLegFleet } from "./legs.mjs";
import { legTrack } from "./leg-track.mjs";
import { loadRecorderSettings } from "./recorder.mjs";

const settings = loadRecorderSettings();
const now = Date.parse("2026-12-29T20:00:00Z");
const HMT = { la: 33.734, lo: -117.023 };
const s2t = { id: "X-1", h: "aaaaa1", k: "lat", t: "Grumman S-2T", v: false };
const md87 = { id: "X-2", h: "aaaaa2", k: "lat", t: "MD-87", v: false };
const ships = [md87, { id: "X-3", h: "aaaaa3", k: "vlat", t: "DC-10", v: true }, { id: "X-4", h: "aaaaa4", k: "lat", t: "C-130H", mf: true }, s2t];
const fakeBase = (flags) => ({ n: "Test Field", c: "HMT", g: "SOCC", ...HMT, el: 1500, v: false, l: false, m: false, ...flags });

function seen(ship, point, list = bases) {
  return lastSeenRows([ship], list, new Map([[ship.h, { t: now - 3600000, ...point }]]), settings, now)[0];
}
const p = (t, lat, lon, alt_baro, gs = 250) => ({ t, lat, lon, alt_baro, gs });

afterEach(() => {
  setLegBases(bases);
  setLegFleet([]);
});

describe("aircraft far from the U.S.", () => {
  it("gives regions only within 500 NM and names only within 100 NM", () => {
    const aus = { lat: -33.6, lon: 150.78 };
    expect(seen(md87, { ...aus, alt_baro: 9000, gs: 250 })).toMatchObject({ status: "lost in the air", code: null, region: null, zone: "UTC" });
    expect(seen(md87, { ...aus, alt_baro: 100, gs: 0 })).toMatchObject({ status: "lost in the air", code: null });
    expect(seen(md87, { ...aus, alt_baro: "ground" })).toMatchObject({ status: "parked off airport", code: null, region: null, zone: "UTC" });
    expect(seen(md87, { lat: 21.32, lon: -157.92, alt_baro: 9000 })).toMatchObject({ code: "HNL", region: null, zone: "Pacific/Honolulu" });
    expect(seen(md87, { lat: 36.5, lon: -128.2, alt_baro: 30000 })).toMatchObject({ code: null, region: "NOCC", zone: "UTC" });
    expect(seen(s2t, { lat: HMT.la, lon: HMT.lo, alt_baro: "ground" })).toMatchObject({ status: "parked", code: "HMT", region: "SOCC" });
  });

  it("becomes likely landed once a base with an elevation is added", () => {
    const point = { lat: HMT.la + 0.01, lon: HMT.lo, alt_baro: 2300, gs: 110 };
    expect(seen(s2t, point).status).toBe("lost in the air");
    expect(seen(s2t, point, [...bases, fakeBase({ s: true, s2: true })])).toMatchObject({ status: "likely landed", code: "HMT", base: true });
  });
});

describe("reload guesses", () => {
  const t = Date.parse("2026-12-28T18:00:00Z");
  const { la, lo } = HMT;
  const track = [p(t, la, lo, "ground"), p(t + 60000, la, lo, 3000), p(t + 120000, la + 0.01, lo, 5000), p(t + 180000, la + 0.02, lo, 2300), p(t + 900000, la + 0.03, lo, 6000), p(t + 960000, la + 0.02, lo, 2500), p(t + 1080000, la, lo, "ground")];
  const reloads = (ship) => buildDayItems(track, settings, ship.h).filter((i) => i.landingNotSeen).length;

  it("skips SEAT only bases and offers S-2T bases to S-2Ts alone", () => {
    setLegFleet(ships);
    setLegBases([fakeBase({ s: true })]);
    for (const ship of ships) expect(reloads(ship), ship.t).toBe(0);
    setLegBases([fakeBase({ s: true, s2: true })]);
    expect(reloads(s2t)).toBe(1);
    expect(reloads(md87)).toBe(0);
  });
});

describe("history far from the U.S.", () => {
  const saved = process.env.ATV_TERRAIN_URL;
  process.env.ATV_TERRAIN_URL = "http://127.0.0.1:9/t";
  afterAll(() => {
    if (saved == null) delete process.env.ATV_TERRAIN_URL;
    else process.env.ATV_TERRAIN_URL = saved;
  });
  const recorderOf = (pts) => ({ readHistory: () => pts, lastPointBefore: () => null });

  it("uses coordinates and UTC for a leg in Australia", async () => {
    const t = Date.parse("2026-12-28T01:05:00Z");
    const pts = [p(t - 60000, -33.6, 150.78, "ground", 0), p(t, -33.6, 150.78, 2000), p(t + 44 * 60000, -34.13, 146.96, 9000)];
    const [leg] = buildDayItems(pts, settings);
    expect(leg).toMatchObject({ zone: "UTC", zoneShort: "UTC", day: "2026-12-28", startClock: "1:05 AM", endClock: "1:49 AM", from: "33.60 S, 150.78 E, Australia", to: "signal lost at 34.13 S, 146.96 E, Australia" });
    const dataDir = mkdtempSync(join(tmpdir(), "atv-far-"));
    const { body } = await legTrack({ recorder: recorderOf(pts), dataDir, hex: "aaaaa1", start: t, settings, now });
    expect(body).toMatchObject({ zone: "UTC", zoneShort: "UTC", from: leg.from, to: leg.to, startLabel: leg.from, endLabel: leg.to });
    expect(body.points.at(-1).far).toBe("34.13 S, 146.96 E, Australia");
    const today = await legTrack({ recorder: recorderOf(pts), dataDir, hex: "aaaaa1", today: true, settings, now: t + 3600000 });
    expect(today.body).toMatchObject({ zone: "UTC", startLabel: leg.from });
    expect(Number(rulesVersion(settings))).toBeGreaterThan(6);
  });

  it("keeps one zone for a leg from Hawaii to California", () => {
    const t = Date.parse("2026-12-28T08:00:00Z");
    const pts = [p(t - 60000, 21.3184, -157.9257, "ground", 0)];
    for (let i = 0; i <= 10; i++) pts.push(p(t + i * 1800000, 21.32 + i * 1.62, -157.92 + i * 3.64, 35000, 450));
    pts.push(p(t + 11 * 1800000, 37.62, -122.38, "ground", 0));
    const legs = buildDayItems(pts, settings).filter((i) => i.kind === "leg");
    expect(legs).toHaveLength(1);
    expect(legs[0]).toMatchObject({ from: "HNL", to: "SFO", zone: "Pacific/Honolulu", zoneShort: "HST", day: "2026-12-27", startClock: "10:00 PM" });
  });
});
