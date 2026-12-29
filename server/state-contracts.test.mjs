import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanBase } from "../src/lib/roster-rules.mjs";
import { createRosterStore } from "./roster-store.mjs";

const ship = { id: "X-1", r: "", h: "", t: "MD-87", o: "", g: 3000, v: false, k: "lat", mp: [["2027-06-01", "2027-09-01"]] };
const tx = { st: "TX", from: "2027-01-05", to: "2027-03-31" };
const tmp = () => mkdtempSync(join(tmpdir(), "atv-sc-"));
const store = (rec = ship) => createRosterStore({ dataDir: tmp(), fleet: [rec], bases: [] });
const get = (s) => s.snapshot().fleet[0];
const imp = (s, record, version = 0) => s.importBases({ kind: "fleet", name: "T", picks: [{ record, version }] });

describe("state contracts in the roster", () => {
  it("imports, logs, keeps, and undoes", async () => {
    const s = store();
    expect((await imp(s, { id: "X-1", sc: [tx] })).status).toBe(200);
    const [log] = s.logPage(0, 1).rows;
    expect(log.group[0].text).toBe("X-1 · state contract · none to TX Jan 5 - Mar 31, 2027");
    await imp(s, { id: "X-1", o: "New" }, 1);
    await imp(s, { id: "X-1", o: "Newer", sc: [] }, 2);
    expect(get(s).sc).toEqual([tx]);
    const t = store();
    await imp(t, { id: "X-1", sc: [tx] });
    await t.undo({ id: "1", name: "T" });
    expect(get(t).sc).toBeUndefined();
  });

  it("refuses bad contracts and keeps them off bases", async () => {
    const s = store();
    for (const sc of [[{ ...tx, st: "<img src=x onerror=alert(1)>" }], [tx, tx]]) {
      expect((await imp(s, { id: "X-1", sc })).status).toBe(400);
      expect((await s.save({ kind: "fleet", key: "X-1", version: 0, record: { ...ship, sc }, name: "T" })).status).toBe(400);
    }
    expect(cleanBase({ c: "ZZZ", sc: [tx] }).base.sc).toBeUndefined();
  });

  it("catches two editors changing MAP and the contract at once", async () => {
    const s = store();
    await s.save({ kind: "fleet", key: "X-1", version: 0, record: { ...ship, sc: [tx] }, name: "A" });
    expect(s.logPage(0, 1).rows[0].summary).toBe("X-1 · state contract · none to TX Jan 5 - Mar 31, 2027");
    const clash = await s.save({ kind: "fleet", key: "X-1", version: 0, record: { ...ship, mp: [["2027-05-01", "2027-09-01"]] }, name: "B" });
    expect(clash.status).toBe(409);
    expect(clash.body.current.sc).toEqual([tx]);
  });

  it("opens an old saved roster", () => {
    const dir = tmp();
    mkdirSync(join(dir, "roster"));
    writeFileSync(join(dir, "roster", "current.json"), JSON.stringify({ rev: 1, bases: {}, fleet: { "X-1": { v: 1, record: ship } }, log: [] }));
    expect(get(createRosterStore({ dataDir: dir, fleet: [], bases: [] }))).toEqual(ship);
  });
});
