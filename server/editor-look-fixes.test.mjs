import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };
import bases from "../src/data/bases.json" with { type: "json" };
import { createRosterStore } from "./roster-store.mjs";
import { startTestServer } from "./test-server.mjs";
import { automaticShown, countLead, openShownPick, shownCall } from "../src/lib/leadPage.mjs";
import { cleanTail } from "../src/lib/roster-rules.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

const APP = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

function fresh() {
  return mkdtempSync(join(tmpdir(), "atv-lookfix-"));
}

function open(dataDir) {
  return createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T20:00:00Z") });
}

function writeMainSave(dataDir, { withLeadPage, org }) {
  const dir = join(dataDir, "roster");
  mkdirSync(dir, { recursive: true });
  // Same shape main at c4a000d writes after a Contract ATP save.
  const overlay = {
    rev: 4,
    fleet: {},
    bases: {},
    ships: {},
    crews: {
      "L-12": {
        cs: "L-12",
        kind: "lead",
        q: { lead: true, maffs: false, asm: false, evaluator: false, finalEvaluator: false, training: false, recurrentDue: false, contractAtp: true, stateInstructorOnly: false },
      },
    },
    assigns: [],
    onboard: {},
    status: {},
    leads: withLeadPage ? {
      "L-12": {
        v: 2,
        record: { days: {}, dayRev: {}, first: "Z", last: "Y", org, company: "", flyingFor: "fs", aircraft: "auto", locMode: "auto", locText: "", locSeen: "", locHex: "", gaccMode: "auto", gacc: "" },
      },
    } : {},
    leadCrews: {},
    leadDaysMoved: true,
    crewSplit: true,
    log: [],
  };
  writeFileSync(join(dir, "current.json"), JSON.stringify(overlay));
}

async function openServer(dataDir) {
  const started = await startTestServer({
    cwd: ROOT,
    env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app-pass-do-not-use", EDITOR_PASS: "fake-editor-pass-do-not-use", ATV_SETTINGS_FILE: "/nonexistent", ATV_DATA_DIR: dataDir, ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12" },
  });
  const login = await fetch(`http://127.0.0.1:${started.port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
  const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  const auth = await fetch(`http://127.0.0.1:${started.port}/api/editor-auth`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ password: "fake-editor-pass-do-not-use" }) });
  const token = (await auth.json()).token;
  return { ...started, cookie, token };
}

