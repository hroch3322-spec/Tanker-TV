import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { makeFile, readKml, toKml } from "../src/lib/legFile.ts";
import { encodePoint, pacificDay } from "./recorder.mjs";
import { startTestServer } from "./test-server.mjs";

it("needs sign-in and gives back a track that saves and reloads", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atv-dl-")), hex = "a5cd6c", t = Date.now() - 2 * 86400000;
  mkdirSync(join(dir, "points", hex), { recursive: true });
  const pts = [[0, 38.81, "ground"], [10, 38.81, 7000], [20, 38.82, 7500], [30, 38.81, "ground"]].map(([s, lat, alt_baro]) => encodePoint({ hex, t: t + s * 1000, lat, lon: -104.71, alt_baro, gs: 100 }));
  writeFileSync(join(dir, "points", hex, pacificDay(t) + ".pts"), pts.join("\n") + "\n");
  const { child, port } = await startTestServer({ cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake", ATV_SETTINGS_FILE: "/none", ATV_DATA_DIR: dir, ATV_TERRAIN_URL: "http://127.0.0.1:9/t" } });
  try {
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"password":"fake"}' });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const day = pacificDay(t);
    const listed = await (await fetch(`http://127.0.0.1:${port}/api/legs?hex=${hex}&days=1&start=${day}`, { headers: { cookie } })).json();
    const start = listed.days[0].items.find((item) => item.kind === "leg").start;
    const url = `http://127.0.0.1:${port}/api/leg-track?hex=${hex}&start=${start}`;
    expect((await fetch(url)).status).toBe(401);
    const body = await (await fetch(url, { headers: { cookie } })).json();
    const file = makeFile("leg", body.day, { id: "T-01", reg: "", type: "" }, [body]);
    expect(readKml(toKml(file)).file.legs[0].points).toEqual(body.points);
  } finally {
    child.kill();
  }
});
