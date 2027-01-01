import { startTestServer } from "./test-server.mjs";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };
import bases from "../src/data/bases.json" with { type: "json" };
import { createRosterStore } from "./roster-store.mjs";
import { daysOffConflictText } from "../src/lib/roster-rules.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

describe("shared roster", () => {
  let child = null;
  afterEach(async () => {
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    child = null;
  });

  async function boot(dataDir) {
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        EDITOR_PASS: "fake-editor-pass-do-not-use",
        ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12",
        ATV_DATA_DIR: dataDir,
      },
    }));
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return port;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("no start");
  }

  async function signIn(port) {
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "fake-app-pass-do-not-use" }),
    });
    return (login.headers.get("set-cookie") || "").split(";")[0];
  }

  async function editorToken(port, cookie) {
    const res = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ password: "fake-editor-pass-do-not-use" }),
    });
    return (await res.json()).token;
  }

  function sampleTail() {
    return { id: "T-900", r: "N900TV", h: "abc123", t: "Test", o: "Test", g: 100, v: false, k: "lat" };
  }

  it("refuses writes when signed out, without a token, or with a bad token", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const port = await boot(dataDir);
    const body = JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 });
    const signedOut = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    expect(signedOut.status).toBe(401);
    const cookie = await signIn(port);
    const noToken = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body });
    expect(noToken.status).toBe(401);
    const bad = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": "nope" }, body });
    expect(bad.status).toBe(401);
    const log = await fetch(`http://127.0.0.1:${port}/api/roster/log`, { headers: { Cookie: cookie } });
    expect(log.status).toBe(401);
  }, 20000);

  it("saves for a second reader, catches a stale version, and survives a restart", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const port = await boot(dataDir);
    const cookie = await signIn(port);
    const token = await editorToken(port, cookie);
    const headers = { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": token };
    const saved = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 }) });
    expect(saved.status).toBe(200);
    const again = await fetch(`http://127.0.0.1:${port}/api/roster`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(again.fleet.some((row) => row.id === "T-900")).toBe(true);
    const stale = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), o: "Other" }, name: "Pat", pilotsPlanes: 1 }) });
    expect(stale.status).toBe(409);
    const [a, b] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "One" }, name: "Pat", pilotsPlanes: 1 }) }),
      fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "Two" }, name: "Sam", pilotsPlanes: 1 }) }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    child = null;
    const port2 = await boot(dataDir);
    const cookie2 = await signIn(port2);
    const after = await fetch(`http://127.0.0.1:${port2}/api/roster?day=2026-12-29`, { headers: { Cookie: cookie2 } }).then((r) => r.json());
    expect(after.fleet.some((row) => row.id === "T-900")).toBe(true);
    const unchangedRes = await fetch(`http://127.0.0.1:${port2}/api/roster?rev=${after.rev}&day=2026-12-29&seen=${encodeURIComponent(after.daySig)}`, { headers: { Cookie: cookie2 } });
    const unchangedText = await unchangedRes.text();
    const unchanged = JSON.parse(unchangedText);
    expect(unchanged.unchanged).toBe(true);
    expect(unchangedText.length).toBeLessThan(200);
    const full = await fetch(`http://127.0.0.1:${port2}/api/roster?day=2026-12-29`, { headers: { Cookie: cookie2 } }).then((r) => r.text());
    expect(full.length).toBeGreaterThan(unchangedText.length * 10);
  }, 25000);

  it("sets a damaged roster aside and turns saving off when no copy is good", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    mkdirSync(join(dataDir, "roster"), { recursive: true });
    writeFileSync(join(dataDir, "roster", "current.json"), "{bad");
    const port = await boot(dataDir);
    const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
    expect(health.rosterWarning).toMatch(/damaged/);
    expect(readdirSync(join(dataDir, "roster")).some((name) => name.startsWith("current.json.bad-"))).toBe(true);
    const cookie = await signIn(port);
    const token = await editorToken(port, cookie);
    const saved = await fetch(`http://127.0.0.1:${port}/api/roster/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": token },
      body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 }),
    });
    expect(saved.status).toBe(503);
  }, 20000);

  it("returns an error and keeps the old roster when the disk cannot save", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    writeFileSync(join(dataDir, "roster"), "not a folder");
    const port = await boot(dataDir);
    const cookie = await signIn(port);
    const token = await editorToken(port, cookie);
    const saved = await fetch(`http://127.0.0.1:${port}/api/roster/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": token },
      body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 }),
    });
    expect(saved.status).toBe(503);
    const roster = await fetch(`http://127.0.0.1:${port}/api/roster`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(roster.fleet.some((row) => row.id === "T-900")).toBe(false);
  }, 20000);

  it("renames, undoes the rename, and refuses an undo after a later change", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const port = await boot(dataDir);
    const cookie = await signIn(port);
    const token = await editorToken(port, cookie);
    const headers = { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": token };
    const ship = fleet.find((row) => row.id === "T-01");
    const renamed = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-01", version: 0, record: { ...ship, id: "T-01A" }, name: "Pat", pilotsPlanes: 1 }) }).then((r) => r.json());
    expect(renamed.fleet.some((row) => row.id === "T-01A")).toBe(true);
    expect(renamed.fleet.some((row) => row.id === "T-01")).toBe(false);
    const log = await fetch(`http://127.0.0.1:${port}/api/roster/log`, { headers: { Cookie: cookie, "X-Editor-Token": token } }).then((r) => r.json());
    const undo = await fetch(`http://127.0.0.1:${port}/api/roster/undo`, { method: "POST", headers, body: JSON.stringify({ id: log.rows[0].id, name: "Pat", pilotsPlanes: 1 }) }).then((r) => r.json());
    expect(undo.fleet.some((row) => row.id === "T-01")).toBe(true);
    const version = undo.versions.fleet["T-01"];
    await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-01", version, record: { ...ship, o: "Changed" }, name: "Pat", pilotsPlanes: 1 }) });
    const later = await fetch(`http://127.0.0.1:${port}/api/roster/log`, { headers: { Cookie: cookie, "X-Editor-Token": token } }).then((r) => r.json());
    const oldUndo = later.rows.find((row) => row.action !== "undo" && row.summary.includes("renamed"));
    const refused = await fetch(`http://127.0.0.1:${port}/api/roster/undo`, { method: "POST", headers, body: JSON.stringify({ id: oldUndo.id, name: "Pat", pilotsPlanes: 1 }) });
    expect(refused.status).toBe(409);
    const undoRow = later.rows.find((row) => row.action === "undo");
    const undoAgain = await fetch(`http://127.0.0.1:${port}/api/roster/undo`, { method: "POST", headers, body: JSON.stringify({ id: undoRow.id, name: "Pat", pilotsPlanes: 1 }) });
    expect(undoAgain.status).toBe(400);
    expect(await undoAgain.json()).toMatchObject({ error: "An undo can't be undone." });
  }, 20000);

  it("lets an untouched record follow a new bundled roster and keeps an edit", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    return store.save({ kind: "fleet", key: "T-01", version: 0, record: { ...fleet.find((row) => row.id === "T-01"), o: "Edited" }, name: "Pat", pilotsPlanes: 1 }).then(() => {
      const nextFleet = fleet.map((row) => (row.id === "T-02" ? { ...row, o: "New release" } : row.id === "T-01" ? { ...row, o: "New release" } : row));
      const again = createRosterStore({ dataDir, fleet: nextFleet, bases });
      const snap = again.snapshot();
      expect(snap.fleet.find((row) => row.id === "T-02").o).toBe("New release");
      expect(snap.fleet.find((row) => row.id === "T-01").o).toBe("Edited");
    });
  });

  it("refuses a repeated hex, a bad name, and a long text field", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const hex = fleet.find((row) => row.h).h;
    const dup = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), h: hex }, name: "Pat", pilotsPlanes: 1 });
    expect(dup.status).toBe(400);
    const proto = await store.save({ kind: "fleet", key: "__proto__", version: 0, record: { ...sampleTail(), id: "__proto__" }, name: "Pat", pilotsPlanes: 1 });
    expect(proto.status).toBe(400);
    const long = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), o: "x".repeat(501) }, name: "Pat", pilotsPlanes: 1 });
    expect(long.status).toBe(400);
    expect(existsSync(join(dataDir, "roster", "current.json"))).toBe(false);
  });

  it("ignores replace and still returns 409 for a stale version", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    await store.save({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 });
    await store.save({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "Bob" }, name: "Bob" });
    const stale = await store.save({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "Ann" }, name: "Ann", replace: true });
    expect(stale.status).toBe(409);
    expect(store.snapshot().fleet.find((row) => row.id === "T-900").o).toBe("Bob");
  });

  it("lets a removed aircraft be added back with the removal version", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    await store.remove({ kind: "fleet", key: "T-01", version: 0, name: "Pat", pilotsPlanes: 1 });
    const removedVersion = store.snapshot().versions.fleet["T-01"];
    const back = await store.save({ kind: "fleet", key: "T-01", version: removedVersion, record: fleet.find((row) => row.id === "T-01"), name: "Pat", pilotsPlanes: 1 });
    expect(back.status).toBe(200);
    expect(store.snapshot().fleet.some((row) => row.id === "T-01")).toBe(true);
  });

  it("writes the roster and log together and keeps saving if the daily copy fails", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    mkdirSync(join(dataDir, "roster"), { recursive: true });
    writeFileSync(join(dataDir, "roster", "daily"), "not a folder");
    const store = createRosterStore({ dataDir, fleet, bases });
    const saved = await store.save({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 });
    expect(saved.status).toBe(200);
    const disk = JSON.parse(readFileSync(join(dataDir, "roster", "current.json"), "utf8"));
    expect(disk.fleet["T-900"].record.o).toBe("Test");
    expect(disk.log.length).toBe(1);
  });

  it("keeps saving off after a restart when the roster is damaged and no copy is good", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    mkdirSync(join(dataDir, "roster"), { recursive: true });
    writeFileSync(join(dataDir, "roster", "current.json"), "{bad");
    const first = createRosterStore({ dataDir, fleet, bases });
    expect(first.saving()).toBe(false);
    const second = createRosterStore({ dataDir, fleet, bases });
    expect(second.saving()).toBe(false);
    expect(second.warning()).toMatch(/Saving is off/);
  });

  it("sets a damaged log aside instead of replacing it with an empty one", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    await store.save({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat", pilotsPlanes: 1 });
    writeFileSync(join(dataDir, "roster", "log.json"), "{bad");
    const again = createRosterStore({ dataDir, fleet, bases });
    expect(again.warning()).toMatch(/log/);
    expect(readdirSync(join(dataDir, "roster")).some((name) => name.startsWith("log.json.bad-"))).toBe(true);
  });

  it("removes the edit when the original record is used", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const ship = fleet.find((row) => row.id === "T-02");
    await store.save({ kind: "fleet", key: "T-02", version: 0, record: { ...ship, o: "Edited" }, name: "Pat", pilotsPlanes: 1 });
    const restored = await store.restore({ kind: "fleet", key: "T-02", version: 1, name: "Pat", pilotsPlanes: 1 });
    expect(restored.status).toBe(200);
    const nextFleet = fleet.map((row) => (row.id === "T-02" ? { ...row, o: "New release" } : row));
    const again = createRosterStore({ dataDir, fleet: nextFleet, bases });
    expect(again.snapshot().fleet.find((row) => row.id === "T-02").o).toBe("New release");
  });

  it("refuses unsafe tanker text and wrong field types", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const badId = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), id: "<img src=x onerror=alert(1)>" }, name: "Pat", pilotsPlanes: 1 });
    expect(badId.status).toBe(400);
    const badRole = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), role: "captain" }, name: "Pat", pilotsPlanes: 1 });
    expect(badRole.status).toBe(400);
    const badFlag = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), nia: "yes" }, name: "Pat", pilotsPlanes: 1 });
    expect(badFlag.status).toBe(400);
  });

  it("does not reuse a version after use original, and undo of that restore works", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const ship = fleet.find((row) => row.id === "T-101") || fleet.find((row) => row.id === "T-02");
    const key = ship.id;
    await store.save({ kind: "fleet", key, version: 0, record: { ...ship, o: "First" }, name: "Pat", pilotsPlanes: 1 });
    const opened = store.snapshot().versions.fleet[key];
    const restored = await store.restore({ kind: "fleet", key, version: opened, name: "Pat", pilotsPlanes: 1 });
    expect(restored.status).toBe(200);
    expect(store.snapshot().versions.fleet[key]).toBeGreaterThan(opened);
    const next = await store.save({ kind: "fleet", key, version: store.snapshot().versions.fleet[key], record: { ...ship, o: "Second" }, name: "Bob" });
    expect(next.status).toBe(200);
    const stale = await store.save({ kind: "fleet", key, version: opened, record: { ...ship, o: "Old form" }, name: "Ann" });
    expect(stale.status).toBe(409);
    expect(store.snapshot().fleet.find((row) => row.id === key).o).toBe("Second");
    const log = store.logPage(0, 50);
    const restoreRow = log.rows.find((row) => row.action === "restore");
    const undone = await store.undo({ id: restoreRow.id, name: "Pat", pilotsPlanes: 1 });
    expect(undone.status).toBe(409);
    const undoRestore = await store.undo({ id: restoreRow.id, name: "Pat", version: store.snapshot().versions.fleet[key] });
    expect(undoRestore.status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.id === key).o).toBe("First");

    const againDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const again = createRosterStore({ dataDir: againDir, fleet, bases });
    await again.save({ kind: "fleet", key, version: 0, record: { ...ship, o: "First" }, name: "Pat", pilotsPlanes: 1 });
    const restoredAgain = await again.restore({ kind: "fleet", key, version: again.snapshot().versions.fleet[key], name: "Pat", pilotsPlanes: 1 });
    expect(restoredAgain.status).toBe(200);
    const restoreAgain = again.logPage(0, 50).rows.find((row) => row.action === "restore");
    const undoNow = await again.undo({ id: restoreAgain.id, name: "Pat", pilotsPlanes: 1 });
    expect(undoNow.status).toBe(200);
    expect(again.snapshot().fleet.find((row) => row.id === key).o).toBe("First");
    expect(again.snapshot().versions.fleet[key]).toBeGreaterThan(restoreAgain.version);
  });

  it("does not store false yes-no flags and logs only added or removed days off", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const ship = fleet.find((row) => row.id === "T-10") || fleet.find((row) => row.id === "T-03");
    const saved = await store.save({
      kind: "fleet",
      key: ship.id,
      version: 0,
      record: { ...ship, nia: false, aktp: false, mf: false, staff7: false, do: ["2026-06-01", "2026-06-02", "2026-06-03"] },
      name: "Pat",
    });
    expect(saved.status).toBe(200);
    const live = store.snapshot().fleet.find((row) => row.id === ship.id);
    expect(live.nia).toBeUndefined();
    expect(live.aktp).toBeUndefined();
    expect(live.mf).toBeUndefined();
    expect(live.staff7).toBeUndefined();
    const log = store.logPage(0, 50).rows[0];
    expect(log.summary).toMatch(/days off · added 2026-06-01/);
    expect(log.summary).toMatch(/removed /);
    expect(log.summary).not.toMatch(/days off · Wednesday/);
    expect(log.summary).not.toMatch(/Non-IA/);
    expect(log.summary).not.toMatch(/7 day staffing/);
  });

  it("treats a calendar click as an edit and reloads days off on an unchanged form", () => {
    const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    expect(app).toContain("if (edKind === \"fleet\") loadDaysOffEditor(found as Tail);");
    expect(app).toContain("target.closest(\"#edForm\") && !target.closest(\"#edSave\") && !target.closest(\"#edSaveBottom\") && !target.closest(\"#edRemove\")) editorDirty = true");
  });

  it("reloads the change log when the editor opens and after a save", () => {
    const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    const enter = app.slice(app.indexOf("function enterEditor()"), app.indexOf("function setSuggestKind"));
    const save = app.slice(app.indexOf("async function saveEditor"), app.indexOf("let rosterLogOffset"));
    expect(enter).toContain("paintRosterLog(true)");
    expect(save).toContain("paintRosterLog(true)");
    expect(app).toContain("if (mode === \"editor\") void paintRosterLog(true);");
    expect(app).toContain("reloadOpenEditor()");
    expect(app).not.toContain("rosterLog\")?.childElementCount");
    expect(app).toContain("id=\"edSave\"");
    expect(app).toContain("id=\"edSaveBottom\"");
    expect(app).not.toContain("Use original");
  });

  it("keeps a weekday, refuses a bad weekday record, and lets the second save choose", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const ship = fleet.find((row) => row.id === "T-40");
    const badDay = await store.save({ kind: "fleet", key: ship.id, version: 0, record: { ...ship, wk: [{ days: [7] }] }, name: "Ann" });
    expect(badDay.status).toBe(400);
    const badDate = await store.save({ kind: "fleet", key: ship.id, version: 0, record: { ...ship, wk: [{ days: [3] }], wkAdd: ["2027-02-30"] }, name: "Ann" });
    expect(badDate.status).toBe(400);
    const outOfOrder = await store.save({ kind: "fleet", key: ship.id, version: 0, record: { ...ship, wk: [{ days: [3] }], wkSkip: ["2027-09-10", "2027-09-09"] }, name: "Ann" });
    expect(outOfOrder.status).toBe(400);
    const tooManyRows = await store.save({
      kind: "fleet",
      key: ship.id,
      version: 0,
      record: { ...ship, wk: Array.from({ length: 11 }, (_, i) => (i ? { from: `2027-01-${String(i).padStart(2, "0")}`, days: [1] } : { days: [3] })) },
      name: "Ann",
    });
    expect(tooManyRows.status).toBe(400);
    const tooManyDates = await store.save({
      kind: "fleet",
      key: ship.id,
      version: 0,
      record: { ...ship, wk: [{ days: [3] }], wkAdd: Array.from({ length: 401 }, (_, i) => {
        const day = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
        return day;
      }) },
      name: "Ann",
    });
    expect(tooManyDates.status).toBe(400);
    const ann = await store.save({
      kind: "fleet",
      key: ship.id,
      version: 0,
      record: { ...ship, do: ["2026-06-03"], wk: [{ days: [3] }, { from: "2027-09-09", days: [1] }], wkAdd: ["2027-09-10"], wkSkip: ["2027-09-14"] },
      name: "Ann",
    });
    expect(ann.status).toBe(200);
    const saved = store.snapshot().fleet.find((row) => row.id === ship.id);
    expect(saved.wk).toEqual([{ days: [3] }, { from: "2027-09-09", days: [1] }]);
    expect(saved.do).toBeUndefined();
    expect(saved.wkAdd).toEqual(["2027-09-10"]);
    expect(store.logPage(0, 10).rows[0].summary).toMatch(/days off · none to Wednesday/);
    const bob = await store.save({ kind: "fleet", key: ship.id, version: 0, record: { ...ship, wk: [{ days: [4] }] }, name: "Bob" });
    expect(bob.status).toBe(409);
    expect(bob.body.current.wk).toEqual([{ days: [3] }, { from: "2027-09-09", days: [1] }]);
    const kept = await store.save({ kind: "fleet", key: ship.id, version: store.snapshot().versions.fleet[ship.id], record: { ...saved, wk: [{ days: [4] }] }, name: "Bob" });
    expect(kept.status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.id === ship.id).wk).toEqual([{ days: [4] }]);
    expect(store.logPage(0, 10).rows[0].summary).toMatch(/days off · Wednesday, then Monday from Sep 9, 2027 to Thursday/);
    const undo = await store.undo({ id: store.logPage(0, 10).rows[0].id, name: "Ann", version: store.snapshot().versions.fleet[ship.id] });
    expect(undo.status).toBe(200);
    expect(store.snapshot().fleet.find((row) => row.id === ship.id).wk).toEqual([{ days: [3] }, { from: "2027-09-09", days: [1] }]);
  });

  it("writes every weekday row and shortens long single-date lists", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const ship = fleet.find((row) => row.id === "T-40");
    const first = await store.save({ kind: "fleet", key: ship.id, version: 0, record: { ...ship, wk: [{ days: [2] }] }, name: "Ann" });
    expect(first.status).toBe(200);
    const changed = await store.save({
      kind: "fleet",
      key: ship.id,
      version: store.snapshot().versions.fleet[ship.id],
      record: { ...ship, wk: [{ days: [2] }, { from: "2027-09-09", days: [1] }] },
      name: "Bob",
    });
    expect(changed.status).toBe(200);
    expect(store.logPage(0, 5).rows[0].summary).toContain("days off · Tuesday to Tuesday, then Monday from Sep 9, 2027");
    const dates = Array.from({ length: 39 }, (_, i) => `2026-06-${String((i % 28) + 1).padStart(2, "0")}`);
    const unique = [...new Set(dates)].sort();
    while (unique.length < 39) unique.push(`2026-07-${String(unique.length - 20).padStart(2, "0")}`);
    const many = unique.slice(0, 39).sort();
    const dated = await store.save({ kind: "fleet", key: ship.id, version: store.snapshot().versions.fleet[ship.id], record: { ...ship, do: many }, name: "Ann" });
    expect(dated.status).toBe(200);
    const weekday = await store.save({ kind: "fleet", key: ship.id, version: store.snapshot().versions.fleet[ship.id], record: { ...ship, wk: [{ days: [3] }] }, name: "Bob" });
    expect(weekday.status).toBe(200);
    expect(store.logPage(0, 5).rows[0].summary).toContain("days off · 39 single dates in 2026 to Wednesday");
    const six = ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05", "2026-06-08"];
    const cleared = await store.save({ kind: "fleet", key: ship.id, version: store.snapshot().versions.fleet[ship.id], record: { ...ship, do: ["2026-05-01"] }, name: "Ann" });
    expect(cleared.status).toBe(200);
    const added = await store.save({ kind: "fleet", key: ship.id, version: store.snapshot().versions.fleet[ship.id], record: { ...ship, do: six }, name: "Ann" });
    expect(added.status).toBe(200);
    expect(store.logPage(0, 5).rows[0].summary).toContain("added 6 dates, 2026-06-01 to 2026-06-08");
  });

  it("shows plain field names in the conflict box and does not read the old browser roster", () => {
    const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(app).toContain("o: \"owner\"");
    expect(app).toContain("mp: \"MAP dates\"");
    expect(app).toContain("daysOffConflictText");
    expect(app).toContain("conflictLine(key, theirs[key], mine[key], \"theirs\", \"yours\")");
    expect(app).not.toContain("atv_roster_sent");
    expect(app).not.toContain("localStorage.getItem(ROSTER_KEY)");
    expect(app).not.toContain("This browser has changes that only you can see");
    expect(html).toContain("Save sends your change to everyone right away. You can undo it under ");
    expect(html).toContain('id="edOpenLog">Recent changes</button>');
    expect(html).not.toContain("rosterSend");
    expect(app).toContain("function captureEditorForm()");
    const redraw = app.slice(app.indexOf("const weekBtn"), app.indexOf("const workDay"));
    expect(redraw).toContain("captureEditorForm()");
    expect(app.indexOf("captureEditorForm()", app.indexOf("data-staff7"))).toBeGreaterThan(0);
    expect(app).toContain("edPatApply") ;
    const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(css).toContain(".weekdays{display:flex;flex-wrap:nowrap;gap:3px");
    expect(css).toContain(".edlayout > *{min-width:0;max-width:100%}");
    expect(css).toContain(".weekchange input,.mprow input");
    expect(daysOffConflictText({ wk: [{ days: [4] }] }, { wk: [{ days: [3] }] })).toBe("days off: theirs Thursday, yours Wednesday");
    expect(daysOffConflictText({ wk: [{ days: [4] }] }, { wk: [{ days: [3] }] }, true)).toBe("now Thursday, undo would put back Wednesday");
    expect(css).toContain(".staff7{");
    expect(app).toContain("class=\"staff7");
    expect(app).not.toContain("data-staff7 aria-pressed=\"${edStaff7}\">7 day staffing</button></div>");
  });
});
