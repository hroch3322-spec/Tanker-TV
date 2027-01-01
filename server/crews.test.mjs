import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };
import bases from "../src/data/bases.json" with { type: "json" };
import { createRosterStore } from "./roster-store.mjs";
import { startTestServer } from "./test-server.mjs";
import { appLogin, withCookie } from "./test-login.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

function leadRecord(store, id) {
  const snap = store.snapshot();
  const row = snap.fleet.find((item) => item.id === id);
  if (row) return row;
  const pilot = (snap.pilots || []).find((item) => item.id === id);
  return pilot ? { id, k: "lead", r: pilot.r || "", h: pilot.h || "", t: "", o: "", g: 0, v: false, q: pilot.q } : null;
}

describe("crew store", () => {
  it("moves leads over and still has the same tails, MAP dates, and speeds after a restart", () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const first = createRosterStore({ dataDir: dir, fleet, bases });
    const snap = first.snapshot();
    const lead = snap.fleet.find((row) => row.id === "L-12");
    const bundled = fleet.find((row) => row.id === "L-12");
    expect(lead.r).toBe(bundled.r);
    expect(lead.h).toBe(bundled.h);
    expect(lead.mp).toEqual(bundled.mp);
    expect(lead.spd).toBe(bundled.spd);
    const second = createRosterStore({ dataDir: dir, fleet, bases });
    const again = second.snapshot().fleet.find((row) => row.id === "L-12");
    expect(again.r).toBe(bundled.r);
    expect(again.h).toBe(bundled.h);
    expect(again.mp).toEqual(bundled.mp);
  });

  it("trades tails and remembers the call sign for each day", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases, nowMs: () => Date.parse("2026-09-20T18:00:00Z") });
    const a = store.snapshot().fleet.find((row) => row.id === "L-12");
    const b = leadRecord(store, "L-79");
    const moved = await store.save({ kind: "fleet", key: "L-79", version: 0, name: "Z", moveTail: true, record: { ...b, r: a.r, h: a.h } });
    expect(moved.status).toBe(200);
    const back = await store.save({ kind: "fleet", key: "L-12", version: store.snapshot().versions.fleet["L-12"] || 0, name: "Z", record: { ...a, r: b.r, h: b.h } });
    expect(back.status).toBe(200);
    expect(store.callSignOn(a.h, "2026-09-19", "")).toBe("L-12");
    expect(store.callSignOn(a.h, "2026-09-20", "")).toBe("L-79");
  });

  it("starts when saved data still has old morning records", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const first = createRosterStore({ dataDir: dir, fleet, bases });
    const live = first.snapshot().fleet.find((row) => row.id === "L-12");
    expect(live.r).toBeTruthy();
    const file = join(dir, "roster", "current.json");
    mkdirSync(join(dir, "roster"), { recursive: true });
    writeFileSync(file, JSON.stringify({ rev: 1, fleet: {}, bases: {}, morning: { "L-12": { v: 1, record: { status: "mech" } } }, log: [] }));
    const again = createRosterStore({ dataDir: dir, fleet, bases });
    expect(again.snapshot().fleet.find((row) => row.id === "L-12").ms).toBeUndefined();
  });

  it("shows the first save before the second person replaces the same aircraft", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases });
    const live = store.snapshot().fleet.find((row) => row.id === "L-12");
    expect((await store.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: live, q: live.q, day: "2026-12-29", status: { status: "do", until: "" } })).status).toBe(200);
    const second = await store.save({ kind: "fleet", key: "L-12", version: 0, name: "Y", record: live, q: live.q, day: "2026-12-29", status: { status: "av", until: "" } });
    expect(second.status).toBe(409);
  });

  it("moves tails named in a crew import and undoes the whole import", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases });
    const a = store.snapshot().fleet.find((row) => row.id === "L-12");
    const b = store.snapshot().fleet.find((row) => row.id === "L-15");
    const c = store.snapshot().fleet.find((row) => row.id === "L-16");
    const file = JSON.stringify({
      src: "made up",
      asOf: "2026-09-23",
      crews: [
        { cs: "L-12", kind: "lead", tail: b.r },
        { cs: "L-15", kind: "lead", tail: c.r },
        { cs: "L-16", kind: "lead", tail: a.r },
      ],
    });
    const plan = store.previewCrews({ file }).body.plan;
    expect(plan.moves.map((row) => row.tail).sort()).toEqual([a.r, b.r, c.r].sort());
    const imported = await store.importCrews({ file, name: "Z" });
    expect(imported.status).toBe(200);
    const after = store.snapshot().fleet;
    expect(after.find((row) => row.id === "L-12").r).toBe(b.r);
    expect(after.find((row) => row.id === "L-15").r).toBe(c.r);
    expect(after.find((row) => row.id === "L-16").r).toBe(a.r);
    const undone = await store.undo({ id: String(imported.body.rev), name: "Z" });
    expect(undone.status).toBe(200);
    const back = store.snapshot().fleet;
    expect(back.find((row) => row.id === "L-12").r).toBe(a.r);
    expect(back.find((row) => row.id === "L-15").r).toBe(b.r);
    expect(back.find((row) => row.id === "L-16").r).toBe(c.r);
  });

  it("leaves the other lead with no aircraft when a tail moves", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases });
    const a = store.snapshot().fleet.find((row) => row.id === "L-12");
    const b = store.snapshot().fleet.find((row) => row.id === "L-15");
    const moved = await store.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", moveTail: true, q: a.q, record: { ...a, r: b.r, h: b.h } });
    expect(moved.status).toBe(200);
    const after = store.snapshot();
    expect(after.fleet.find((row) => row.id === "L-12").r).toBe(b.r);
    expect(after.pilots.find((row) => row.id === "L-15").r).toBe("");
    expect(after.fleet.some((row) => row.loose && row.r === a.r)).toBe(true);
  });

  it("keeps the moved tail's own make and model", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases });
    const from = store.snapshot().fleet.find((row) => row.id === "L-33");
    const to = store.snapshot().fleet.find((row) => row.id === "L-16");
    const moved = await store.save({ kind: "fleet", key: "L-16", version: 0, name: "Z", moveTail: true, q: to.q, record: { ...to, r: from.r, h: from.h } });
    expect(moved.status).toBe(200);
    const after = store.snapshot();
    expect(after.fleet.find((row) => row.id === "L-16").r).toBe(from.r);
    expect(after.fleet.find((row) => row.id === "L-16").t).toBe(from.t);
    expect(after.pilots.find((row) => row.id === "L-33").r).toBe("");
    const back = leadRecord(store, "L-33");
    const restored = await store.save({ kind: "fleet", key: "L-33", version: store.snapshot().versions.fleet["L-33"] || 0, name: "Z", moveTail: true, q: back.q, record: { ...back, r: from.r, h: from.h, t: "", o: "" } });
    expect(restored.status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.id === "L-33").t).toBe(from.t);
  });

  it("keeps a crew saved for the phone day when Denver is still yesterday", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases, nowMs: () => Date.parse("2026-12-30T05:30:00Z") });
    const live = store.snapshot({ day: "2026-12-29" }).fleet.find((row) => row.id === "L-12");
    const saved = await store.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: live, q: live.q, day: "2026-12-29", crew: { starts: "2026-12-30", positions: { pic: "Z Z" } }, crewVersion: 0 });
    expect(saved.status).toBe(200);
    expect(store.snapshot({ day: "2026-12-29" }).fleet.find((row) => row.id === "L-12").nextCrew.starts).toBe("2026-12-30");
    const eastern = store.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12");
    expect(eastern.onboard.pic).toBe("Z Z");
    const denver = store.snapshot({ day: "2026-12-29" }).fleet.find((row) => row.id === "L-12");
    expect(denver.onboard && denver.onboard.pic).toBeFalsy();
  });

  it("saves status and crew together and undoes both", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    const store = createRosterStore({ dataDir: dir, fleet, bases, nowMs: () => Date.parse("2026-12-29T20:00:00Z") });
    const live = store.snapshot({ day: "2026-12-29" }).fleet.find((row) => row.id === "T-01");
    const saved = await store.save({
      kind: "fleet", key: "T-01", version: 0, name: "Z", record: live, day: "2026-12-29",
      status: { status: "mech", until: "2026-12-31" },
      crew: { starts: "2026-12-29", positions: { pic: "Z Z", mech: ["Y Y", "Z Y"] } },
      crewVersion: 0,
    });
    expect(saved.status).toBe(200);
    const now = store.snapshot({ day: "2026-12-29" }).fleet.find((row) => row.id === "T-01");
    expect(now.ms).toBe("mech");
    expect(now.onboard.mech).toEqual(["Y Y", "Z Y"]);
    const undone = await store.undo({ id: String(saved.body.rev), name: "Z" });
    expect(undone.status).toBe(200);
    const back = store.snapshot({ day: "2026-12-29" }).fleet.find((row) => row.id === "T-01");
    expect(back.ms).toBeUndefined();
    expect(back.onboard).toBeUndefined();
  });
});

describe("crew privacy", () => {
  let child = null;
  afterEach(async () => {
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    child = null;
  });

  it("gives an unsigned request no crew data", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atv-crew-"));
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app-pass-do-not-use", EDITOR_PASS: "fake-editor-pass-do-not-use", ATV_DATA_DIR: dir, ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12" },
    }));
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    for (const path of ["/api/roster", "/api/crews"]) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      expect(res.status).toBe(401);
      const text = await res.text();
      expect(text).not.toMatch(/"onboard"/);
      expect(text).not.toMatch(/"aits"/);
    }
    const login = await appLogin(port);
    const signed = await fetch(`http://127.0.0.1:${port}/api/crews`, { headers: withCookie(login.cookie) });
    expect(signed.status).toBe(200);
  });

  it("keeps crew initials out of the built files", () => {
    const dist = join(ROOT, "dist");
    let files = [];
    try {
      files = readdirSync(dist, { recursive: true }).map(String);
    } catch {
      return;
    }
    for (const name of files) {
      if (!/\.(js|css|html|map)$/.test(name)) continue;
      const text = readFileSync(join(dist, name), "utf8");
      expect(text.includes("tanker-tv-crew-import")).toBe(false);
    }
  });
});
