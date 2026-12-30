import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hexForNNumber, parseImport, TAIL_TEXT_FIELDS } from "../src/lib/roster-rules.mjs";
import { fetchGroups } from "./feed-groups.mjs";
import { createRecorder, loadRecorderSettings } from "./recorder.mjs";
import { createRosterStore } from "./roster-store.mjs";
import { startTestServer } from "./test-server.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const tmp = () => mkdtempSync(join(tmpdir(), "atv-fi-"));
const ship = (id, r, extra = {}) => ({ id, r, h: hexForNNumber(r), t: "AT-802", o: "Test Co", g: 800, v: false, k: "seat", ...extra });
const OLD = ship("T-803", "N9001Z", { mp: [["2026-05-01", "2026-09-01"]], do: ["2026-06-01", "2026-06-02"] });
const WEEK = ship("T-804", "N9002Z", { wk: [{ days: [1, 2] }], wkAdd: ["2026-06-03"], wkSkip: ["2026-06-08"] });
const SEVEN = ship("T-805", "N9003Z", { staff7: true });
function store() {
  const dataDir = tmp();
  return { dataDir, s: createRosterStore({ dataDir, fleet: [OLD, WEEK, SEVEN], bases: [] }) };
}
const plan = (s, aircraft, src) => s.previewImport({ kind: "fleet", file: { src, aircraft } }).body.plan;
const save = (s, aircraft, src) => {
  const p = plan(s, aircraft, src);
  return s.importBases({ kind: "fleet", name: "Tester", src, picks: [...p.added, ...p.changed].map((r) => ({ record: aircraft[r.index], version: r.version })) });
};
const find = (s, id) => s.snapshot().fleet.find((f) => f.id === id);

describe("aircraft import", () => {
  it("adds and changes as one group, keeps days off, and undoes", async () => {
    const { s } = store();
    const rows = [ship("KS T-803", "N9004Z", { hb: "ZZQ" }), { id: "t-803", r: "N9005Z", h: hexForNNumber("N9005Z") }, { id: "T-804", o: "New Co", wk: [], mp: [] }, { id: "T-805", o: "New Co", staff7: false }];
    const p = plan(s, rows);
    expect(p.added.map((r) => r.code)).toEqual(["KS T-803"]);
    expect(p.changed[0].changes.map((c) => c.key)).toEqual(["r", "h"]);
    expect((await save(s, rows)).status).toBe(200);
    expect(find(s, "T-803")).toMatchObject({ r: "N9005Z", do: OLD.do, mp: OLD.mp, o: "Test Co" });
    expect(find(s, "T-804")).toMatchObject({ wk: WEEK.wk, wkAdd: WEEK.wkAdd, wkSkip: WEEK.wkSkip });
    expect(find(s, "T-805").staff7).toBe(true);
    const [log] = s.logPage(0, 5).rows;
    expect(log.summary).toBe("Imported 1 new aircraft, changed 3");
    expect((await s.undo({ id: log.id, name: "Tester" })).status).toBe(200);
    expect(find(s, "KS T-803")).toBeUndefined();
    expect(find(s, "T-803")).toEqual(OLD);
    expect((await save(s, [rows[0]])).status).toBe(200);
  });

  it("shows old and new MAP dates", () => {
    const { s } = store();
    expect(plan(s, [{ id: "T-803", mp: [["2027-05-01", "2027-09-01"]] }]).changed[0].changes[0]).toMatchObject({ from: "2026-05-01 - 2026-09-01", to: "2027-05-01 - 2027-09-01" });
  });

  it("lists problems", () => {
    const { s } = store();
    const why = (...rows) => plan(s, rows).problems.map((p) => p.reason).join(" | ");
    expect(why(ship("X-1", "N9001Z"))).toContain("already on T-803");
    expect(why(ship("X-1", "N9001Z", { h: "" }))).toContain("N-number N9001Z is already on T-803");
    expect(plan(s, [ship("X-1", "N9010Z"), ship("x-1", "N9011Z")]).problems).toHaveLength(2);
    expect(why(ship("X-1", "N9010Z"), ship("X-2", "N9010Z"))).toContain("more than once");
    expect(why(ship("X-1", "N9010Z", { h: "a00001" }))).toContain("doesn't match");
    expect(why(ship("X-1", "N9010Z", { mp: [["2026-09-01", "2026-05-01"]] }))).toContain("ends before");
    expect(why({ id: "T-803", wk: [{ days: [1] }] })).toContain("days off");
    expect(why(ship("X-1", "N9010Z", { hb: "x".repeat(81) }))).toContain("80");
  });

  it("files a Fire Boss as a scooper", () => {
    const { s } = store();
    expect(plan(s, [ship("X-1", "N9010Z", { t: "AT-802F Fire Boss" })]).added[0].base.k).toBe("scooper");
  });

  it("refuses bad files, saves all or none, and reports conflicts", async () => {
    expect(parseImport("nope", "fleet").error).toMatch(/JSON/);
    expect(parseImport(" ".repeat(1100000), "fleet").error).toMatch(/1 MB/);
    const { s, dataDir } = store();
    const good = { record: ship("X-1", "N9010Z"), version: 0 };
    const send = (picks) => s.importBases({ kind: "fleet", name: "Tester", picks });
    expect((await send([good, { record: ship("X-2", "N9010Z"), version: 0 }])).status).toBe(400);
    mkdirSync(join(dataDir, "roster", "current.json.tmp"));
    expect((await send([good])).status).toBe(500);
    expect(find(s, "X-1")).toBeUndefined();
    rmSync(join(dataDir, "roster", "current.json.tmp"), { recursive: true });
    await s.save({ kind: "fleet", key: "T-803", version: 0, record: { ...OLD, o: "Theirs" }, name: "Other" });
    const clash = await send([{ record: { id: "T-803", o: "Mine" }, version: 0 }]);
    expect(clash.body.conflicts[0].changes[0]).toMatchObject({ from: "Theirs", to: "Mine" });
  });

  it("never lets markup into identifying fields", () => {
    const { s } = store();
    for (const key of TAIL_TEXT_FIELDS) {
      const p = plan(s, [ship("X-1", "N9010Z", { [key]: "<img src=x onerror=alert(1)>" })]);
      if (["id", "r", "h", "k", "role"].includes(key)) expect(p.problems, key).toHaveLength(1);
      else expect(p.added, key).toHaveLength(1);
    }
  });

  it("opens an old saved roster", () => {
    const dataDir = tmp();
    mkdirSync(join(dataDir, "roster"));
    writeFileSync(join(dataDir, "roster", "current.json"), JSON.stringify({ rev: 1, bases: {}, fleet: { "T-1": { v: 1, record: { id: "T-1", r: "", h: "", t: "MD-87", o: "", g: 3000, v: false, k: "lat" } } }, log: [] }));
    const s = createRosterStore({ dataDir, fleet: [], bases: [] });
    expect(find(s, "T-1").k).toBe("lat");
    expect(plan(s, [{ id: "T-1", hb: "Somewhere" }]).changed).toHaveLength(1);
  });
});

