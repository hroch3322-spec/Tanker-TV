import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRosterStore } from "./roster-store.mjs";
import { callSignOnDay } from "../src/lib/crews.mjs";
import { disambiguateNames, orgWord } from "../src/lib/leadPage.mjs";
import { filterFleet } from "../src/lib/fleetFilter.ts";
import { hexForNNumber } from "../src/lib/roster-rules.mjs";
import { startTestServer } from "./test-server.mjs";
import { setLegAssigns, setLegFleet, shipOnDay } from "./legs.mjs";
import { matchTail } from "../src/lib/roster.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const bases = [{ n: "Made Field", c: "ZZZ", g: "RMCC", la: 39.1, lo: -105.2, el: 6000, v: false, l: true, m: false }];

function n(reg) {
  return { r: reg, h: hexForNNumber(reg) };
}

const fleet = [
  { id: "Z-11", k: "lead", ...n("N111ZZ"), t: "King Air 200", sil: "BE20", o: "Owner A", g: 0, v: false, spd: 210, q: { lead: true, evaluator: true } },
  { id: "Z-15", k: "lead", ...n("N222ZZ"), t: "King Air 90", sil: "BE9L", o: "Owner B", g: 0, v: false, spd: 180, q: { lead: true } },
  { id: "Z-12", k: "lead", ...n("N333ZZ"), t: "King Air 200", sil: "BE20", o: "Owner C", g: 0, v: false, spd: 200, q: { leadT: true, training: true } },
  { id: "Z-19", k: "lead", r: "", h: "", t: "", o: "", g: 0, v: false, q: { lead: true } },
  { id: "K-6", k: "lead", ...n("N444ZZ"), t: "King Air 200", o: "Owner D", g: 0, v: false, q: { lead: true } },
  { id: "C-6", k: "lead", ...n("N555ZZ"), t: "King Air 200", o: "Owner E", g: 0, v: false, q: { lead: true } },
  { id: "T-90", k: "lat", ...n("N900ZZ"), t: "BAe 146-200", o: "Tanker Co", g: 3000, v: false },
  { id: "S-90", k: "seat", ...n("N901ZZ"), t: "AT-802", o: "Seat Co", g: 800, v: false },
  { id: "AA90", k: "aa", ...n("N902ZZ"), t: "Cessna 550", o: "AA Co", g: 0, v: false },
];

function fresh() {
  return mkdtempSync(join(tmpdir(), "atv-pilots-"));
}

function open(dataDir = fresh(), now = "2026-12-30T18:00:00Z") {
  let ms = Date.parse(now);
  const store = createRosterStore({ dataDir, fleet, bases, nowMs: () => ms });
  return { dataDir, store, setNow(next) { ms = Date.parse(next); } };
}

function counts(snap) {
  const planes = snap.fleet.filter((row) => row.k === "lead" && row.role !== "hlco");
  const pairs = planes.filter((row) => row.pilotId && !row.loose);
  return { pilots: snap.pilots.length, aircraft: planes.length, pairs: pairs.length };
}

