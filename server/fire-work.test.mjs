import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterAll, describe, expect, it } from "vitest";
import { at, fire, fly, GROUND, OPEN, orbit, perimeter, recorded, run, T0, tfr } from "./fire-fixtures.mjs";
import { createFireHistory } from "./fire-history.mjs";
import { buildWorld, judgeLeg, nameInReason, parseBand, planLeg, tfrRecord, workRole } from "./fire-work.mjs";
import { buildDayItems, setLegFleet } from "./legs.mjs";
import { createRecorder, encodePoint, loadRecorderSettings, pacificDay } from "./recorder.mjs";
import { worldPixel } from "./terrain.mjs";

const cfg = loadRecorderSettings();
const DAY = 86400000;
const tmp = () => mkdtempSync(join(tmpdir(), "atv-fw-"));

function judge(leg, world, role = "drop") {
  const plan = planLeg(leg, buildWorld(world, leg.points.at(-1).t, cfg), role, cfg);
  const res = judgeLeg(leg, plan, plan ? plan.sample.map((i) => leg.points[i]) : [], role, cfg);
  return res?.items || [];
}
const kinds = (items) => items.map((i) => i.kind);
const bear = fire("Bear Creek");

describe("fire with a TFR", () => {
  const w = (opts) => ({ fires: [bear], tfrs: [tfr(opts)] });

  it("calls a clear drop and explains it", () => {
    const [a] = judge(fly(run()), w());
    expect(a.text).toBe("Likely dropped · Bear Creek Fire");
    expect(a.why).toMatch(/^Inside TFR 5\/6914 for \d+ min\. Lowest seen about 200 ft AGL at 2:\d\d PM [A-Z]{2,4}\. Then left west\.$/);
    expect(a.low.label).toBe("Lowest pass, about 200 ft AGL");
    expect(a.tfr.id).toBe("5/6914");
  });

  it("respects the top, the band under it, AGL, and flight levels", () => {
    const level = (agl) => fly([[-20, 0, agl], [20, 0, agl]]);
    expect(judge(level(8000), w())).toEqual([]);
    expect(kinds(judge(level(6800), w()))).toEqual(["unclear"]);
    const high = fly(run(200), { ground: 9000 });
    expect(kinds(judge(high, w({ band: "surface to 3000 feet AGL" })))).toEqual(["drop"]);
    expect(judge(high, w({ band: "surface to 3000 feet MSL" }))).toEqual([]);
    expect(kinds(judge(fly(run(200)), w({ band: "surface to FL180" })))).toEqual(["drop"]);
    expect(judge(level(9000), w({ band: "surface to FL120" }))).toEqual([]);
  });

  it("ignores TFRs out of time, VIP TFRs, and holding outside", () => {
    expect(judge(fly(run()), { tfrs: [tfr({ begin: "2026-07-16 00:00 UTC" })] })).toEqual([]);
    expect(judge(fly(run()), { tfrs: [tfr({ end: "2026-07-15 10:00 UTC" })] })).toEqual([]);
    expect(judge(fly(run()), { fires: [bear], tfrs: [tfr({ type: "VIP", authority: "14 CFR 91.141" })] }).some((a) => a.tfr)).toBe(false);
    expect(judge(fly(run()), { tfrs: [tfr({ type: "VIP", authority: "14 CFR 91.141" })] })).toEqual([]);
    const hold = fly([[-20, 0, 6000, 250], [-9, 0, 3000], ...orbit(-8, 0, 3000, 3, 1.5), [-20, 0, 6000]]);
    expect(judge(hold, { tfrs: [tfr()] })).toEqual([]);
  });

  it("does not count a takeoff from a base inside a TFR", () => {
    expect(judge(fly([[0, 0, 100, 120], [3, 0, 1500, 150], [6, 0, 3000, 200], [30, 0, 9000]]), { tfrs: [tfr()] })).toEqual([]);
  });

  it("names the fire from the reason or the NOTAM, and uses the lowest top", () => {
    expect(judge(fly(run()), { tfrs: [tfr({ reason: "TO PROVIDE A SAFE ENVIRONMENT FOR THE PINE RIDGE FIRE" })] })[0].text).toBe("Likely dropped · Pine Ridge Fire");
    expect(judge(fly(run()), { tfrs: [tfr({ reason: "firefighting fire operations" })] })[0].text).toBe("Likely dropped · TFR 5/6914");
    expect(nameInReason("wildfire")).toBe(null);
    const two = { fires: [bear, fire("Mill", 3, 3)], tfrs: [tfr({ reason: "Mill fire" })] };
    expect(judge(fly(run()), two)[0].names).toEqual(["Mill"]);
    const multi = tfr();
    multi.data.areas[0].properties.areas.push({ name: "B", altitude: "surface to 6000 feet MSL" });
    expect(judge(fly(run(2000)), { tfrs: [multi] })).toEqual([]);
  });
});

