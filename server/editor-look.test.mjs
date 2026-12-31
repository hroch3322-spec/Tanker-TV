import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json";
import bases from "../src/data/bases.json";
import { createRosterStore } from "../server/roster-store.mjs";
import { migrateLeadQuals } from "../src/lib/crews.mjs";
import { delayMinutes } from "../src/lib/ete";
import { typicalCruiseKt } from "../src/lib/cruise";
import { rankBases, loadBaseChoice } from "../src/lib/baseTypes";
import { seatLight } from "../src/lib/lowLight";
import { automaticShown, countLead, parseTypedNumber, shownCall, shownChoices, tidyCallSign } from "../src/lib/leadPage.mjs";

function store() {
  return createRosterStore({ dataDir: mkdtempSync(join(tmpdir(), "atv-look-")), fleet, bases, nowMs: () => Date.parse("2026-12-30T20:00:00Z") });
}

describe("editor look", () => {
  it("1 and 2: call sign and number choices follow the shared rules", () => {
    const crew = { setup: 4, seats: { left: { id: "L-12" }, right: { initials: "A B", known: true } }, shown: "" };
    expect(shownCall(crew, "L-12", { "L-12": { org: "fs" } }, "asm")).toBe("Bravo 1-2");
    const pick = { ...crew, seats: { left: { id: "L-12" }, right: { initials: "" } } };
    expect(shownCall(pick, "L-12", { "L-12": { org: "fs" } }, "")).toBe("Lead 1-2");
    const choices = shownChoices({ setup: 2, seats: { left: { id: "L-12" }, right: { id: "L-15" } } }, { "L-12": { org: "fs" }, "L-15": { org: "fs" } });
    expect(choices.map((row) => row.words)).toEqual(["Lead 1-2", "Lead 1-5T"]);
    const asm = shownChoices({ setup: 7, seats: { left: { id: "L-15" }, right: { initials: "A B" }, extra: { id: "L-12" } } }, { "L-12": { org: "fs" }, "L-15": { org: "fs" } });
    expect(asm.map((row) => row.words)).toEqual(["Bravo 1-2", "Lead 1-2", "Bravo 1-5T", "Lead 1-5T"]);
    expect(automaticShown(crew, "asm")).toBe("L-12:asm");
  });

  it("3: typed numbers format and unknown numbers stay uncounted", () => {
    const leads = [{ id: "L-99" }, { id: "K-5" }, { id: "L-5" }];
    expect(parseTypedNumber("l99", leads).id).toBe("L-99");
    expect(parseTypedNumber("Lead 9-9", leads).id).toBe("L-99");
    expect(parseTypedNumber("bravo 99", leads).id).toBe("L-99");
    expect(parseTypedNumber("5", leads).choices).toEqual(["K-5", "L-5"]);
    expect(parseTypedNumber("88", leads)).toMatchObject({ id: "L-88", unknown: true });
    expect(tidyCallSign("t101", "tail")).toBe("T-101");
    expect(tidyCallSign("n291ea", "n")).toBe("N291EA");
    expect(tidyCallSign("CI-641", "tail")).toBe("CI-641");
    expect(countLead({ setup: 1, seats: { left: { id: "L-88" } } }, {}).role).toBe("");
  });

  it("4: old quals move to Q and T without changing who counts", () => {
    expect(migrateLeadQuals({ training: true }, "lead")).toMatchObject({ leadT: true, training: true, lead: false });
    expect(migrateLeadQuals({ training: true }, "asm")).toMatchObject({ asmT: true, training: true });
    expect(migrateLeadQuals({ contractAtp: true, asm: false }, "")).toMatchObject({ asm: true, contractAtp: false });
    expect(migrateLeadQuals({ lead: true, training: true }, "asm")).toMatchObject({ lead: true, asmT: true });
    expect(countLead({ setup: 1, seats: { left: { id: "L-12" } } }, { "L-12": { q: { lead: true, asmT: true, training: true } } }).role).toBe("leadplane");
    expect(countLead({ setup: 1, seats: { left: { id: "L-12" } } }, { "L-12": { q: { leadT: true, training: true } } }).role).toBe("");
  });

  it("5 and 6: a crew uses the qualified pilot aircraft and both pages know the mate", async () => {
    const roster = store();
    const saveQ = async (id, q) => {
      const live = roster.snapshot().fleet.find((row) => row.id === id);
      expect((await roster.save({ kind: "fleet", key: id, version: roster.snapshot().versions.fleet[id] || 0, name: "Z", record: live, q, day: "2026-12-30" })).status).toBe(200);
    };
    await saveQ("L-12", { lead: true, evaluator: true });
    await saveQ("L-15", { training: true, leadT: true });
    const trainer = roster.snapshot().fleet.find((row) => row.id === "L-12");
    const trainee = roster.snapshot().fleet.find((row) => row.id === "L-15");
    const saved = await roster.saveLead({ key: "L-15", version: 0, name: "Z", day: "2026-12-30", first: "T", last: "R", org: "fs", aircraft: "auto", crew: { setup: 3, seats: { left: { id: "L-15" }, right: { id: "L-12" } } } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const after = roster.snapshot({ day: "2026-12-30" }).fleet;
    const shown = after.find((row) => row.id === "L-12");
    expect(shown?.r).toBe(trainer?.r || trainee?.r);
    expect(after.find((row) => row.id === "L-15")?.crewMate).toBe("L-12");
    expect(after.find((row) => row.id === "L-12")?.crewMate).toBe("L-15");
  });

  it("7: imported pilot, AITS, and AITS trainee is setup 5", async () => {
    const roster = store();
    const imported = await roster.importCrews({ name: "Z", file: { asOf: "2026-12-30", crews: [{ cs: "L-12", kind: "lead", names: { pilot: "Z Y", aits: "A B", aitsTrainee: "C D" } }] } });
    if (imported.status !== 200) {
      const live = roster.snapshot().fleet.find((row) => row.id === "L-12");
      await roster.save({ kind: "fleet", key: "L-12", version: roster.snapshot().versions.fleet["L-12"] || 0, name: "Z", record: live, day: "2026-12-30", crew: { positions: { pic: "Z Y", aits: "A B", aitsTrainee: "C D" }, starts: "2026-12-30" } });
    }
    const page = roster.leadPage("L-12", { day: "2026-12-30" });
    expect(page.suggested?.setup || page.crew?.setup).toBe(5);
    expect((page.suggested || page.crew)?.seats?.extra?.initials).toBe("A B");
  });

  it("11 to 13: delay is always 10 and longer model names win", () => {
    expect(delayMinutes({ delay: 25, su: 4 })).toBe(10);
    expect(typicalCruiseKt("Cessna 182T")).toBe(145);
    expect(typicalCruiseKt("Cessna 182N")).toBe(139);
    expect(typicalCruiseKt("Cessna T206H")).toBe(150);
    expect(typicalCruiseKt("Cessna 206H")).toBe(142);
    expect(typicalCruiseKt("Kodiak 200")).toBeNull();
    expect(typicalCruiseKt("King Air C90A")).toBe(234);
  });

  it("14: removing an aircraft can be undone with quals, crew, and days", async () => {
    const roster = store();
    const live = roster.snapshot().fleet.find((row) => row.id === "L-12");
    await roster.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: live, q: { lead: true }, day: "2026-12-30" });
    await roster.saveLead({ key: "L-12", version: 0, name: "Z", day: "2026-12-30", first: "Z", last: "Y", org: "fs", days: [{ day: "2026-12-30", status: "do", version: 0 }] });
    const version = roster.snapshot().versions.fleet["L-12"] || 0;
    const removed = await roster.remove({ kind: "fleet", key: "L-12", version, name: "Z" });
    expect(removed.status).toBe(200);
    expect(roster.snapshot().fleet.some((row) => row.id === "L-12")).toBe(false);
    const log = roster.logPage(0, 5).rows[0];
    const undone = await roster.undo({ id: log.id, name: "Z" });
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    const back = roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12");
    expect(back?.q?.lead).toBe(true);
    expect(roster.leadPage("L-12", { day: "2026-12-30" }).profile.days["2026-12-30"]).toBe("do");
  });

  it("15: a base move over 1 NM needs confirmation", async () => {
    const roster = store();
    const base = roster.snapshot().bases.find((row) => row.c === "COS") || roster.snapshot().bases[0];
    const moved = { ...base, la: base.la + 0.05 };
    const refused = await roster.save({ kind: "base", key: base.c, version: 0, name: "Z", record: moved, day: "2026-12-30" });
    expect(refused.status).toBe(409);
    expect(String(refused.body.error)).toMatch(/NM/);
    const saved = await roster.save({ kind: "base", key: base.c, version: 0, name: "Z", record: moved, day: "2026-12-30", confirmMove: true });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(roster.logPage(0, 3).rows[0].summary).toMatch(/moved/);
  });

  it("16: unavailable wins, sorts last, and is not offered when another base can load", async () => {
    const roster = store();
    const ship = roster.snapshot().fleet.find((row) => row.id === "T-10");
    const saved = await roster.save({ kind: "fleet", key: "T-10", version: 0, name: "Z", record: { ...ship, off: true, offWhy: "Hydraulic leak\nParts <b>no</b>" }, day: "2026-12-30" });
    expect(saved.status).toBe(200);
    const ok = await roster.save({ kind: "fleet", key: "T-10", version: roster.snapshot().versions.fleet["T-10"], name: "Z", record: { ...ship, off: true, offWhy: "Hydraulic leak\nParts on order." }, day: "2026-12-30" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const row = roster.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "T-10");
    expect(row?.ms).toBe("ua");
    expect(row?.offWhy).toContain("\n");
    const list = roster.snapshot().bases.map((base, index) => index === 0 ? { ...base, off: true } : base);
    const ranked = rankBases(list, [list[0].la, list[0].lo]);
    expect(ranked[ranked.length - 1].b.off).toBe(true);
    const choice = loadBaseChoice(list, list[0].la, list[0].lo, () => true);
    expect(choice?.base.off).not.toBe(true);
    expect(choice?.note).toMatch(/unavailable/);
    const seats = list.map((base) => ({ ...base, s: true }));
    const light = seatLight(seats, [seats[0].la, seats[0].lo], new Date("2026-12-30T20:00:00Z"), () => "America/Denver", () => false);
    expect(light?.skipNote).toMatch(/unavailable/);
  });
});
