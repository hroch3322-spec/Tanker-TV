import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BASE_TEXT_FIELDS, parseImport } from "../src/lib/roster-rules.mjs";
import { createRosterStore } from "./roster-store.mjs";
import { startTestServer } from "./test-server.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const DEG_PER_NM = 180 / Math.PI / 3440.065;

function fake(c, extra = {}) {
  return { n: "Test Field " + c, c, g: "RMCC", la: 40, lo: -105, el: 5000, v: false, l: true, m: false, p: "1", pk: "2", ls: "1", oc: "", hl: false, fl: false, hr: false, rt: "", rf: "", d: "", hz: "", bf: false, ...extra };
}

function store(bases = [fake("ZZA", { mp: [["2026-05-01", "2026-09-30"]] }), fake("ZZB")]) {
  const dataDir = mkdtempSync(join(tmpdir(), "atv-import-"));
  return { dataDir, s: createRosterStore({ dataDir, fleet: [], bases }) };
}
const find = (s, c) => s.snapshot().bases.find((b) => b.c === c);
const picks = (file, plan) => [...plan.added, ...plan.changed].map((r) => ({ record: file.bases[r.index], version: r.version }));

describe("new base fields", () => {
  it("saves the fields and logs them in plain words", async () => {
    const { s } = store();
    const record = fake("ZZB", { s: true, s2: true, ja: [{ la: 40.1, lo: 105.1 }], src: "Test list, Jan 1, 2027" });
    expect((await s.save({ kind: "base", key: "ZZB", version: 0, record, name: "Tester" })).status).toBe(200);
    expect(find(s, "ZZB").ja).toEqual([{ la: 40.1, lo: -105.1 }]);
    const log = s.logPage(0, 5).rows[0].summary;
    for (const words of ["takes SEATs · No to Yes", "takes S-2Ts · No to Yes", "jettison area 1 added", "source · blank to Test list"]) expect(log).toContain(words);
    expect(log).not.toContain("40.1, -105.1");
  });

  it("refuses bad, too many, and unconfirmed far points", async () => {
    const { s } = store();
    const save = (extra, more = {}) => s.save({ kind: "base", key: "ZZB", version: 0, record: fake("ZZB", extra), name: "Tester", ...more });
    expect((await save({ ja: [{ la: 0, lo: 0 }] })).status).toBe(400);
    expect((await save({ ja: [{ la: 40, lo: -20 }] })).status).toBe(400);
    expect((await save({ ja: Array(6).fill({ la: 40, lo: -105 }) })).status).toBe(400);
    expect((await save({ src: "x".repeat(81) })).status).toBe(400);
    expect((await save({ s: "yes" })).status).toBe(400);
    const far = { ja: [{ la: 40 + 41 * DEG_PER_NM, lo: -105 }] };
    const refused = await save(far);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("41.0 NM");
    expect((await save(far, { jaFar: true })).status).toBe(200);
  });
});