describe("fire without a TFR", () => {
  const w = (extra) => ({ fires: [fire("Bear Creek", 0, 0, extra)] });
  it("tells a drop, a higher pass, and a high orbit apart", () => {
    const [a] = judge(fly(run()), w());
    expect(a.kind).toBe("drop");
    expect(a.why).toContain("Then climbed and left");
    expect(judge(fly(run(700)), w())[0].text).toBe("Worked Bear Creek Fire, drop not seen");
    expect(judge(fly([[-20, 0, 6000], ...orbit(0, 0, 4000), [-20, 0, 6000]]), w())).toEqual([]);
  });
  it("skips contained, small old, and unknown fires", () => {
    expect(judge(fly(run()), w({ pc: 100 }))).toEqual([]);
    expect(judge(fly(run()), w({ ac: 3, disc: T0 - 40 * DAY }))).toEqual([]);
    expect(judge(fly(run()), w({ ac: undefined }))).toEqual([]);
  });
  it("measures to the mapped edge", () => {
    const [a] = judge(fly(run()), { fires: [fire("Bear Creek", 6)], perimeters: [perimeter("Bear Creek", 3, 0, 3)] });
    expect(a.kind).toBe("drop");
    expect(a.edges).toHaveLength(1);
  });
  it("ignores a perimeter first recorded after the leg", () => {
    const leg = fly(run());
    expect(judge(leg, { fires: [fire("Bear Creek", 8)], perimeters: [perimeter("Bear Creek", 4, 0, 4, leg.points.at(-1).t + 3600000)] })).toEqual([]);
  });
});

describe("training and patterns", () => {
  const dips = [[0, 0, 3000]];
  for (const [x, y] of [[8, 0], [8, 10], [-4, 12], [-8, 2]]) dips.push([x - 2, y, 2500], [x, y, 300], [x + 1, y, 300], [x + 3, y, 2500]);
  dips.push([0, 0, 3000]);
  it("makes no claim for training dips", () => {
    const leg = fly(dips);
    expect(judge(leg, { fires: [fire("Old", 8, 1, { ac: 2, disc: T0 - 60 * DAY })] })).toEqual([]);
    expect(judge(leg, { fires: [fire("New", 8, 1, { ac: 2, disc: T0 - 3600000 })] })).toEqual([]);
  });
  it("makes no claim for touch and goes", () => {
    const leg = fly([[-20, 0, 5000], ...orbit(0, 0, 800, 3, 1), [-20, 0, 5000]]);
    for (const p of leg.points) { p.fieldNm = Math.hypot((p.lon - OPEN.lon) * 47, (p.lat - OPEN.lat) * 60); p.fieldFt = GROUND; }
    expect(judge(leg, { fires: [fire("Bear Creek", 2, 1.5)] })).toEqual([]);
  });
});

describe("two fires and gaps", () => {
  it("says unclear for close fires", () => {
    expect(judge(fly(run()), { fires: [fire("Bear Creek", 0, 1), fire("Mill", 0, -1)] })[0].text).toBe("Fire unclear: Bear Creek or Mill");
  });
  it("lists two separate fires in order", () => {
    const way = [[-20, -15, 6000, 250], ...run(200, 0, -15).slice(1, 7), ...run(200, 0, 15).slice(1)];
    expect(judge(fly(way), { fires: [fire("Mill", 0, 15), fire("Bear Creek", 0, -15)] }).map((a) => a.names[0])).toEqual(["Bear Creek", "Mill"]);
  });
  it("does not claim a drop when the signal is lost or gapped", () => {
    for (const w of [{ fires: [bear] }, { fires: [bear], tfrs: [tfr()] }]) {
      const lost = fly([...run().slice(0, 5), [1.5, 0.5, 300], [0, 1, 400], [-1, 0, 300]], { land: false });
      expect(kinds(judge(lost, w))).toEqual(["worked"]);
      const gapped = fly(run());
      const i = gapped.points.findIndex((p) => p.heightFt === 200);
      gapped.points.forEach((p, k) => { if (k > i) p.t += 80000; });
      expect(kinds(judge(gapped, w))).toEqual(["worked"]);
    }
  });
});

