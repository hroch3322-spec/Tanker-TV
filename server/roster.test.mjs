import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };
import bases from "../src/data/bases.json" with { type: "json" };
import { createRosterStore } from "./roster-store.mjs";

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
    const port = 48000 + Math.floor(Math.random() * 1000);
    child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        EDITOR_PASS: "fake-editor-pass-do-not-use",
        ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12",
        PORT: String(port),
        ATV_DATA_DIR: dataDir,
      },
      stdio: "ignore",
    });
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
    const body = JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" });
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
    const saved = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" }) });
    expect(saved.status).toBe(200);
    const again = await fetch(`http://127.0.0.1:${port}/api/roster`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(again.fleet.some((row) => row.id === "T-900")).toBe(true);
    const stale = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), o: "Other" }, name: "Pat" }) });
    expect(stale.status).toBe(409);
    const [a, b] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "One" }, name: "Pat" }) }),
      fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "Two" }, name: "Sam" }) }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    child = null;
    const port2 = await boot(dataDir);
    const cookie2 = await signIn(port2);
    const after = await fetch(`http://127.0.0.1:${port2}/api/roster`, { headers: { Cookie: cookie2 } }).then((r) => r.json());
    expect(after.fleet.some((row) => row.id === "T-900")).toBe(true);
    const unchanged = await fetch(`http://127.0.0.1:${port2}/api/roster?rev=${after.rev}`, { headers: { Cookie: cookie2 } }).then((r) => r.json());
    expect(unchanged.unchanged).toBe(true);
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
      body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" }),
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
      body: JSON.stringify({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" }),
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
    const renamed = await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-01", version: 0, record: { ...ship, id: "T-01A" }, name: "Pat" }) }).then((r) => r.json());
    expect(renamed.fleet.some((row) => row.id === "T-01A")).toBe(true);
    expect(renamed.fleet.some((row) => row.id === "T-01")).toBe(false);
    const log = await fetch(`http://127.0.0.1:${port}/api/roster/log`, { headers: { Cookie: cookie, "X-Editor-Token": token } }).then((r) => r.json());
    const undo = await fetch(`http://127.0.0.1:${port}/api/roster/undo`, { method: "POST", headers, body: JSON.stringify({ id: log.rows[0].id, name: "Pat" }) }).then((r) => r.json());
    expect(undo.fleet.some((row) => row.id === "T-01")).toBe(true);
    const version = undo.versions.fleet["T-01"];
    await fetch(`http://127.0.0.1:${port}/api/roster/save`, { method: "POST", headers, body: JSON.stringify({ kind: "fleet", key: "T-01", version, record: { ...ship, o: "Changed" }, name: "Pat" }) });
    const later = await fetch(`http://127.0.0.1:${port}/api/roster/log`, { headers: { Cookie: cookie, "X-Editor-Token": token } }).then((r) => r.json());
    const oldUndo = later.rows.find((row) => row.summary.includes("renamed"));
    const refused = await fetch(`http://127.0.0.1:${port}/api/roster/undo`, { method: "POST", headers, body: JSON.stringify({ id: oldUndo.id, name: "Pat" }) });
    expect(refused.status).toBe(409);
  }, 20000);

  it("lets an untouched record follow a new bundled roster and keeps an edit", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    return store.save({ kind: "fleet", key: "T-01", version: 0, record: { ...fleet.find((row) => row.id === "T-01"), o: "Edited" }, name: "Pat" }).then(() => {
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
    const dup = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), h: hex }, name: "Pat" });
    expect(dup.status).toBe(400);
    const proto = await store.save({ kind: "fleet", key: "__proto__", version: 0, record: { ...sampleTail(), id: "__proto__" }, name: "Pat" });
    expect(proto.status).toBe(400);
    const long = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), o: "x".repeat(501) }, name: "Pat" });
    expect(long.status).toBe(400);
    expect(existsSync(join(dataDir, "roster", "current.json"))).toBe(false);
  });

  it("ignores replace and still returns 409 for a stale version", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    await store.save({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" });
    await store.save({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "Bob" }, name: "Bob" });
    const stale = await store.save({ kind: "fleet", key: "T-900", version: 1, record: { ...sampleTail(), o: "Ann" }, name: "Ann", replace: true });
    expect(stale.status).toBe(409);
    expect(store.snapshot().fleet.find((row) => row.id === "T-900").o).toBe("Bob");
  });

  it("lets a removed aircraft be added back with the removal version", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    await store.remove({ kind: "fleet", key: "T-01", version: 0, name: "Pat" });
    const removedVersion = store.snapshot().versions.fleet["T-01"];
    const back = await store.save({ kind: "fleet", key: "T-01", version: removedVersion, record: fleet.find((row) => row.id === "T-01"), name: "Pat" });
    expect(back.status).toBe(200);
    expect(store.snapshot().fleet.some((row) => row.id === "T-01")).toBe(true);
  });

  it("writes the roster and log together and keeps saving if the daily copy fails", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    mkdirSync(join(dataDir, "roster"), { recursive: true });
    writeFileSync(join(dataDir, "roster", "daily"), "not a folder");
    const store = createRosterStore({ dataDir, fleet, bases });
    const saved = await store.save({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" });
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
    await store.save({ kind: "fleet", key: "T-900", version: 0, record: sampleTail(), name: "Pat" });
    writeFileSync(join(dataDir, "roster", "log.json"), "{bad");
    const again = createRosterStore({ dataDir, fleet, bases });
    expect(again.warning()).toMatch(/log/);
    expect(readdirSync(join(dataDir, "roster")).some((name) => name.startsWith("log.json.bad-"))).toBe(true);
  });

  it("removes the edit when the original record is used", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const ship = fleet.find((row) => row.id === "T-02");
    await store.save({ kind: "fleet", key: "T-02", version: 0, record: { ...ship, o: "Edited" }, name: "Pat" });
    const restored = await store.restore({ kind: "fleet", key: "T-02", version: 1, name: "Pat" });
    expect(restored.status).toBe(200);
    const nextFleet = fleet.map((row) => (row.id === "T-02" ? { ...row, o: "New release" } : row));
    const again = createRosterStore({ dataDir, fleet: nextFleet, bases });
    expect(again.snapshot().fleet.find((row) => row.id === "T-02").o).toBe("New release");
  });

  it("refuses unsafe tanker text and wrong field types", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-roster-"));
    const store = createRosterStore({ dataDir, fleet, bases });
    const badId = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), id: "<img src=x onerror=alert(1)>" }, name: "Pat" });
    expect(badId.status).toBe(400);
    const badRole = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), role: "captain" }, name: "Pat" });
    expect(badRole.status).toBe(400);
    const badFlag = await store.save({ kind: "fleet", key: "T-900", version: 0, record: { ...sampleTail(), nia: "yes" }, name: "Pat" });
    expect(badFlag.status).toBe(400);
  });
});
