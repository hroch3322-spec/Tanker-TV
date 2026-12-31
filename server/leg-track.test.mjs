import { startTestServer } from "./test-server.mjs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterEach, describe, expect, it } from "vitest";
import { pacificDay } from "./recorder.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const HEX = "a5cd6c";

describe("leg track api", () => {
  let child = null;
  let elev = null;
  afterEach(async () => {
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    child = null;
    if (elev) await new Promise((resolve) => elev.close(resolve));
    elev = null;
  });

  function tilePng(meters) {
    const png = new PNG({ width: 256, height: 256 });
    const encoded = meters + 32768;
    const r = Math.floor(encoded / 256);
    const g = Math.floor(encoded - r * 256);
    const b = Math.round((encoded - r * 256 - g) * 256);
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
    return PNG.sync.write(png);
  }

  async function fakeTerrain(handler) {
    const hits = { n: 0 };
    elev = createServer((req, res) => {
      hits.n += 1;
      handler(req, res, hits);
    });
    const port = await new Promise((resolve) => elev.listen(0, "127.0.0.1", () => resolve(elev.address().port)));
    return { hits, url: `http://127.0.0.1:${port}/terrarium/12` };
  }

  function goodTile(_req, res) {
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(tilePng(1800));
  }

  async function boot(dataDir, terrainUrl) {
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        ATV_TERRAIN_URL: terrainUrl,
        ATV_TILE_MS: "15000",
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

  function writeLeg(dataDir, day, t) {
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const line = (at, lat, lon, alt, geom, gs) => `${at},${lat},${lon},${alt},${geom},${gs},90,,,,10,10,`;
    writeFileSync(
      join(dataDir, "points", HEX, day + ".pts"),
      [
        line(t, 38.81, -104.71, "ground", "", 0),
        line(t + 30000, 38.811, -104.71, "ground", "", 12),
        line(t + 60000, 38.812, -104.71, "ground", "", 14),
        line(t + 90000, 38.81, -104.71, 7000, 7100, 140),
        line(t + 10 * 60000, 37.2, -105.5, 12000, 12100, 180),
        line(t + 20 * 60000, 35.04, -106.61, 6500, 6600, 130),
        line(t + 21 * 60000, 35.04, -106.61, "ground", "", 10),
        line(t + 22 * 60000, 35.041, -106.61, "ground", "", 8),
      ].join("\n") + "\n",
    );
    return t + 90000;
  }

  it("returns a signed-in track and refuses bad requests", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-track-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    const t = Date.now() - 2 * 86400000;
    const start = writeLeg(dataDir, day, t);
    const fake = await fakeTerrain(goodTile);
    const port = await boot(dataDir, fake.url);
    const signedOut = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${start}`);
    expect(signedOut.status).toBe(401);
    const cookie = await signIn(port);
    const badHex = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=zzz&start=${start}`, { headers: { Cookie: cookie } });
    expect(badHex.status).toBe(400);
    const badTime = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=nope`, { headers: { Cookie: cookie } });
    expect(badTime.status).toBe(400);
    const missing = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=1`, { headers: { Cookie: cookie } });
    expect(missing.status).toBe(404);
    const legs = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const leg = legs.days.flatMap((row) => row.items).find((item) => item.kind === "leg");
    const track = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${leg.start}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(track.ok).toBe(true);
    expect(track.minutes).toBe(leg.minutes);
    expect(track.points.some((point) => point.ground && point.gs >= 3)).toBe(true);
    expect(track.points.filter((point) => point.ground).every((point) => point.heightFt == null)).toBe(true);
  }, 20000);

  it("marks slow field points and every ground-move point as on the ground, and keeps a taxi hold", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-track-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    const t = Date.now() - 2 * 86400000;
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const line = (at, lat, lon, alt, geom, gs) => `${at},${lat},${lon},${alt},${geom},${gs},90,,,,10,10,`;
    writeFileSync(
      join(dataDir, "points", HEX, day + ".pts"),
      [
        line(t, 38.8133, -104.7117, 6200, 6280, 5),
        line(t + 60000, 38.8135, -104.7117, 6200, 6280, 6),
        line(t + 120000, 38.8137, -104.7117, 6200, 6280, 6),
        line(t + 180000, 38.8137, -104.7117, 6200, 6280, 0),
        line(t + 360000, 38.8137, -104.7117, 6200, 6280, 0),
      ].join("\n") + "\n",
    );
    const fake = await fakeTerrain(goodTile);
    const port = await boot(dataDir, fake.url);
    const cookie = await signIn(port);
    const legs = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const items = legs.days.flatMap((row) => row.items);
    const move = items.find((item) => item.kind === "ground");
    expect(move).toBeTruthy();
    const moveTrack = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${move.start}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(moveTrack.points.length).toBeGreaterThan(0);
    expect(moveTrack.points.every((point) => point.ground)).toBe(true);
  }, 20000);

  it("keeps a stopped point in the middle of a taxi", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-track-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    const t = Date.now() - 2 * 86400000;
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const line = (at, lat, lon, alt, geom, gs) => `${at},${lat},${lon},${alt},${geom},${gs},90,,,,10,10,`;
    const hold = t + 40000;
    writeFileSync(
      join(dataDir, "points", HEX, day + ".pts"),
      [
        line(t, 38.8133, -104.7117, "ground", "", 0),
        line(t + 20000, 38.814, -104.7117, "ground", "", 12),
        line(hold, 38.8142, -104.7117, "ground", "", 0),
        line(t + 100000, 38.8144, -104.7117, "ground", "", 10),
        line(t + 120000, 38.8133, -104.7117, 7000, 7100, 140),
        line(t + 10 * 60000, 35.04, -106.61, "ground", "", 0),
      ].join("\n") + "\n",
    );
    const fake = await fakeTerrain(goodTile);
    const port = await boot(dataDir, fake.url);
    const cookie = await signIn(port);
    const legs = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const leg = legs.days.flatMap((row) => row.items).find((item) => item.kind === "leg");
    const track = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${leg.start}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(track.points.some((point) => point.t === hold && point.ground)).toBe(true);
  }, 20000);

  it("returns a long track within the tile time limit and saves tiles that arrived", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-track-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    const t = Date.now() - 2 * 86400000;
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const line = (at, lat, lon, alt, geom, gs) => `${at},${lat},${lon},${alt},${geom},${gs},90,,,,10,10,`;
    const rows = [line(t, 38.8133, -104.7117, "ground", "", 12)];
    for (let i = 0; i < 523; i++) rows.push(line(t + 20000 + i * 1000, 38.7 - i * 0.002, -104.8 - i * 0.002, 8000, 8100, 160));
    rows.push(line(t + 20000 + 523 * 1000, 35.04, -106.61, "ground", "", 0));
    writeFileSync(join(dataDir, "points", HEX, day + ".pts"), rows.join("\n") + "\n");
    let calls = 0;
    const fake = await fakeTerrain((req, res) => {
      calls += 1;
      if (calls > 2) {
        res.writeHead(500);
        res.end("no");
        return;
      }
      goodTile(req, res);
    });
    const port = await boot(dataDir, fake.url);
    const cookie = await signIn(port);
    const legs = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const leg = legs.days.flatMap((row) => row.items).find((item) => item.kind === "leg");
    const started = Date.now();
    const track = await fetch(`http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${leg.start}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(Date.now() - started).toBeLessThan(15000);
    expect(track.ok).toBe(true);
    expect(track.points.length).toBeGreaterThan(500);
    expect(track.heightsUnavailable).toBe(true);
    expect(track.points.some((point) => point.groundFt != null)).toBe(true);
    const saved = readdirSync(join(dataDir, "terrain", "12"), { recursive: true }).filter((name) => String(name).endsWith(".png"));
    expect(saved.length).toBeGreaterThan(0);
  }, 25000);

  it("downloads a tile once, shares work, and rebuilds a damaged tile", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-track-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    const t = Date.now() - 2 * 86400000;
    writeLeg(dataDir, day, t);
    const fake = await fakeTerrain((req, res) => {
      setTimeout(() => goodTile(req, res), 200);
    });
    const port = await boot(dataDir, fake.url);
    const cookie = await signIn(port);
    const legs = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const leg = legs.days.flatMap((row) => row.items).find((item) => item.kind === "leg");
    const url = `http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${leg.start}`;
    const [a, b] = await Promise.all([
      fetch(url, { headers: { Cookie: cookie } }).then((r) => r.json()),
      fetch(url, { headers: { Cookie: cookie } }).then((r) => r.json()),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect(a.points.some((point) => point.heightFt != null)).toBe(true);
    const tileRootReady = join(dataDir, "terrain", "12");
    let savedCount = 0;
    let stable = 0;
    let lastHits = -1;
    for (let i = 0; i < 80; i++) {
      const nowCount = existsSync(tileRootReady) ? readdirSync(tileRootReady, { recursive: true }).filter((name) => String(name).endsWith(".png")).length : 0;
      if (nowCount > 0 && nowCount === savedCount && fake.hits.n === lastHits) stable += 1;
      else stable = 0;
      savedCount = nowCount;
      lastHits = fake.hits.n;
      if (stable >= 4) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(savedCount).toBeGreaterThan(0);
    const firstHits = fake.hits.n;
    expect(firstHits).toBeGreaterThan(0);
    const again = await fetch(url, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(again.ok).toBe(true);
    expect(fake.hits.n).toBe(firstHits);
    const tileRoot = join(dataDir, "terrain", "12");
    const tileFile = readdirSync(tileRoot, { recursive: true }).map((name) => join(tileRoot, String(name))).find((file) => file.endsWith(".png"));
    writeFileSync(tileFile, "damaged");
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    child = null;
    const port2 = await boot(dataDir, fake.url);
    const cookie2 = await signIn(port2);
    const rebuilt = await fetch(`http://127.0.0.1:${port2}/api/leg-track?hex=${HEX}&start=${leg.start}`, { headers: { Cookie: cookie2 } }).then((r) => r.json());
    expect(rebuilt.ok).toBe(true);
    expect(fake.hits.n).toBe(firstHits + 1);
    expect(rebuilt.points.some((point) => point.heightFt != null)).toBe(true);
  }, 30000);

  it("still returns the track when tiles are missing, failed, or slow, and does not save the failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-track-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    const t = Date.now() - 2 * 86400000;
    writeLeg(dataDir, day, t);
    let mode = "bad";
    const fake = await fakeTerrain((req, res) => {
      if (mode === "error") {
        res.writeHead(500);
        res.end("no");
        return;
      }
      if (mode === "slow") {
        setTimeout(() => goodTile(req, res), 12000);
        return;
      }
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end("not a png");
    });
    const port = await boot(dataDir, fake.url);
    const cookie = await signIn(port);
    const legs = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const leg = legs.days.flatMap((row) => row.items).find((item) => item.kind === "leg");
    const url = `http://127.0.0.1:${port}/api/leg-track?hex=${HEX}&start=${leg.start}`;
    const bad = await fetch(url, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(bad.ok).toBe(true);
    expect(bad.heightsUnavailable).toBe(true);
    expect(existsSync(join(dataDir, "terrain"))).toBe(false);
    mode = "error";
    const failed = await fetch(url, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(failed.ok).toBe(true);
    expect(failed.points.length).toBeGreaterThan(0);
    mode = "slow";
    const started = Date.now();
    const slow = await fetch(url, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(Date.now() - started).toBeLessThan(15000);
    expect(slow.ok).toBe(true);
    expect(slow.heightsUnavailable).toBe(true);
  }, 25000);
});