describe("editor look fixes", () => {
  it("1: Contract ATP saved by main becomes Contract company, with or without a Lead page", async () => {
    for (const withLeadPage of [false, true]) {
      const dataDir = fresh();
      writeMainSave(dataDir, { withLeadPage, org: "fs" });
      const server = await openServer(dataDir);
      try {
        const page = await (await fetch(`http://127.0.0.1:${server.port}/api/lead?id=L-12&day=2026-12-30`, { headers: { Cookie: server.cookie, "X-Editor-Token": server.token } })).json();
        const snap = await (await fetch(`http://127.0.0.1:${server.port}/api/roster?day=2026-12-30`, { headers: { Cookie: server.cookie } })).json();
        const row = snap.fleet.find((item) => item.id === "L-12") || (snap.pilots || []).find((item) => item.id === "L-12");
        expect(page.profile.org, withLeadPage ? "saved default org" : "no lead page").toBe("contract");
        expect(page.profile.flyingFor).toBe("fs");
        expect(row.q.asm).toBe(true);
        expect(row.q.contractAtp).toBeFalsy();
      } finally {
        server.child.kill("SIGTERM");
      }
    }
    const kept = fresh();
    writeMainSave(kept, { withLeadPage: true, org: "blm" });
    const server = await openServer(kept);
    try {
      const page = await (await fetch(`http://127.0.0.1:${server.port}/api/lead?id=L-12&day=2026-12-30`, { headers: { Cookie: server.cookie, "X-Editor-Token": server.token } })).json();
      expect(page.profile.org).toBe("blm");
    } finally {
      server.child.kill("SIGTERM");
    }
  });

  it("2: box 11 opens on the saved number, and an unsaved ASM opens on Bravo", async () => {
    const roster = open(fresh());
    const saveQ = async (id, q) => {
      const live = roster.snapshot().fleet.find((row) => row.id === id);
      expect((await roster.save({ kind: "fleet", key: id, version: roster.snapshot().versions.fleet[id] || 0, name: "Z", record: live, q, day: "2026-12-30" })).status).toBe(200);
    };
    await saveQ("L-12", { lead: true, evaluator: true, asm: true });
    await saveQ("L-15", { leadT: true, training: true });
    for (const [setup, seats] of [
      [2, { left: { id: "L-12" }, right: { id: "L-15" } }],
      [3, { left: { id: "L-15" }, right: { id: "L-12" } }],
    ]) {
      const before = roster.leadPage("L-12", { day: "2026-12-30" });
      const saved = await roster.saveLead({
        key: "L-12", version: before.version, name: "Z", day: "2026-12-30", first: "Z", last: "Y", org: "fs",
        crew: { id: before.crew && before.crew.id, setup, seats, shown: "L-15:lead", confirmJoin: true },
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      const page = roster.leadPage("L-12", { day: "2026-12-30" });
      expect(page.crew.shown).toBe("L-15:lead");
      expect(openShownPick(page.crew.shown, page.crew, "leadplane")).toBe("L-15:lead");
      const trainer = roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12");
      expect(trainer.leadShow).toBe("Lead 1-5T");
    }
    await saveQ("L-15", { asmT: true, training: true });
    const before7 = roster.leadPage("L-12", { day: "2026-12-30" });
    const setup7 = await roster.saveLead({
      key: "L-12", version: before7.version, name: "Z", day: "2026-12-30", first: "Z", last: "Y", org: "fs",
      crew: { id: before7.crew && before7.crew.id, setup: 7, seats: { left: { id: "L-15" }, right: { initials: "A B" }, extra: { id: "L-12" } }, shown: "L-15:lead", confirmJoin: true },
    });
    expect(setup7.status, JSON.stringify(setup7.body)).toBe(200);
    const page7 = roster.leadPage("L-12", { day: "2026-12-30" });
    expect(openShownPick(page7.crew.shown, page7.crew, roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").leadRole)).toBe("L-15:lead");

    const imported = open(fresh());
    await imported.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: imported.snapshot().fleet.find((row) => row.id === "L-12"), q: { lead: true, asm: true }, day: "2026-12-30" });
    await imported.save({ kind: "fleet", key: "L-12", version: imported.snapshot().versions.fleet["L-12"] || 0, name: "Z", record: imported.snapshot().fleet.find((row) => row.id === "L-12"), day: "2026-12-30", crew: { positions: { pic: "Z Y", aits: "A B" }, starts: "2026-12-30" } });
    const row = imported.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-12");
    const lead = imported.leadPage("L-12", { day: "2026-12-30" });
    const crew = lead.crew || lead.suggested;
    expect(row.leadShow).toBe("Bravo 1-2");
    expect(openShownPick(crew.shown, crew, row.leadRole)).toMatch(/:asm$/);
    expect(APP).toContain("openShownPick(");
    expect(APP).not.toContain("pick === row.id");
  });

  it("3: the trainer page shows the trainee number on top and keeps the trainer number in box 1", () => {
    expect(APP).toContain("Flying today as");
    expect(APP).toMatch(/shownIdNow !== edKey/);
    const start = APP.indexOf("function leadEditorHTML");
    const html = APP.slice(start, start + 9000);
    expect(html).toContain("Flying today as");
    expect(html).toContain("boxOneOwn(t.id");
  });

  it("4: setup 6 shows the ASM call sign before and after Save, and still counts as a Leadplane", async () => {
    const crew = { setup: 6, seats: { left: { id: "L-12" }, right: { initials: "C D", kind: "aits" } }, shown: "" };
    const rosterMap = { "L-12": { q: { lead: true, asm: true } } };
    expect(countLead(crew, rosterMap).role).toBe("leadplane");
    expect(shownCall(crew, "L-12", { "L-12": { org: "fs" } }, "leadplane")).toBe("Bravo 1-2");
    expect(automaticShown(crew, "leadplane")).toBe("L-12:asm");
    const store = open(fresh());
    await store.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: store.snapshot().fleet.find((row) => row.id === "L-12"), q: { lead: true, asm: true }, day: "2026-12-30" });
    const saved = await store.saveLead({ key: "L-12", version: 0, name: "Z", day: "2026-12-30", first: "Z", last: "Y", org: "fs", crew: { setup: 6, seats: crew.seats } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const row = store.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-12");
    expect(row.leadRole).toBe("leadplane");
    expect(row.leadShow).toBe("Bravo 1-2");
  });

  it("5: Recent changes uses plain Unavailable and move words", async () => {
    const roster = open(fresh());
    const ship = roster.snapshot().fleet.find((row) => row.id === "T-104") || roster.snapshot().fleet.find((row) => row.k === "lat");
    const on = await roster.save({ kind: "fleet", key: ship.id, version: 0, name: "Z", record: { ...ship, off: true, offWhy: "Hydraulic leak" }, day: "2026-12-30" });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(roster.logPage(0, 5).rows[0].summary).toBe(`${ship.id} · Unavailable: Hydraulic leak`);
    const live = roster.snapshot().fleet.find((row) => row.id === ship.id);
    const off = await roster.save({ kind: "fleet", key: ship.id, version: roster.snapshot().versions.fleet[ship.id], name: "Z", record: { ...live, off: false }, day: "2026-12-30" });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(roster.logPage(0, 5).rows[0].summary).toBe(`${ship.id} · Unavailable removed`);

    const base = roster.snapshot().bases.find((row) => row.c === "COS");
    const moved = await roster.save({
      kind: "base", key: "COS", version: 0, name: "Z", day: "2026-12-30", confirmMove: true,
      record: { ...base, la: base.la + 0.05, ja: [...(base.ja || []), { la: base.la + 0.01, lo: base.lo + 0.01 }] },
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const summary = roster.logPage(0, 3).rows[0].summary;
    expect(summary).toMatch(/^COS · moved \d+\.\d NM; jettison area 1 added$/);
    expect(summary).not.toMatch(/latitude|longitude|offWhy|offSince|Yes to|\d+\.\d+, -/);
    expect(summary.split("moved").length - 1).toBe(1);
  });

  it("6: an Unavailable message may contain < and >, and the card escapes it", async () => {
    const cleaned = cleanTail({ id: "T-104", r: "", h: "", t: "MD-87", o: "", g: 0, v: false, k: "lat", off: true, offWhy: "fuel < 500 gal" });
    expect(cleaned.error).toBeUndefined();
    expect(cleaned.tail.offWhy).toBe("fuel < 500 gal");
    const roster = open(fresh());
    const ship = roster.snapshot().fleet.find((row) => row.id === "T-104") || roster.snapshot().fleet.find((row) => row.k === "lat");
    const saved = await roster.save({ kind: "fleet", key: ship.id, version: 0, name: "Z", record: { ...ship, off: true, offWhy: "fuel < 500 gal" }, day: "2026-12-30" });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(APP).toContain("esc(why)");
    expect(APP).toContain("esc(row.offWhy");
  });

  it("7: the Fleet Board card shows Unavailable only in the red box", () => {
    const start = APP.indexOf("function renderFleet");
    const end = APP.indexOf("function renderTac");
    const fleet = APP.slice(start, end);
    expect(fleet).toContain("offCardHTML(s.fl)");
    expect(fleet).not.toContain("offTagHTML(s.fl)");
    expect(fleet).toContain("fleetStatusText(s.fl");
  });

  it("8: stacked checks, box 11 choices, Clear all, cruise note, and Source help have gaps", () => {
    expect(CSS).toMatch(/#leadWho[^{]*\{[^}]*gap:/);
    expect(CSS).toMatch(/#edCrewClear[^{]*\{[^}]*margin-top:/);
    expect(CSS).toMatch(/#edSpdNote[^{]*\{[^}]*margin-bottom:/);
    expect(CSS).toMatch(/\.edchecks[^{]*\{[^}]*gap:\s*8px/);
    expect(APP).toMatch(/Source<input data-f="src"[\s\S]{0,180}Where the data came from/);
  });
});