describe("feed groups", () => {
  it("splits 260 hexes by 100 and keeps the good groups", async () => {
    const hexes = Array.from({ length: 260 }, (_, i) => (0xa10000 + i).toString(16));
    const t = Date.parse("2026-07-01T12:00:00Z");
    let now = t, fail = false, waits = 0;
    const sizes = [];
    const ask = async (g) => {
      sizes.push(g.length);
      if (fail && g[0] === hexes[100]) throw new Error("HTTP 500");
      return { now, ac: g.map((hex) => ({ hex, lat: 40, lon: -105, alt_baro: "ground", gs: 0, seen_pos: 0 })) };
    };
    const rec = createRecorder({ dataDir: tmp(), settings: loadRecorderSettings(), nowMs: () => now, rosterHexes: hexes });
    rec.openStorage();
    const first = await fetchGroups(hexes, 100, ask, { wait: async () => waits++ });
    expect(sizes).toEqual([100, 100, 60]);
    expect(waits).toBe(2);
    rec.recordAircraft({ ok: true, ...first });
    now += 10000;
    fail = true;
    const second = await fetchGroups(hexes, 100, ask, { previous: first });
    expect(second.staleHexes).toHaveLength(100);
    expect(second.ac.filter((a) => a.stale)).toHaveLength(100);
    expect(second.ac.filter((a) => !a.stale)).toHaveLength(160);
    rec.recordAircraft({ ok: true, ...second });
    expect(rec.mem.lost.size).toBe(0);
    expect(rec.lastPoints().get(hexes[100]).t).toBe(t);
    await expect(fetchGroups(hexes, 100, async () => { throw new Error("down"); })).rejects.toThrow("down");
  });
});

describe("feed and roster stay together", () => {
  let child, feed;
  afterEach(async () => {
    if (child?.exitCode == null) { child.kill(); await new Promise((r) => child.once("exit", r)); }
    feed.closeAllConnections();
    feed.close();
  });
  it("asks for imported hexes, skips blanks, and survives one failed group", async () => {
    const asked = [];
    const path = `/feed-${Date.now()}-${process.pid}/`;
    feed = createServer((req, res) => {
      if (!req.url.startsWith(path)) { res.writeHead(404); return res.end(); }
      const list = req.url.split("/").pop().split(",");
      asked.push(list);
      if (asked.length === 2) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ now: Date.now(), ac: [] }));
    });
    await new Promise((r) => feed.listen(0, "127.0.0.1", r));
    const started = await startTestServer({ cwd: ROOT, env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", AIRPLANES_LIVE_KEY: "", ATV_APP_PASSWORD: "fake-app", EDITOR_PASS: "fake-ed", ATV_SETTINGS_FILE: "/nonexistent", ATV_DATA_DIR: tmp(), ATV_FEED_GROUP: "100", ATV_ADSB_FI: `http://127.0.0.1:${feed.address().port}${path}`, ATV_ADSB_LOL: "http://127.0.0.1:9/" } });
    child = started.child;
    const url = (p) => `http://127.0.0.1:${started.port}${p}`;
    const post = (p, b, h = {}) => fetch(url(p), { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) });
    const Cookie = (await post("/api/app-auth", { password: "fake-app" })).headers.get("set-cookie").split(";")[0];
    const token = (await (await post("/api/editor-auth", { password: "fake-ed" }, { Cookie })).json()).token;
    const picks = [ship("KS T-803", "N9004Z"), ship("T-803", "N9006Z"), ship("X-9", "", { h: "" })].map((record) => ({ record, version: 0 }));
    expect((await post("/api/roster/import", { kind: "fleet", name: "Tester", picks }, { Cookie, "X-Editor-Token": token })).status).toBe(200);
    const body = await (await fetch(url("/api/aircraft"), { headers: { Cookie } })).json();
    const all = asked.flat();
    expect(all).toContain(hexForNNumber("N9004Z"));
    expect(all).toContain(hexForNNumber("N9006Z"));
    expect(all.every((h) => /^[0-9a-f]{6}$/.test(h))).toBe(true);
    expect(body.staleHexes).toEqual(asked[1]);
    expect(body.feedWarning).toContain("delayed");
  });
});