describe("pilots and planes", () => {
  it("upgrades made-up old data once and keeps the same pairs", () => {
    const dataDir = fresh();
    mkdirSync(join(dataDir, "roster"), { recursive: true });
    writeFileSync(join(dataDir, "roster", "current.json"), JSON.stringify({
      rev: 2,
      fleet: {
        "Z-11": { v: 1, record: { ...fleet[0], off: true, offWhy: "crew rest" } },
      },
      bases: {},
      crews: {},
      ships: {},
      assigns: [],
      leads: { "Z-11": { v: 1, record: { org: "fs", first: "Q", last: "Z", days: {} } } },
      leadCrews: {},
      onboard: {},
      status: {},
      log: [],
    }));
    const first = createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T18:00:00Z") });
    const snap = first.snapshot();
    expect(existsSync(join(dataDir, "roster", "kept-before-pilots-planes.json"))).toBe(true);
    expect(snap.pilotsPlanesMoved).toBe(true);
    expect(snap.fleet.find((row) => row.id === "Z-11").r).toBe("N111ZZ");
    expect(snap.fleet.find((row) => row.id === "Z-15").r).toBe("N222ZZ");
    expect(snap.pilots.find((row) => row.id === "Z-19").r).toBe("");
    expect(snap.fleet.find((row) => row.id === "Z-11").off).toBe(true);
    expect(snap.fleet.find((row) => row.id === "T-90").o).toBe("Tanker Co");
    expect(snap.fleet.find((row) => row.id === "S-90").k).toBe("seat");
    expect(snap.fleet.find((row) => row.id === "AA90").id).toBe("AA90");
    const before = counts(snap);
    const saved = JSON.parse(readFileSync(join(dataDir, "roster", "current.json"), "utf8"));
    const second = createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T18:00:00Z") });
    const again = second.snapshot();
    expect(counts(again)).toEqual(before);
    expect(JSON.parse(readFileSync(join(dataDir, "roster", "current.json"), "utf8")).rev).toBe(saved.rev);
    expect(again.fleet.find((row) => row.id === "Z-11").r).toBe("N111ZZ");
  });

  it("attaches, swaps, takes, and takes a pilot off", async () => {
    const { store } = open();
    const taken = await store.saveLead({ key: "Z-19", version: 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N111ZZ", moveTail: true });
    expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.r === "N111ZZ").pilotId).toBe("Z-19");
    expect(store.snapshot().pilots.find((row) => row.id === "Z-11").r).toBe("");
    const swap = await store.saveLead({ key: "Z-19", version: store.leadPage("Z-19").version, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N222ZZ", moveTail: true });
    expect(swap.status, JSON.stringify(swap.body)).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.r === "N222ZZ").pilotId).toBe("Z-19");
    expect(store.snapshot().fleet.find((row) => row.r === "N111ZZ").loose).toBe(true);
    const asked = await store.savePlane({ key: "N222ZZ", name: "Q", day: "2026-12-30", record: { r: "N222ZZ" }, pilotId: "Z-11" });
    expect(asked.status).toBe(409);
    expect(String(asked.body.error)).toMatch(/has N222ZZ/);
    const moved = await store.savePlane({ key: "N111ZZ", name: "Q", day: "2026-12-30", record: { r: "N111ZZ" }, pilotId: "Z-15" });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.r === "N111ZZ").pilotId).toBe("Z-15");
    const off = await store.saveLead({ key: "Z-19", version: store.leadPage("Z-19").version, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "none" });
    expect(off.status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.r === "N222ZZ").loose).toBe(true);
    expect(store.snapshot().pilots.find((row) => row.id === "Z-19").r).toBe("");
  });

  it("lets a trainer and trainee share one aircraft", async () => {
    const { store } = open();
    const saved = await store.saveLead({
      key: "Z-11", version: 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs",
      crew: { setup: 2, seats: { left: { id: "Z-11" }, right: { id: "Z-12" } } },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const snap = store.snapshot({ day: "2026-12-30" });
    const shown = snap.fleet.find((row) => row.id === "Z-11");
    const trainee = snap.fleet.find((row) => row.id === "Z-12");
    expect(shown.r).toBe("N111ZZ");
    expect(trainee.withPilot).toBe("Z-11");
    expect(trainee.h || "").toBe("");
    expect(snap.fleet.filter((row) => row.k === "lead" && row.h === shown.h).length).toBe(1);
  });

  it("keeps a pilot save off the aircraft and an aircraft save off the pilot", async () => {
    const { store } = open();
    const plane = store.planePage("N111ZZ");
    const savedPlane = await store.savePlane({ key: "N111ZZ", name: "Q", record: { ...plane.row, o: "New Owner", color: "White" } });
    expect(savedPlane.status).toBe(200);
    expect(store.planePage("N111ZZ").row.o).toBe("New Owner");
    expect(store.planePage("N111ZZ").row.color).toBe("White");
    expect(store.leadPage("Z-11").profile.first || "").toBe("");
    const savedPilot = await store.saveLead({ key: "Z-11", version: 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N111ZZ", q: { lead: true, evaluator: true, asm: true } });
    expect(savedPilot.status).toBe(200);
    expect(store.planePage("N111ZZ").row.o).toBe("New Owner");
    expect(store.planePage("N111ZZ").row.color).toBe("White");
    expect(store.leadPage("Z-11").row.q.asm).toBe(true);
    expect(store.logPage(0, 5).rows[0].summary).toMatch(/quals/);
    expect((await store.saveLead({ key: "Z-11", version: store.leadPage("Z-11").version, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "none", q: { lead: true, evaluator: true, asm: true } })).status).toBe(200);
    expect(store.logPage(0, 5).rows[0].summary).toMatch(/took off N111ZZ/);
    expect(store.logPage(0, 5).rows[0].summary).not.toMatch(/quals/);
  });

  it("removes a pilot without the aircraft, and an aircraft without the pilot", async () => {
    const { store } = open();
    const gonePilot = await store.remove({ kind: "fleet", key: "Z-11", version: 0, name: "Q" });
    expect(gonePilot.status).toBe(200);
    expect(store.snapshot().pilots.some((row) => row.id === "Z-11")).toBe(false);
    expect(store.snapshot().fleet.find((row) => row.r === "N111ZZ").loose).toBe(true);
    const gonePlane = await store.remove({ kind: "fleet", key: "N222ZZ", version: 0, name: "Q" });
    expect(gonePlane.status, JSON.stringify(gonePlane.body)).toBe(200);
    expect(store.snapshot().fleet.some((row) => row.r === "N222ZZ")).toBe(false);
    expect(store.snapshot().pilots.find((row) => row.id === "Z-15").r).toBe("");
  });

  it("keeps the morning pilot on a mid-day swap", async () => {
    const { store, setNow } = open(fresh(), "2026-12-30T16:00:00Z");
    const morning = Date.parse("2026-12-30T16:30:00Z");
    setNow("2026-12-30T20:00:00Z");
    const moved = await store.saveLead({ key: "Z-15", version: 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N111ZZ", moveTail: true });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const hex = hexForNNumber("N111ZZ");
    const afternoon = Date.parse("2026-12-30T20:30:00Z");
    expect(store.callSignOn(hex, "2026-12-30", "N111ZZ", morning)).toBe("Z-11");
    expect(store.callSignOn(hex, "2026-12-30", "N111ZZ", afternoon)).toBe("Z-15");
    expect(callSignOnDay(store.snapshot().assigns, hex, "2026-12-30", "N111ZZ")).toBe("Z-15");
  });

  it("leaves a leadplane with no pilot out of coverage", () => {
    const { store } = open();
    return store.saveLead({ key: "Z-11", version: 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "none" }).then((saved) => {
      expect(saved.status).toBe(200);
      const loose = store.snapshot().fleet.find((row) => row.r === "N111ZZ");
      expect(loose.loose).toBe(true);
      expect(loose.pilotId).toBeFalsy();
    });
  });

  it("adds the organization when two names in a list match", () => {
    const names = disambiguateNames([
      { name: "Lead 6", orgWord: orgWord({ org: "blm" }, "K-6"), initials: "AB" },
      { name: "Lead 6", orgWord: orgWord({ org: "cal" }, "C-6"), initials: "CD" },
    ]);
    expect(names).toEqual(["Lead 6 · Kilo · AB", "Lead 6 · Charlie · CD"]);
  });

  it("keeps a starred Lead on the aircraft after the upgrade", () => {
    const { store } = open();
    const plane = store.snapshot().fleet.find((row) => row.id === "Z-11");
    const shown = filterFleet(store.snapshot().fleet, "custom", ["Z-11"]);
    expect(shown.some((row) => row.aircraftId === plane.aircraftId || row.r === "N111ZZ")).toBe(true);
    const moved = filterFleet(store.snapshot().fleet, "custom", [plane.aircraftId]);
    expect(moved.some((row) => row.r === "N111ZZ")).toBe(true);
  });

  it("undoes attach, plane save, take off, and remove", async () => {
    const { store } = open();
    const attached = await store.saveLead({ key: "Z-19", version: 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N111ZZ", moveTail: true });
    expect(attached.status).toBe(200);
    const attachId = store.logPage(0, 5).rows[0].id;
    expect((await store.undo({ id: attachId, name: "Q" })).status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.id === "Z-11").r).toBe("N111ZZ");
    expect(store.snapshot().pilots.find((row) => row.id === "Z-19").r).toBe("");

    const plane = store.planePage("N222ZZ");
    expect((await store.savePlane({ key: "N222ZZ", name: "Q", record: { ...plane.row, color: "Blue" } })).status).toBe(200);
    const planeId = store.logPage(0, 5).rows[0].id;
    expect((await store.saveLead({ key: "Z-11", version: store.leadPage("Z-11").version, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N111ZZ", q: { lead: true, evaluator: true, maffs: true } })).status).toBe(200);
    const qualId = store.logPage(0, 5).rows[0].id;
    expect((await store.undo({ id: qualId, name: "Q" })).status).toBe(200);
    expect(store.planePage("N222ZZ").row.color).toBe("Blue");
    expect((await store.undo({ id: planeId, name: "Q" })).status).toBe(200);
    expect(store.planePage("N222ZZ").row.color || "").toBe("");

    expect((await store.saveLead({ key: "Z-15", version: store.leadPage("Z-15").version, name: "Q", day: "2026-12-30", first: "A", last: "B", org: "fs", aircraft: "none" })).status).toBe(200);
    const offId = store.logPage(0, 5).rows[0].id;
    expect((await store.undo({ id: offId, name: "Q" })).status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.id === "Z-15").r).toBe("N222ZZ");

    expect((await store.remove({ kind: "fleet", key: "Z-11", version: 0, name: "Q" })).status).toBe(200);
    const removeId = store.logPage(0, 5).rows[0].id;
    expect((await store.undo({ id: removeId, name: "Q" })).status).toBe(200);
    expect(store.snapshot().pilots.some((row) => row.id === "Z-11")).toBe(true);
    expect(store.snapshot().fleet.find((row) => row.r === "N111ZZ").pilotId).toBe("Z-11");
  });

  it("keeps assigns as the only aircraft truth when old live data is upgraded", async () => {
    const oldRoot = mkdtempSync(join(tmpdir(), "atv-old-tv-"));
    execFileSync("bash", ["-lc", `git archive 8d6318e | tar -x -C ${JSON.stringify(oldRoot)}`], { cwd: ROOT });
    const dataDir = mkdtempSync(join(tmpdir(), "atv-old-data-"));
    const script = join(oldRoot, "make-old.mjs");
    writeFileSync(script, `
      import { createRosterStore } from "./server/roster-store.mjs";
      import { hexForNNumber } from "./src/lib/roster-rules.mjs";
      const n = (reg) => ({ r: reg, h: hexForNNumber(reg) });
      const fleet = [
        { id: "Z-21", k: "lead", ...n("N211ZZ"), t: "King Air 200", o: "Owner A", g: 0, v: false, q: { lead: true } },
        { id: "Z-22", k: "lead", ...n("N222ZZ"), t: "King Air 90", o: "Owner B", g: 0, v: false, q: { lead: true } },
        { id: "Z-23", k: "lead", r: "", h: "", t: "", o: "", g: 0, v: false, q: { lead: true } },
        { id: "Z-31", k: "lead", ...n("N311ZZ"), t: "King Air 200", o: "Owner C", g: 0, v: false, q: { lead: true, evaluator: true } },
        { id: "Z-32", k: "lead", ...n("N322ZZ"), t: "King Air 200", o: "Owner D", g: 0, v: false, q: { leadT: true } },
        { id: "Z-41", k: "lead", ...n("N411ZZ"), t: "King Air 200", o: "Owner E", g: 0, v: false, q: { asm: true } },
      ];
      const bases = [{ n: "Made Field", c: "ZZZ", g: "RMCC", la: 39.1, lo: -105.2, el: 6000, v: false, l: true, m: false }];
      const store = createRosterStore({ dataDir: ${JSON.stringify(dataDir)}, fleet, bases, nowMs: () => Date.parse("2026-12-30T18:00:00Z") });
      const save = async (key, extra) => {
        const page = store.leadPage(key);
        const crew = extra.crew ? { ...extra.crew, confirmJoin: true } : undefined;
        const result = await store.saveLead({ key, version: page ? page.version : 0, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", ...extra, crew });
        if (result.status !== 200) throw new Error(key + " " + JSON.stringify(result.body));
      };
      await save("Z-22", { aircraft: "N211ZZ", moveTail: true });
      await save("Z-22", { aircraft: "N222ZZ", moveTail: true });
      await save("Z-23", { aircraft: "none" });
      await save("Z-31", { aircraft: "N311ZZ", crew: { setup: 2, seats: { left: { id: "Z-31" }, right: { id: "Z-32" } } } });
      await save("Z-41", { aircraft: "N411ZZ", crew: { setup: 4, seats: { left: { id: "Z-41" }, right: { initials: "Q Z" } } } });
      await save("Z-41", { aircraft: "none", crew: { setup: 4, seats: { left: { id: "Z-41" }, right: { initials: "Q Z" } } } });
      const imported = await store.importCrews({ name: "Q", file: { asOf: "2026-12-30", crews: [{ cs: "Z-22", kind: "lead", tail: "N222ZZ", q: { lead: true }, pilot: "Q Z" }] } });
      if (imported.status !== 200) throw new Error(JSON.stringify(imported.body));
    `);
    execFileSync(process.execPath, [script], { cwd: oldRoot });
    const oldFleet = [
      { id: "Z-21", k: "lead", r: "N211ZZ", h: hexForNNumber("N211ZZ"), t: "King Air 200", o: "Owner A", g: 0, v: false, q: { lead: true } },
      { id: "Z-22", k: "lead", r: "N222ZZ", h: hexForNNumber("N222ZZ"), t: "King Air 90", o: "Owner B", g: 0, v: false, q: { lead: true } },
      { id: "Z-23", k: "lead", r: "", h: "", t: "", o: "", g: 0, v: false, q: { lead: true } },
      { id: "Z-31", k: "lead", r: "N311ZZ", h: hexForNNumber("N311ZZ"), t: "King Air 200", o: "Owner C", g: 0, v: false, q: { lead: true, evaluator: true } },
      { id: "Z-32", k: "lead", r: "N322ZZ", h: hexForNNumber("N322ZZ"), t: "King Air 200", o: "Owner D", g: 0, v: false, q: { leadT: true } },
      { id: "Z-41", k: "lead", r: "N411ZZ", h: hexForNNumber("N411ZZ"), t: "King Air 200", o: "Owner E", g: 0, v: false, q: { asm: true } },
    ];
    const store = createRosterStore({ dataDir, fleet: oldFleet, bases, nowMs: () => Date.parse("2026-12-30T18:00:00Z") });
    const snap = store.snapshot({ day: "2026-12-30" });
    expect(snap.pilots.find((row) => row.id === "Z-21").r).toBe("");
    expect(snap.fleet.find((row) => row.r === "N211ZZ").loose).toBe(true);
    expect(snap.fleet.find((row) => row.id === "Z-22").r).toBe("N222ZZ");
    expect(store.leadPage("Z-22", { day: "2026-12-30" }).profile.first).toBe("Q");
    expect(store.leadPage("Z-22", { day: "2026-12-30" }).profile.last).toBe("Z");
    expect(snap.pilots.find((row) => row.id === "Z-22").first).toBe("Q");
    expect(snap.pilots.find((row) => row.id === "Z-22").last).toBe("Z");
    expect(snap.pilots.find((row) => row.id === "Z-23").r).toBe("");
    expect(snap.fleet.find((row) => row.id === "Z-31").r).toBe("N311ZZ");
    expect(snap.pilots.find((row) => row.id === "Z-32").r).toBe("N311ZZ");
    expect(snap.pilots.find((row) => row.id === "Z-32").withPilot).toBe("Z-31");
    expect(snap.fleet.some((row) => row.id === "Z-32" && row.r === "N322ZZ")).toBe(false);
    expect(snap.pilots.find((row) => row.id === "Z-41").leadShow).toBe("Bravo 4-1");
    expect(snap.pilots.find((row) => row.id === "Z-41").r).toBe("");
    expect(store.logPage(0, 30).rows.some((row) => String(row.summary).includes("left with no aircraft"))).toBe(false);
    const planes = store.leadPage("Z-32", { day: "2026-12-30" }).planes;
    expect(planes.some((row) => !row.r)).toBe(false);
    expect(planes.find((row) => row.r === "N311ZZ").pilotId).toBe("Z-31");
  });

  it("keeps tanker, seat, scooper, recon, and air attack names in history", () => {
    setLegFleet([
      { id: "T-90", r: "N900ZZ", h: "aa90aa", k: "lat" },
      { id: "S-90", r: "N901ZZ", h: "aa90ab", k: "seat" },
      { id: "SC-90", r: "N902ZZ", h: "aa90ac", k: "scooper" },
      { id: "R-90", r: "N903ZZ", h: "aa90ad", k: "recon" },
      { id: "AA90", r: "N904ZZ", h: "aa90ae", k: "aa" },
      { id: "N905ZZ", r: "N905ZZ", h: "aa90af", k: "lead", loose: true },
      { id: "Z-11", pilotId: "Z-11", r: "N111ZZ", h: "aa90b0", k: "lead" },
    ]);
    setLegAssigns([{ cs: "Z-11", h: "aa90b0", r: "N111ZZ", from: "2000-01-01", to: null }, { cs: "AA90", h: "aa90ae", r: "N904ZZ", from: "2000-01-01", to: null }]);
    const when = Date.parse("2026-12-30T18:00:00Z");
    expect(shipOnDay("aa90aa", when).id).toBe("T-90");
    expect(shipOnDay("aa90ab", when).id).toBe("S-90");
    expect(shipOnDay("aa90ac", when).id).toBe("SC-90");
    expect(shipOnDay("aa90ad", when).id).toBe("R-90");
    expect(shipOnDay("aa90ae", when).id).toBe("AA90");
    expect(shipOnDay("aa90af", when).id).toBe("N905ZZ");
    expect(shipOnDay("aa90b0", when).id).toBe("Z-11");
    setLegFleet([]);
    setLegAssigns([]);
  });

  it("finds a shared aircraft by either pilot and names a contractor by who they fly for", () => {
    const plane = { id: "Z-31", pilotId: "Z-31", crewMate: "Z-32", k: "lead", r: "N311ZZ", aircraftId: "N311ZZ", leadShow: "Lead 3-1", t: "King Air" };
    expect(matchTail("Lead 3-1", plane)).toBe(true);
    expect(matchTail("Lead 3-2", plane)).toBe(true);
    expect(orgWord({ org: "contract", flyingFor: "cal", company: "" }, "Z-88")).toBe("Charlie");
  });

  it("says plainly that an undo can't be undone", async () => {
    const { store } = open();
    const plane = store.planePage("N222ZZ");
    expect((await store.savePlane({ key: "N222ZZ", name: "Q", record: { ...plane.row, color: "Blue" } })).status).toBe(200);
    const planeId = store.logPage(0, 5).rows[0].id;
    expect((await store.undo({ id: planeId, name: "Q" })).status).toBe(200);
    const undoId = store.logPage(0, 5).rows[0].id;
    const again = await store.undo({ id: undoId, name: "Q" });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe("An undo can't be undone.");
    expect((await store.saveLead({ key: "Z-11", version: store.leadPage("Z-11").version, name: "Q", day: "2026-12-30", first: "Q", last: "Z", org: "fs", aircraft: "N111ZZ", q: { lead: true, evaluator: true, maffs: true } })).status).toBe(200);
    const leadId = store.logPage(0, 5).rows[0].id;
    expect((await store.undo({ id: leadId, name: "Q" })).status).toBe(200);
    const leadUndo = store.logPage(0, 5).rows[0].id;
    const leadAgain = await store.undo({ id: leadUndo, name: "Q" });
    expect(leadAgain.status).toBe(400);
    expect(leadAgain.body.error).toBe("An undo can't be undone.");
  });

  it("asks an old page to refresh instead of saving", async () => {
    const dataDir = fresh();
    createRosterStore({ dataDir, fleet, bases });
    let child;
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        EDITOR_PASS: "fake-editor-pass-do-not-use",
        ATV_DATA_DIR: dataDir,
      },
    }));
    try {
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        try {
          if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 100));
      }
      const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
      const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
      const auth = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ password: "fake-editor-pass-do-not-use" }) });
      const token = (await auth.json()).token;
      const stale = await fetch(`http://127.0.0.1:${port}/api/roster/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": token },
        body: JSON.stringify({ kind: "fleet", key: "T-90", version: 0, record: fleet.find((row) => row.id === "T-90"), name: "Q" }),
      });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ error: "Tanker TV was updated. Refresh the page." });
    } finally {
      child.kill("SIGTERM");
    }
  }, 20000);
});
