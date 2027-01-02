import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRosterStore } from "./roster-store.mjs";
import { hexForNNumber } from "../src/lib/roster-rules.mjs";
import { hexesForPilotDay, noteForLeg, pilotsAt, whoOnLeg, whoWords } from "../src/lib/pilotLegs.mjs";
import { startTestServer } from "./test-server.mjs";

const bases = [{ n: "Made Field", c: "ZZZ", g: "RMCC", la: 39.1, lo: -105.2, el: 6000, v: false, l: true, m: false }];
const n = (reg) => ({ r: reg, h: hexForNNumber(reg) });
const fleet = [
  { id: "Z-15", k: "lead", ...n("N115ZZ"), t: "King Air 200", o: "Owner A", g: 0, v: false, q: { lead: true } },
  { id: "Z-12", k: "lead", ...n("N333ZZ"), t: "King Air 200", o: "Owner C", g: 0, v: false, q: { lead: true, leadT: true } },
  { id: "Z-18", k: "lead", r: "", h: "", t: "", o: "", g: 0, v: false, q: { lead: true } },
  { id: "T-90", k: "lat", ...n("N900ZZ"), t: "BAe 146", o: "Tanker Co", g: 3000, v: false },
];

function open(now = "2026-12-30T18:00:00Z") {
  let ms = Date.parse(now);
  const dataDir = mkdtempSync(join(tmpdir(), "atv-pilot-legs-"));
  const store = createRosterStore({ dataDir, fleet, bases, nowMs: () => ms });
  return { dataDir, store, setNow(next) { ms = Date.parse(next); } };
}

async function save(store, key, extra, day = "2026-12-30") {
  const page = store.leadPage(key);
  const crew = extra.crew ? { ...extra.crew, confirmJoin: true } : undefined;
  const result = await store.saveLead({ key, version: page ? page.version : 0, name: "Q", day, first: "Q", last: "Z", org: "fs", ...extra, crew });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
}

