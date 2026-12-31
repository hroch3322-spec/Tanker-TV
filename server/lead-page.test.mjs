import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };
import bases from "../src/data/bases.json" with { type: "json" };
import { createRosterStore } from "./roster-store.mjs";
import { aloneRole, countLead, defaultOrg, eachDay, leadShown, shownCall } from "../src/lib/leadPage.mjs";
import { startTestServer } from "./test-server.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

function store(now = "2026-12-30T20:00:00Z", dataDir = mkdtempSync(join(tmpdir(), "atv-lead-"))) {
  return { dataDir, roster: createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse(now) }) };
}

async function qual(roster, id, q, trainFor = "") {
  const live = roster.snapshot().fleet.find((row) => row.id === id);
  const version = roster.snapshot().versions.fleet[id] || 0;
  const saved = await roster.save({ kind: "fleet", key: id, version, name: "Z", record: live, q: { ...q }, trainFor, day: "2026-12-30" });
  expect(saved.status).toBe(200);
}

function crewBody(id, setup, seats, extra = {}) {
  return { key: id, version: 0, name: "Z", day: "2026-12-30", first: "Z", last: "Y", org: defaultOrg(id), crew: { setup, seats, ...extra } };
}

describe("lead page", () => {
  it("defaults the organization from the number letter", () => {
    expect(defaultOrg("L-12")).toBe("fs");
    expect(defaultOrg("K-3")).toBe("blm");
    expect(defaultOrg("C-7")).toBe("cal");
    expect(defaultOrg("A-4")).toBe("ak");
  });

  it("counts a qualified pilot alone as a Leadplane", async () => {
    const { roster } = store();
    await qual(roster, "L-12", { lead: true });
    const saved = await roster.saveLead(crewBody("L-12", 1, { left: { id: "L-12" } }));
    expect(saved.status).toBe(200);
    const row = roster.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-12");
    expect(row.leadRole).toBe("leadplane");
    expect(row.leadShow).toBe("Lead 1-2");
  });

  it("does not count a trainee alone or in training with Training for not set", () => {
    expect(countLead({ setup: 1, seats: { left: { id: "L-12" } } }, { "L-12": { q: { training: true } } }).role).toBe("");
    expect(aloneRole({ q: { lead: true, training: true }, trainFor: "" }).role).toBe("");
  });

  it("counts a qualified Lead learning ASM when alone", async () => {
    const { roster } = store();
    await qual(roster, "L-12", { lead: true, training: true }, "asm");
    const row = roster.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-12");
    expect(row.leadRole).toBe("leadplane");
    expect(row.leadShow).toBe("Lead 1-2");
  });

  it("covers the seven setups, the T, and both box 10 choices", async () => {
    const { roster } = store();
    await qual(roster, "L-12", { lead: true, evaluator: true, asm: true });
    await qual(roster, "L-15", { training: true });
    const cases = [
      [1, { left: { id: "L-12" } }, "leadplane", "Lead 1-2"],
      [2, { left: { id: "L-12" }, right: { id: "L-15" } }, "leadplane", "Lead 1-2"],
      [3, { left: { id: "L-15" }, right: { id: "L-12" } }, "leadplane", "Lead 1-2"],
      [4, { left: { id: "L-12" }, right: { initials: "A B", known: true } }, "asm", "Bravo 1-2"],
      [5, { left: { id: "L-12" }, right: { initials: "C D", other: true }, extra: { initials: "A B", known: true } }, "asm", "Bravo 1-2"],
      [6, { left: { id: "L-12" }, right: { initials: "C D", other: true } }, "leadplane", "Bravo 1-2"],
      [7, { left: { id: "L-15" }, right: { initials: "A B", known: true }, extra: { id: "L-12" } }, "asm", "Bravo 1-2"],
    ];
    for (const [setup, seats, role, show] of cases) {
      const { roster: one } = store();
      await qual(one, "L-12", { lead: true, evaluator: true, asm: true });
      await qual(one, "L-15", { training: true });
      if (setup === 4 || setup === 5 || setup === 7) {
        await one.save({ kind: "fleet", key: "L-16", version: 0, name: "Z", record: one.snapshot().fleet.find((row) => row.id === "L-16"), day: "2026-12-30", crew: { positions: { pic: "Z Y", aits: "A B" }, starts: "2026-12-30" } });
      }
      const extra = setup === 3 || setup === 7 ? { shown: "L-12" } : {};
      const saved = await one.saveLead(crewBody("L-12", setup, seats, extra));
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      const row = one.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-12");
      expect(row.leadRole, setup + " " + row.leadWhy).toBe(role);
      expect(row.leadShow).toBe(show);
      if (setup === 2 || setup === 3) {
        const trainee = one.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-15");
        expect(trainee.role).not.toBe("leadplane");
        expect(trainee.withPilot).toBe(setup === 3 ? "L-12" : "L-12");
        expect(trainee.h || "").toBe("");
      }
    }
    const { roster: pick } = store();
    await qual(pick, "L-12", { lead: true, evaluator: true });
    await qual(pick, "L-15", { training: true });
    const shownTrainee = await pick.saveLead(crewBody("L-12", 3, { left: { id: "L-15" }, right: { id: "L-12" } }, { shown: "L-15" }));
    expect(shownTrainee.status).toBe(200);
    const snap = pick.snapshot({ day: "2026-12-30" }).fleet;
    const qualified = snap.find((item) => item.id === "L-12");
    const trainee = snap.find((item) => item.id === "L-15");
    expect(trainee.leadShow).toBe("Lead 1-5T");
    expect(qualified.withPilot).toBe("L-15");
    expect(qualified.role).not.toBe("leadplane");
    expect(trainee.leadRole).toBe("leadplane");
    expect(snap.filter((item) => item.h && item.h === trainee.h && item.k === "lead").length).toBeLessThanOrEqual(1);
  });

  it("uses the shown pilot organization for an ASM call sign", () => {
    const call = shownCall({ setup: 7, seats: { left: { id: "K-3" }, extra: { id: "L-12" } }, shown: "K-3" }, "K-3", { "K-3": { org: "blm" }, "L-12": { org: "fs" } }, "asm");
    expect(call).toBe("Kilo 3T");
    expect(leadShown({ id: "C-7", k: "lead", leadRole: "asm", leadOrg: { org: "contract", flyingFor: "ak" } })).toBe("Alpha 7");
  });

  it("does not count a typed AITS or a typed pilot", () => {
    const roster = { "L-12": { q: { asm: true, lead: true } } };
    expect(countLead({ setup: 4, seats: { left: { id: "L-12" }, right: { initials: "Z Z", other: true, kind: "aits" } } }, roster).role).toBe("");
    expect(countLead({ setup: 1, seats: { left: { other: true, initials: "Q" } } }, roster).role).toBe("");
  });

  it("saves only changed days, keeps a failed save, and refuses bad days", async () => {
    const { roster } = store();
    const saved = await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2026-12-30", status: "do", version: 0 }, { day: "2026-12-31", status: "do", version: 0 }] });
    expect(saved.status).toBe(200);
    expect(roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").ms).toBe("do");
    const again = await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2026-12-30", status: "tvl", version: 0 }] });
    expect(again.status).toBe(409);
    expect(roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").ms).toBe("do");
    expect((await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2020-01-01", status: "do", version: 0 }] })).status).toBe(400);
    expect((await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2026-12-30", status: "nope", version: 1 }] })).status).toBe(400);
    expect((await roster.saveLeadDays({ key: "T-1", name: "Z", day: "2026-12-30", days: [{ day: "2026-12-30", status: "do", version: 0 }] })).status).toBe(400);
    const page = roster.leadPage("L-12", { day: "2026-12-30" });
    expect(page.profile.days["2026-12-31"]).toBe("do");
    expect(roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").leadDays).toBeUndefined();
  });

  it("refuses phone, email, full names, a made-up seat, and a bad box 10 choice", async () => {
    const { roster } = store();
    expect((await roster.saveLead({ key: "L-15", version: 0, name: "Z", phone: "555", first: "Z", last: "Z" })).status).toBe(400);
    expect((await roster.saveLead({ key: "L-15", version: 0, name: "Z", email: "a@b.c", first: "Z", last: "Z" })).status).toBe(400);
    expect((await roster.saveLead({ key: "L-15", version: 0, name: "Z", fullName: "Sample", first: "Z", last: "Z" })).status).toBe(400);
    expect((await roster.saveLead({ key: "L-15", version: 0, name: "Z", first: "Sam", last: "Z" })).status).toBe(400);
    expect((await roster.saveLead(crewBody("L-12", 1, { left: { id: "L-999" } }))).status).toBe(400);
    expect((await roster.saveLead(crewBody("L-12", 1, { left: { id: "L-12" }, right: { id: "L-15" } }))).status).toBe(400);
    await qual(roster, "L-12", { lead: true, evaluator: true });
    await qual(roster, "L-15", { training: true });
    expect((await roster.saveLead(crewBody("L-12", 3, { left: { id: "L-15" }, right: { id: "L-12" } }, { shown: "L-16" }))).status).toBe(400);
  });

  it("ends a shared crew with Not with them and undoes only that change", async () => {
    const { roster } = store();
    await qual(roster, "L-12", { lead: true, evaluator: true });
    await qual(roster, "L-15", { training: true });
    expect((await roster.saveLead(crewBody("L-12", 2, { left: { id: "L-12" }, right: { id: "L-15" } }))).status).toBe(200);
    const version = roster.leadPage("L-15", { day: "2026-12-30" }).version;
    const ended = await roster.saveLead({ key: "L-15", version, name: "Z", day: "2026-12-30", notWithThem: true, first: "Q", crew: { setup: 1, seats: { left: { id: "L-15" } } } });
    expect(ended.status).toBe(200);
    expect(roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-15").withPilot || "").toBe("");
    expect(roster.leadPage("L-15", { day: "2026-12-30" }).profile.first || "").not.toBe("Q");
    await roster.saveLead({ key: "L-15", version: roster.leadPage("L-15").version, name: "Z", day: "2026-12-30", first: "A", last: "B", org: "fs" });
    const log = roster.logPage(0, 20).rows;
    const crewSave = log.find((row) => row.kind === "lead" && /Lead page saved/.test(row.summary) && row.key === "L-12");
    const undone = await roster.undo({ id: crewSave.id, name: "Z" });
    expect(undone.status).toBe(409);
    expect(roster.leadPage("L-15", { day: "2026-12-30" }).profile.first).toBe("A");
  });

  it("undoes one Lead without wiping a later Lead save", async () => {
    const { roster } = store();
    expect((await roster.saveLead({ key: "L-12", version: 0, name: "Z", day: "2026-12-30", first: "A", last: "B", org: "fs" })).status).toBe(200);
    expect((await roster.saveLead({ key: "L-15", version: 0, name: "Z", day: "2026-12-30", first: "C", last: "D", org: "fs" })).status).toBe(200);
    const first = roster.logPage(0, 10).rows.find((row) => row.key === "L-12");
    expect((await roster.undo({ id: first.id, name: "Z" })).status).toBe(200);
    expect(roster.leadPage("L-12", { day: "2026-12-30" }).profile.first || "").toBe("");
    expect(roster.leadPage("L-15", { day: "2026-12-30" }).profile.first).toBe("C");
  });

  it("moves an old Lead status at startup and keeps a status with no Until", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-lead-"));
    mkdirSync(join(dataDir, "roster"), { recursive: true });
    writeFileSync(join(dataDir, "roster", "current.json"), JSON.stringify({
      rev: 1, fleet: {}, bases: {}, ships: {}, crews: {}, assigns: [], onboard: {},
      status: { "L-12": { v: 1, record: { status: "do", since: "2026-12-28" } }, "L-15": { v: 1, record: { status: "tvl", since: "2026-12-29", until: "2026-12-31" } } },
      log: [],
    }));
    const roster = createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T20:00:00Z") });
    expect(roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").ms).toBe("do");
    expect(roster.snapshot({ day: "2027-01-04" }).fleet.find((row) => row.id === "L-12").ms).toBe("do");
    expect(roster.leadPage("L-15", { day: "2026-12-30" }).profile.days["2026-12-31"]).toBe("tvl");
    const again = createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T20:00:00Z") });
    expect(again.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").ms).toBe("do");
    const saved = JSON.parse(readFileSync(join(dataDir, "roster", "current.json"), "utf8"));
    expect(saved.leadDaysMoved).toBe(true);
  });

  it("uses the aircraft day in the evening", async () => {
    const { roster } = store("2026-12-31T06:30:00Z");
    await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2026-12-30", status: "do", version: 0 }, { day: "2026-12-31", status: "av", version: 0 }] });
    const denver = roster.snapshot({ zones: { a0f262: "America/Denver" } }).fleet.find((row) => row.id === "L-12");
    const utc = roster.snapshot({ day: "2026-12-31" }).fleet.find((row) => row.id === "L-12");
    expect(denver.ms).toBe("do");
    expect(utc.ms).toBe("av");
  });

  it("keeps My days and a shared crew through Import crews", async () => {
    const { roster } = store();
    await qual(roster, "L-12", { lead: true, evaluator: true });
    await qual(roster, "L-15", { training: true });
    await roster.saveLead(crewBody("L-12", 2, { left: { id: "L-12" }, right: { id: "L-15" } }));
    await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2027-01-02", status: "do", version: 0 }] });
    const imported = await roster.importCrews({ name: "Z", file: { asOf: "2026-12-30", crews: [{ cs: "L-12", kind: "lead", names: { pilot: "Z Y" } }] } });
    expect(imported.status).toBe(200);
    expect(roster.leadPage("L-12", { day: "2026-12-30" }).crew.setup).toBe(2);
    expect(roster.leadPage("L-12", { day: "2026-12-30" }).profile.days["2027-01-02"]).toBe("do");
  });

  it("opens an old crew and keeps a tanker save unchanged", async () => {
    const { roster } = store();
    const lead = roster.snapshot().fleet.find((row) => row.id === "L-12");
    const wrote = await roster.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: lead, day: "2026-12-30", crew: { positions: { pic: "Z Y", aits: "A B" }, starts: "2026-12-30" } });
    expect(wrote.status, JSON.stringify(wrote.body)).toBe(200);
    const page = roster.leadPage("L-12", { day: "2026-12-30" });
    expect(page.suggested.setup).toBe(4);
    expect(page.suggested.seats.right.initials).toBe("A B");
    const tanker = roster.snapshot().fleet.find((row) => row.k === "lat");
    const before = { r: tanker.r, t: tanker.t };
    const saved = await roster.save({ kind: "fleet", key: tanker.id, version: 0, name: "Z", record: { ...tanker, o: "Test" }, day: "2026-12-30" });
    expect(saved.status).toBe(200);
    const after = roster.snapshot().fleet.find((row) => row.id === tanker.id);
    expect(after.r).toBe(before.r);
    expect(after.o).toBe("Test");
    const summary = roster.logPage(0, 5).rows.map((row) => row.summary).join(" ");
    expect(summary).not.toContain("[object Object]");
  });

  it("walks a range backward across New Year and February 29", () => {
    expect(eachDay("2027-01-02", "2026-12-31")).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(eachDay("2028-02-28", "2028-03-01")).toContain("2028-02-29");
  });

  it("requires the Editor password to open a Lead page", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-lead-http-"));
    let child;
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app-pass-do-not-use", EDITOR_PASS: "fake-editor-pass-do-not-use", ATV_DATA_DIR: dataDir, ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12" },
    }));
    try {
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break; } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
      const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
      const denied = await fetch(`http://127.0.0.1:${port}/api/lead?id=L-12`, { headers: { Cookie: cookie } });
      expect(denied.status).toBe(401);
      const auth = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ password: "fake-editor-pass-do-not-use" }) });
      const token = (await auth.json()).token;
      const ok = await fetch(`http://127.0.0.1:${port}/api/lead?id=L-12&day=2026-12-30`, { headers: { Cookie: cookie, "X-Editor-Token": token } });
      expect(ok.status).toBe(200);
    } finally {
      child.kill("SIGTERM");
    }
  });
});