describe("other aircraft", () => {
  it("never claims a drop for leads, air attack, or scoopers", () => {
    expect(workRole({ k: "lead" })).toBe("watch");
    expect(workRole({ k: "scooper" })).toBe("scoop");
    expect(workRole({ k: "lat", t: "S-2T" })).toBe("drop");
    const w = { fires: [bear] };
    const lead = judge(fly([[-20, 0, 6000], ...orbit(0, 0, 800), [-20, 0, 6000]]), w, "watch");
    expect(lead[0].text).toBe("Worked Bear Creek Fire");
    expect(kinds(judge(fly([[-20, 0, 6000], ...orbit(0, 0, 2500), [-20, 0, 6000]]), w, "watch"))).toEqual(["worked"]);
    const back = [[-20, 0, 5000]];
    for (let i = 0; i < 4; i++) back.push([-1, 0, 100], [1, 0, 100], [3, 1, 1200], [-3, 1, 1200]);
    back.push([-20, 0, 5000]);
    expect(kinds(judge(fly(back), w, "scoop"))).toEqual(["worked"]);
    expect(kinds(judge(fly(run()), { fires: [bear], tfrs: [tfr()] }, "watch"))).toEqual(["worked"]);
  });
});

describe("recording and background work", () => {
  const HEX = "a5cd6c";
  setLegFleet([{ id: "X-1", h: HEX, k: "lat", t: "MD-87" }]);
  afterAll(() => setLegFleet([]));

  it("saves fire facts, leaves out missing ones, and keeps them on a short poll", async () => {
    const dataDir = tmp();
    let body;
    const rec = createRecorder({ dataDir, settings: cfg, nowMs: () => T0, getFires: async () => body });
    rec.openStorage();
    const feat = (a) => ({ attributes: { IrwinID: "{A}", IncidentName: "Bear Creek", ...a }, geometry: { x: -115, y: 38 } });
    body = { ok: true, features: [feat({ IncidentSize: 120, PercentContained: null, FireDiscoveryDateTime: T0 - DAY, POOState: "US-NV" })] };
    await rec.refreshFires();
    body = { ok: true, shortFields: true, features: [feat({})] };
    await rec.refreshFires();
    const rows = readFileSync(join(dataDir, "fires.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toEqual({ n: "Bear Creek", irwin: "{A}", la: 38, lo: -115, ac: 120, disc: T0 - DAY, st: "US-NV" });
  });

  it("saves numeric TFR limits and keeps the last good details", async () => {
    const dataDir = tmp();
    let feature = tfr({ begin: "2026-07-14 20:00 UTC (PDT)", end: "2026-07-20 20:00 UTC" }).data.areas[0];
    const rec = createRecorder({ dataDir, settings: cfg, nowMs: () => T0, getTfrs: async () => ({ ok: true, features: [feature] }) });
    rec.openStorage();
    await rec.refreshTfrs();
    feature = { ...feature, properties: { ...feature.properties, authority: "", begin: "", end: "", areas: [] } };
    await rec.refreshTfrs();
    const rows = readFileSync(join(dataDir, "tfrs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toMatchObject({ limits: [{ bottom: { v: 0, kind: "agl" }, top: { v: 12000, kind: "msl" } }], start: T0 - DAY, end: Date.parse("2026-07-20T20:00:00Z"), cfr: "14 CFR 91.137(a)(2)" });
    expect(parseBand("surface to 9500 feet MSL").top).toEqual({ v: 9500, kind: "msl" });
    expect(tfrRecord({ areas: [] }, null)).toEqual({ areas: [] });
  });

  function world(leg, events) {
    const dataDir = tmp();
    const pts = recorded(leg, HEX);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    writeFileSync(join(dataDir, "points", HEX, pacificDay(T0) + ".pts"), pts.map(encodePoint).join("\n") + "\n");
    for (const [kind, rows] of Object.entries(events)) writeFileSync(join(dataDir, kind + ".jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const recorder = createRecorder({ dataDir, settings: cfg, nowMs: () => T0 + DAY });
    recorder.openStorage();
    const items = buildDayItems(recorder.readHistory(HEX), cfg, HEX);
    return { dataDir, recorder, items, make: (elevations) => createFireHistory({ recorder, dataDir, settings: cfg, nowMs: () => T0 + DAY, elevations }) };
  }

  it("answers checking at once, retries missing heights, then saves", async () => {
    const { make, items, dataDir } = world(fly(run()), { fires: [bear] });
    let up = false, calls = 0;
    const svc = make(async (pts) => { calls++; return { feet: pts.map(() => (up ? GROUND : null)) }; });
    const start = items[0].start;
    expect(svc.answers(HEX, items).get(start)).toBe("checking");
    await svc.idle();
    expect(svc.answers(HEX, items).get(start).items[0].text).toBe("Height unknown");
    const file = join(dataDir, "legs", HEX, "fire", start + ".json");
    expect(existsSync(file)).toBe(false);
    up = true;
    const again = make(async (pts) => { calls++; return { feet: pts.map(() => GROUND) }; });
    again.answers(HEX, items);
    await again.idle();
    expect(again.answers(HEX, items).get(start).items[0].kind).toBe("drop");
    expect(existsSync(file)).toBe(true);
    expect(make(async () => { throw new Error("no"); }).answers(HEX, items).get(start).items[0].kind).toBe("drop");
    expect(calls).toBe(2);
  });

  it("reads real tile files and old recordings", async () => {
    const leg = fly(run());
    const { make, items, dataDir } = world(leg, { fires: [fire("Bear Creek", 0, 0, { ac: undefined, pc: undefined, disc: undefined })], tfrs: [tfr()] });
    const png = new PNG({ width: 256, height: 256 });
    const e = Math.round(GROUND / 3.28084) + 32768;
    for (let i = 0; i < png.data.length; i += 4) png.data.set([e >> 8, e & 255, 0, 255], i);
    const buf = PNG.sync.write(png);
    const a = worldPixel(OPEN.lat + 0.2, OPEN.lon - 0.6), b = worldPixel(OPEN.lat - 0.2, OPEN.lon + 0.3);
    for (let x = Math.floor(a.x / 256); x <= b.x / 256; x++) {
      mkdirSync(join(dataDir, "terrain", "12", String(x)), { recursive: true });
      for (let y = Math.floor(a.y / 256); y <= b.y / 256; y++) writeFileSync(join(dataDir, "terrain", "12", String(x), y + ".png"), buf);
    }
    const svc = make();
    svc.answers(HEX, items);
    await svc.idle();
    expect(svc.answers(HEX, items).get(items[0].start).items[0].text).toBe("Likely dropped · Bear Creek Fire");
  });

  it("makes no claim in Australia", async () => {
    const o = { lat: -33.6, lon: 150.78 };
    const { make, items } = world(fly(run(), { o }), { fires: [fire("Bush", 0, 0, {}, o)], tfrs: [tfr({ o })] });
    const svc = make(async (pts) => ({ feet: pts.map(() => GROUND) }));
    svc.answers(HEX, items);
    await svc.idle();
    expect(svc.answers(HEX, items).size).toBe(0);
    expect(at(0, 0, o)).toEqual(o);
  });
});

describe("landing after a pass, and disaster TFRs", () => {
  const circle = () => {
    const z = tfr();
    z.data.areas[0].geometry = { type: "Polygon", coordinates: [Array.from({ length: 33 }, (_, i) => { const p = at(5 * Math.cos((i / 32) * 2 * Math.PI), 5 * Math.sin((i / 32) * 2 * Math.PI)); return [p.lon, p.lat]; })] };
    return z;
  };
  const way = [[-20, 0, 6000, 250], [-8, 0, 3000], [-4, 1, 1800], [-1, 0, 200], [1, 0, 200], [3, 0, 1500], [5, 0, 1500], [6.5, 0, 300]];
  it("counts a landing as leaving", () => {
    const leg = { ...fly(way), landedAt: "SBD" };
    const [a] = judge(leg, { fires: [bear], tfrs: [circle()] });
    expect(a.kind).toBe("drop");
    expect(a.why).toMatch(/Then landed at SBD\.$/);
    const slowWay = [...way.slice(0, 5), [2, 0, 1200, 60], [-2, 2, 1500, 60], [2, 2, 1500, 60], [-2, 3, 1500, 60], [3, 2, 300]];
    const [b] = judge({ ...fly(slowWay), landedAt: "SBD" }, { fires: [bear] });
    expect(b.why).toMatch(/Then landed at SBD\.$/);
    expect(kinds(judge({ ...fly(way.slice(0, 6), { land: false }), landedAt: null }, { fires: [bear], tfrs: [circle()] }))).toEqual(["worked"]);
  });
  it("needs an active fire when the TFR gives no fire word", () => {
    const old = fire("Old", 0, 0, { pc: 100, disc: T0 - 90 * DAY });
    const relief = tfr({ reason: "TO PROVIDE A SAFE ENVIRONMENT FOR DISASTER RELIEF ACFT OPS" });
    expect(judge(fly(run()), { fires: [old], tfrs: [relief] })).toEqual([]);
    expect(judge(fly(run()), { fires: [fire("Unk", 0, 0, { ac: undefined })], tfrs: [relief] })).toEqual([]);
    expect(kinds(judge(fly(run()), { fires: [bear], tfrs: [relief] }))).toEqual(["drop"]);
    const faa = tfr({ reason: "TO PROVIDE A SAFE ENVIRONMENT FOR FIRE FIGHTING ACFT OPS" });
    expect(judge(fly(run()), { tfrs: [faa] })[0].text).toBe("Likely dropped · TFR 5/6914");
  });
  it("gives SEATs every answer and recon none", () => {
    expect(workRole({ k: "seat", t: "AT-802" })).toBe("drop");
    expect(workRole({ k: "recon", t: "King Air" })).toBe(null);
  });
});
