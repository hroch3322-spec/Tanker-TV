import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterEach, describe, expect, it } from "vitest";
import { decodedTileCount, groundElevations, prepareTerrain, terrariumMeters, trimTerrain, worldPixel } from "./terrain.mjs";

const M_TO_FT = 3.280839895;

function encodeMeters(png, meters) {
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
}

function tilePng(meters, paint) {
  const png = new PNG({ width: 256, height: 256 });
  encodeMeters(png, meters);
  if (paint) paint(png);
  return PNG.sync.write(png);
}

function tileOf(lat, lon) {
  const pixel = worldPixel(lat, lon);
  return { x: Math.floor(pixel.x / 256), y: Math.floor(pixel.y / 256) };
}

describe("terrain tiles", () => {
  let server = null;
  const savedUrl = process.env.ATV_TERRAIN_URL;
  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    server = null;
    if (savedUrl == null) delete process.env.ATV_TERRAIN_URL;
    else process.env.ATV_TERRAIN_URL = savedUrl;
  });

  async function serve(handler) {
    const hits = { n: 0, paths: [] };
    server = createServer((req, res) => {
      hits.n += 1;
      hits.paths.push(req.url);
      handler(req, res, hits);
    });
    const port = await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
    process.env.ATV_TERRAIN_URL = `http://127.0.0.1:${port}/terrarium/12`;
    return hits;
  }

  it("reads terrarium height from the png colors", () => {
    expect(terrariumMeters(128, 0, 0)).toBe(0);
    expect(terrariumMeters(130, 36, 128)).toBeCloseTo(548.5, 5);
  });

  it("blends the four nearest pixels across a tile edge", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    const lat = 38.8058;
    const boundary = Math.floor(worldPixel(lat, -104.7003).x / 256);
    const leftTile = boundary - 1;
    const rightTile = boundary;
    const y = Math.floor((worldPixel(lat, -104.7003).y - 0.5) / 256);
    await serve((req, res) => {
      const parts = req.url.split("/");
      const x = Number(parts[3]);
      const body = tilePng(x === leftTile ? 100 : 300);
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(body);
    });
    const edgeLon = ((boundary * 256) / (256 * 4096)) * 360 - 180;
    const result = await groundElevations(dataDir, [{ lat, lon: edgeLon }]);
    expect(result.feet[0]).toBeGreaterThan(100 * M_TO_FT + 20);
    expect(result.feet[0]).toBeLessThan(300 * M_TO_FT - 20);
    expect(existsSync(join(dataDir, "terrain", "12", String(leftTile), y + ".png"))).toBe(true);
    expect(existsSync(join(dataDir, "terrain", "12", String(rightTile), y + ".png"))).toBe(true);
  });

  it("shares one download, keeps a good tile, and does not save a damaged tile", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    const point = { lat: 33.734, lon: -117.0227 };
    const tile = tileOf(point.lat, point.lon);
    let mode = "good";
    const hits = await serve((_req, res) => {
      if (mode === "bad") {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end("not a png");
        return;
      }
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(tilePng(460));
      }, 150);
    });
    const [a, b] = await Promise.all([
      groundElevations(dataDir, [point]),
      groundElevations(dataDir, [point]),
    ]);
    expect(a.feet[0]).toBeGreaterThan(1400);
    expect(b.feet[0]).toBeCloseTo(a.feet[0], 5);
    const firstHits = hits.n;
    expect(firstHits).toBeGreaterThan(0);
    expect(firstHits).toBeLessThan(5);
    const again = await groundElevations(dataDir, [point]);
    expect(again.feet[0]).toBeCloseTo(a.feet[0], 5);
    expect(hits.n).toBe(firstHits);
    const file = join(dataDir, "terrain", "12", String(tile.x), tile.y + ".png");
    expect(readFileSync(file).subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);

    const badDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    mode = "bad";
    const bad = await groundElevations(badDir, [point]);
    expect(bad.feet[0]).toBeNull();
    expect(existsSync(join(badDir, "terrain", "12", String(tile.x), tile.y + ".png"))).toBe(false);
  });

  it("still returns the heights that arrived when a tile fails or the request runs long", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    const near = { lat: 38.8058, lon: -104.7003 };
    const far = { lat: 33.734, lon: -117.0227 };
    const bad = tileOf(far.lat, far.lon);
    await serve((req, res) => {
      const x = Number(req.url.split("/")[3]);
      const y = Number(req.url.split("/")[4].replace(".png", ""));
      if (x === bad.x && y === bad.y) {
        res.writeHead(500);
        res.end("no");
        return;
      }
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(tilePng(1800));
    });
    const mixed = await groundElevations(dataDir, [near, far]);
    expect(mixed.feet[0]).toBeGreaterThan(5000);
    expect(mixed.feet[1]).toBeNull();
    expect(mixed.failed).toBe(true);

    const slowDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    server.close();
    await serve((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(tilePng(1800));
      }, 12000);
    });
    const started = Date.now();
    const slow = await groundElevations(slowDir, [near]);
    expect(Date.now() - started).toBeLessThan(12000);
    expect(slow.feet[0]).toBeNull();
  }, 20000);

  it("keeps the tile folder under the size limit and deletes old elevation files", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    mkdirSync(join(dataDir, "elevations", "abc"), { recursive: true });
    writeFileSync(join(dataDir, "elevations", "abc", "1.json"), "{}");
    const dir = join(dataDir, "terrain", "12", "1");
    mkdirSync(dir, { recursive: true });
    const older = join(dir, "1.png");
    const newer = join(dir, "2.png");
    writeFileSync(older, Buffer.alloc(800, 1));
    writeFileSync(newer, Buffer.alloc(800, 2));
    const past = new Date(Date.now() - 60000);
    utimesSync(older, past, past);
    trimTerrain(dataDir, 1000);
    expect(existsSync(older)).toBe(false);
    expect(existsSync(newer)).toBe(true);
    prepareTerrain(dataDir);
    expect(existsSync(join(dataDir, "elevations"))).toBe(false);
  });

  it("keeps no more than 64 decoded tiles in memory", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-terrain-"));
    await serve((_req, res) => {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(tilePng(100));
    });
    const points = [];
    for (let i = 0; i < 70; i++) points.push({ lat: 30 + i * 0.4, lon: -110 });
    await groundElevations(dataDir, points);
    expect(decodedTileCount()).toBeLessThanOrEqual(64);
    expect(readdirSync(join(dataDir, "terrain", "12")).length).toBeGreaterThan(0);
  }, 20000);
});