describe("pilot legs", () => {
  it("gives a mid-day swap to whoever was attached when the leg started", async () => {
    const { store, setNow } = open("2026-12-30T16:00:00Z");
    await save(store, "Z-15", { aircraft: "N115ZZ" });
    setNow("2026-12-30T20:00:00Z");
    await save(store, "Z-18", { aircraft: "N115ZZ", moveTail: true });
    const ctx = store.legContext();
    const hex = hexForNNumber("N115ZZ");
    const morning = Date.parse("2026-12-30T17:00:00Z");
    const evening = Date.parse("2026-12-30T21:00:00Z");
    expect(pilotsAt({ hex, startMs: morning, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans }).ids).toEqual(["Z-15"]);
    expect(pilotsAt({ hex, startMs: evening, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans }).ids).toEqual(["Z-18"]);
  });

  it("gives a shared training leg to both pilots and keeps the trainee T", async () => {
    const { store } = open();
    await save(store, "Z-15", { aircraft: "N115ZZ" });
    await save(store, "Z-15", { aircraft: "N115ZZ", crew: { setup: 3, seats: { left: { id: "Z-12" }, right: { id: "Z-15" } }, shown: "Z-12:lead" } });
    const ctx = store.legContext();
    const hex = hexForNNumber("N115ZZ");
    const start = Date.parse("2026-12-30T19:00:00Z");
    const who = whoOnLeg({ hex, startMs: start, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans, notes: [], legStarts: [start], pilots: ctx.pilots });
    expect(who.ids.sort()).toEqual(["Z-12", "Z-15"]);
    expect(who.words).toBe("Lead 1-2T with Lead 1-5");
    expect(who.training).toBe(true);
    expect(store.planePage("N115ZZ").history.map((row) => row.leadShow)).toContain("Lead 1-2T with Lead 1-5");
  });

  it("keeps a midnight leg on the day it started and reads only the aircraft that pilot had", async () => {
    const { store, setNow } = open("2026-12-30T16:00:00Z");
    await save(store, "Z-15", { aircraft: "N115ZZ" });
    setNow("2026-12-30T22:00:00Z");
    await save(store, "Z-15", { aircraft: "N333ZZ", moveTail: true });
    const ctx = store.legContext();
    expect(hexesForPilotDay("Z-15", "2026-12-30", ctx.assigns, ctx.crewSpans).map((row) => row.r).sort()).toEqual(["N115ZZ", "N333ZZ"]);
    expect(hexesForPilotDay("Z-18", "2026-12-30", ctx.assigns, ctx.crewSpans)).toEqual([]);
    const start = Date.parse("2026-12-31T06:40:00Z");
    const who = pilotsAt({ hex: hexForNNumber("N333ZZ"), startMs: start, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans });
    expect(who.ids).toEqual(["Z-15"]);
  });

  it("says no pilot when nobody was attached, and a note stays on its own leg", async () => {
    const { store } = open();
    await save(store, "Z-15", { aircraft: "none" });
    const hex = hexForNNumber("N115ZZ");
    const ctx = store.legContext();
    const start = Date.parse("2026-12-30T19:00:00Z");
    expect(whoWords([])).toBe("No pilot entered");
    expect(whoOnLeg({ hex, startMs: start, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans, notes: [], legStarts: [start], pilots: ctx.pilots }).words).toBe("No pilot entered");
    const saved = await store.setLegPilot({ hex, start, pilots: ["Z-18"], name: "Q", r: "N115ZZ" });
    expect(saved.status).toBe(200);
    const after = store.legContext();
    const shifted = start + 4 * 60000;
    const other = start + 3 * 3600000;
    expect(noteForLeg(after.legNotes, hex, shifted, [shifted, other])).toBeTruthy();
    expect(noteForLeg(after.legNotes, hex, other, [shifted, other])).toBeNull();
    expect(whoOnLeg({ hex, startMs: shifted, day: "2026-12-30", assigns: after.assigns, spans: after.crewSpans, notes: after.legNotes, legStarts: [shifted, other], pilots: after.pilots }).ids).toEqual(["Z-18"]);
    expect(store.snapshot().fleet.find((row) => row.r === "N115ZZ").pilotId || "").toBe("");
    const log = store.logPage(0, 5).rows[0];
    expect(log.summary).toMatch(/who was flying/);
    expect((await store.undo({ id: log.id, name: "Q" })).status).toBe(200);
    expect(store.legContext().legNotes).toEqual([]);
  });

  it("keeps legs after a pilot is removed and after a restart", async () => {
    const { dataDir, store } = open();
    await save(store, "Z-15", { aircraft: "N115ZZ" });
    const hex = hexForNNumber("N115ZZ");
    const start = Date.parse("2026-12-30T18:30:00Z");
    expect((await store.setLegPilot({ hex, start, pilots: ["Z-15"], name: "Q", r: "N115ZZ" })).status).toBe(200);
    const page = store.leadPage("Z-15");
    expect((await store.remove({ kind: "fleet", key: "Z-15", version: page.fleetVersion, name: "Q" })).status).toBe(200);
    const again = createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T19:00:00Z") });
    const ctx = again.legContext();
    expect(ctx.legNotes.some((row) => row.hex === hex && row.pilots.includes("Z-15"))).toBe(true);
    expect(hexesForPilotDay("Z-15", "2026-12-30", ctx.assigns, ctx.crewSpans).some((row) => row.hex === hex)).toBe(true);
  });

  it("serves one pilot's legs without reading another aircraft", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-pilot-api-"));
    const store = createRosterStore({ dataDir, fleet, bases, nowMs: () => Date.parse("2026-12-30T18:00:00Z") });
    await save(store, "Z-15", { aircraft: "N115ZZ" });
    const hex = hexForNNumber("N115ZZ");
    const other = hexForNNumber("N900ZZ");
    const day = "2026-12-30";
    const t = Date.parse("2026-12-30T20:00:00Z");
    const line = (at, lat, lon, alt) => `${at},${lat},${lon},${alt},,,,,,,,`;
    mkdirSync(join(dataDir, "points", hex), { recursive: true });
    mkdirSync(join(dataDir, "points", other), { recursive: true });
    writeFileSync(join(dataDir, "points", hex, day + ".pts"), [line(t, 39.1, -105.2, "ground"), line(t + 60000, 39.1, -105.2, 4000), line(t + 20 * 60000, 39.4, -105.5, 4000), line(t + 30 * 60000, 39.4, -105.5, "ground")].join("\n") + "\n");
    writeFileSync(join(dataDir, "points", other, day + ".pts"), [line(t, 39.1, -105.2, "ground"), line(t + 60000, 39.1, -105.2, 4000), line(t + 20 * 60000, 39.4, -105.5, "ground")].join("\n") + "\n");
    let child;
    let port;
    ({ child, port } = await startTestServer({
      cwd: new URL("..", import.meta.url).pathname,
      env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app-pass-do-not-use", EDITOR_PASS: "fake-editor-pass-do-not-use", ATV_DATA_DIR: dataDir },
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
      const body = await fetch(`http://127.0.0.1:${port}/api/pilot-legs?id=Z-15&days=3&start=2026-12-30`, { headers: { Cookie: cookie } }).then((r) => r.json());
      expect(body.ok).toBe(true);
      const legs = body.days.flatMap((row) => row.legs);
      expect(legs.length).toBeGreaterThan(0);
      expect(legs.every((row) => row.hex === hex)).toBe(true);
      expect(legs.some((row) => row.r === "N115ZZ")).toBe(true);
      const tanker = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${other}&days=2&start=2026-12-30`, { headers: { Cookie: cookie } }).then((r) => r.json());
      const tankerLegs = tanker.days.flatMap((row) => row.items).filter((item) => item.kind === "leg");
      expect(tankerLegs.length).toBeGreaterThan(0);
      expect(tankerLegs.every((item) => item.who == null)).toBe(true);
    } finally {
      child.kill("SIGTERM");
    }
  }, 20000);

  it("credits a Change pilot note to a pilot who never had the aircraft, and to both training pilots", async () => {
    const { store } = open();
    await save(store, "Z-15", { aircraft: "N115ZZ" });
    await save(store, "Z-15", { aircraft: "N115ZZ", crew: { setup: 3, seats: { left: { id: "Z-12" }, right: { id: "Z-15" } }, shown: "Z-12:lead" } });
    const hex = hexForNNumber("N115ZZ");
    const start = Date.parse("2026-12-30T19:00:00Z");
    expect((await store.setLegPilot({ hex, start, pilots: ["Z-18"], name: "Q", r: "N115ZZ" })).status).toBe(200);
    let ctx = store.legContext();
    expect(hexesForPilotDay("Z-18", "2026-12-30", ctx.assigns, ctx.crewSpans, ctx.legNotes).some((row) => row.hex === hex)).toBe(true);
    expect(whoOnLeg({ hex, startMs: start, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans, notes: ctx.legNotes, legStarts: [start], pilots: ctx.pilots }).ids).toEqual(["Z-18"]);
    expect((await store.setLegPilot({ hex, start, pilots: ["Z-12", "Z-15"], name: "Q", r: "N115ZZ" })).status).toBe(200);
    ctx = store.legContext();
    const who = whoOnLeg({ hex, startMs: start, day: "2026-12-30", assigns: ctx.assigns, spans: ctx.crewSpans, notes: ctx.legNotes, legStarts: [start], pilots: ctx.pilots });
    expect(who.words).toBe("Lead 1-2T with Lead 1-5");
    expect(who.training).toBe(true);
    expect(ctx.legNotes[0].trainees).toContain("Z-12");
    expect(hexesForPilotDay("Z-12", "2026-12-30", ctx.assigns, ctx.crewSpans, ctx.legNotes).some((row) => row.hex === hex)).toBe(true);
    expect(hexesForPilotDay("Z-18", "2026-12-30", ctx.assigns, ctx.crewSpans, ctx.legNotes).some((row) => row.hex === hex)).toBe(false);
  });

  it("undoes one leg without touching a later change on another leg", async () => {
    const { store } = open();
    const hex = hexForNNumber("N115ZZ");
    const first = Date.parse("2026-12-30T18:00:00Z");
    const second = Date.parse("2026-12-30T21:00:00Z");
    expect((await store.setLegPilot({ hex, start: first, pilots: ["Z-18"], name: "Q", r: "N115ZZ" })).status).toBe(200);
    const older = store.logPage(0, 5).rows[0];
    expect((await store.setLegPilot({ hex, start: second, pilots: ["none"], name: "Q", r: "N115ZZ" })).status).toBe(200);
    expect((await store.undo({ id: older.id, name: "Q" })).status).toBe(200);
    const notes = store.legContext().legNotes;
    expect(notes.some((row) => row.start === first)).toBe(false);
    expect(notes.some((row) => row.start === second && row.pilots.includes("none"))).toBe(true);
  });

  it("does not put a T on an older solo leg just because the pilot is a trainee today", async () => {
    const { store } = open();
    const hex = hexForNNumber("N333ZZ");
    const start = Date.parse("2026-12-30T18:00:00Z");
    const who = whoOnLeg({
      hex,
      startMs: start,
      day: "2026-12-30",
      assigns: [{ cs: "Z-22", h: hex, r: "N333ZZ", from: "2026-12-30", at: start - 3600000 }],
      spans: [],
      notes: [],
      legStarts: [start],
      pilots: [{ id: "Z-22", q: { leadT: true }, leadTrainee: true, org: "fs" }],
    });
    expect(who.words).toBe("Lead 2-2");
    expect(who.training).toBe(false);
    expect((await store.setLegPilot({ hex, start, pilots: ["Z-15", "Z-15"], name: "Q" })).status).toBe(400);
    expect((await store.setLegPilot({ hex, start, pilots: ["Z-15", "Z-15"], name: "Q" })).body.error).toBe("Pick two different pilots.");
  });
});