describe("base import", () => {
  const file = {
    src: "Test list",
    bases: [
      { n: "Test New", c: "ZZC", g: "RMCC", la: 41, lo: 106, el: 4000, s: true },
      { c: "ZZA", pk: "9", mp: [] },
      { n: "Test Bad", c: "ZZD", g: "RMCC", la: 0, lo: 0, el: 1 },
      { c: "ZZB", pk: "3" },
      { c: "zzb", pk: "4" },
    ],
  };

  it("sorts new, changed, bad, and duplicate bases and keeps what the file leaves out", async () => {
    const { s } = store();
    const { plan } = s.previewImport({ file }).body;
    expect(plan.added.map((r) => r.code)).toEqual(["ZZC"]);
    expect(plan.changed[0].changes.map((c) => c.key)).toEqual(["pk", "src"]);
    expect(plan.changed[0].changes[0]).toMatchObject({ from: "2", to: "9" });
    expect(plan.problems).toHaveLength(3);
    expect(plan.problems[1].reason).toContain("more than once");
    expect(s.snapshot().rev).toBe(0);

    expect((await s.importBases({ name: "Tester", src: file.src, picks: picks(file, plan) })).status).toBe(200);
    expect(find(s, "ZZA")).toMatchObject({ n: "Test Field ZZA", pk: "9", p: "1", mp: [["2026-05-01", "2026-09-30"]], src: "Test list" });
    expect(find(s, "ZZC")).toMatchObject({ lo: -106, s: true, l: false });
    expect(find(s, "ZZB").pk).toBe("2");
    const rows = s.logPage(0, 10).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toBe("Imported 1 new base, changed 1");
    expect(rows[0].group).toHaveLength(2);

    expect((await s.undo({ id: rows[0].id, name: "Tester" })).status).toBe(200);
    expect(find(s, "ZZC")).toBeUndefined();
    expect(find(s, "ZZA").pk).toBe("2");
  });

  it("saves all or none, also when the disk fails", async () => {
    const { s, dataDir } = store();
    const good = { record: file.bases[0], version: 0 };
    expect((await s.importBases({ name: "Tester", picks: [good, { record: file.bases[2], version: 0 }] })).status).toBe(400);
    expect((await s.importBases({ name: "Tester", picks: [good, good] })).status).toBe(400);
    expect(find(s, "ZZC")).toBeUndefined();
    // A folder where the temp file goes makes the write fail.
    mkdirSync(join(dataDir, "roster", "current.json.tmp"));
    expect((await s.importBases({ name: "Tester", picks: [good] })).status).toBe(500);
    expect(find(s, "ZZC")).toBeUndefined();
    expect(s.logPage(0, 5).rows).toHaveLength(0);
    rmSync(join(dataDir, "roster", "current.json.tmp"), { recursive: true });
    expect((await s.importBases({ name: "Tester", picks: [good] })).status).toBe(200);
  });

  it("reports conflicts on save and undoes only untouched bases when agreed", async () => {
    const { s } = store();
    const { plan } = s.previewImport({ file }).body;
    await s.save({ kind: "base", key: "ZZA", version: 0, record: fake("ZZA", { pk: "5" }), name: "Other" });
    const list = picks(file, plan);
    const clash = await s.importBases({ name: "Tester", picks: list });
    expect(clash.status).toBe(409);
    expect(clash.body.conflicts[0]).toMatchObject({ key: "ZZA", changes: [{ key: "pk", from: "5", to: "9" }] });
    expect(find(s, "ZZC")).toBeUndefined();
    list[1].version = clash.body.conflicts[0].version;
    expect((await s.importBases({ name: "Tester", picks: list })).status).toBe(200);
    const id = s.logPage(0, 1).rows[0].id;
    await s.save({ kind: "base", key: "ZZA", version: Number(id), record: fake("ZZA", { pk: "7" }), name: "Other" });
    const held = await s.undo({ id, name: "Tester" });
    expect(held.body).toMatchObject({ groupConflict: true, changed: ["ZZA"], rest: 1 });
    expect((await s.undo({ id, name: "Tester", skip: ["ZZA"] })).status).toBe(200);
    expect(find(s, "ZZC")).toBeUndefined();
    expect(find(s, "ZZA").pk).toBe("7");
  });

  it("refuses non-JSON and oversized files", () => {
    expect(parseImport("not json").error).toMatch(/not valid JSON/);
    expect(parseImport(" ".repeat(2 * 1024 * 1024)).error).toMatch(/1 MB/);
  });

  it("never accepts markup in code or region", () => {
    const { s } = store();
    const bad = "<img src=x onerror=alert(1)>";
    for (const key of BASE_TEXT_FIELDS) {
      const { plan } = s.previewImport({ file: { bases: [{ ...file.bases[0], [key]: bad }] } }).body;
      if (key === "c" || key === "g") expect(plan.problems).toHaveLength(1);
      else expect(plan.added[0].base[key]).toBe(bad);
    }
  });

  it("imports up to 150 bases quickly", async () => {
    const { s } = store([]);
    const many = { src: "Test", bases: Array.from({ length: 150 }, (_, i) => ({ n: "Test " + i, c: "Z" + String(i).padStart(3, "0"), g: "RMCC", la: 35 + i / 50, lo: -105, el: 1000, s: true })) };
    const t0 = performance.now();
    const { plan } = s.previewImport({ file: many }).body;
    expect((await s.importBases({ name: "Tester", src: "Test", picks: picks(many, plan) })).status).toBe(200);
    console.log(`150 base import: ${Math.round(performance.now() - t0)} ms`);
    expect(s.snapshot().bases).toHaveLength(150);
  });
});

describe("import endpoint", () => {
  let child = null;
  afterEach(async () => {
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((r) => child.once("exit", r));
    }
  });

  it("needs the Editor sign-in and refuses a 2 MB file", async () => {
    const started = await startTestServer({
      cwd: ROOT,
      env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app", EDITOR_PASS: "fake-editor", ATV_SETTINGS_FILE: "/nonexistent", ATV_DATA_DIR: mkdtempSync(join(tmpdir(), "atv-import-api-")), ATV_TERRAIN_URL: "http://127.0.0.1:9/t", ATV_ADSB_FI: "http://127.0.0.1:9/", ATV_ADSB_LOL: "http://127.0.0.1:9/" },
    });
    child = started.child;
    const url = (p) => `http://127.0.0.1:${started.port}${p}`;
    const post = (p, body, headers = {}) => fetch(url(p), { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
    expect((await post("/api/roster/import-preview", {})).status).toBe(401);
    const Cookie = (await post("/api/app-auth", { password: "fake-app" })).headers.get("set-cookie").split(";")[0];
    expect((await post("/api/roster/import-preview", {}, { Cookie })).status).toBe(401);
    expect((await post("/api/roster/import", {}, { Cookie })).status).toBe(401);
    const token = (await (await post("/api/editor-auth", { password: "fake-editor" }, { Cookie })).json()).token;
    const headers = { Cookie, "X-Editor-Token": token };
    expect((await post("/api/roster/import-preview", "x".repeat(2 * 1024 * 1024), headers)).status).toBe(413);
    expect((await post("/api/roster/import-preview", "nope", headers)).status).toBe(400);
    const record = { n: "Test New", c: "ZZQ", g: "RMCC", la: 41, lo: -106, el: 4000, s: true };
    expect((await post("/api/roster/import", { name: "Tester", picks: [{ record, version: 0 }] }, headers)).status).toBe(200);
  });
});
