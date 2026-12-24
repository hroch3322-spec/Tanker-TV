import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { distToGeometryNm, simplifyGeometry } from "./recorder.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HEX = "a5cd6c";
const FAKE_KEY = "fake-key-recorder-do-not-use";
const FAKE_PASS = "fake-editor-pass-do-not-use";

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function freePort() {
  const server = createServer();
  return listen(server).then(async (port) => {
    await closeServer(server);
    return port;
  });
}

function readPoints(dir, hex = HEX) {
  try {
    return readFileSync(join(dir, "points", hex + ".jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

async function waitFor(fn, ms = 12000) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timed out: " + JSON.stringify(last));
}

describe("recorder geometry", () => {
  it("keeps a simplified edge within about 300 ft and keeps holes", () => {
    const ring = [
      [-104.70, 38.80],
      [-104.69, 38.80],
      [-104.68, 38.80],
      [-104.68, 38.81],
      [-104.70, 38.81],
      [-104.70, 38.80],
    ];
    const hole = [
      [-104.698, 38.8002],
      [-104.697, 38.8002],
      [-104.697, 38.8006],
      [-104.698, 38.8006],
      [-104.698, 38.8002],
    ];
    const simple = simplifyGeometry({ type: "Polygon", coordinates: [ring, hole] }, 300);
    expect(simple.coordinates).toHaveLength(2);
    expect(simple.coordinates[0].length).toBeLessThan(ring.length);
    expect(distToGeometryNm(38.8004, -104.6975, simple)).toBeGreaterThan(0);
    expect(distToGeometryNm(38.8001, -104.699, simple)).toBe(0);
  });
});

describe("recorder server", () => {
  const children = [];
  const servers = [];

  afterEach(async () => {
    while (children.length) {
      const child = children.pop();
      if (child.exitCode == null) {
        await new Promise((resolve) => {
          child.once("exit", () => resolve());
          child.kill("SIGTERM");
          setTimeout(() => {
            if (child.exitCode == null) child.kill("SIGKILL");
          }, 2000);
        });
      }
    }
    while (servers.length) await closeServer(servers.pop());
  });

  async function boot(world) {
    const state = {
      now: Date.now(),
      ac: [],
      liveStatus: 200,
      retryAfter: null,
      fires: [
        {
          attributes: { IrwinID: "{ABC-1}", IncidentName: "Bear Creek" },
          geometry: { x: -104.72, y: 38.82 },
        },
      ],
      perimeters: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              poly_IncidentName: "Bear Creek",
              poly_IRWINID: "{abc-1}",
              poly_GISAcres: 120,
              poly_MapMethod: "IR",
              poly_PolygonDateTime: 1700000000000,
            },
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [-104.73, 38.81],
                  [-104.71, 38.81],
                  [-104.71, 38.83],
                  [-104.73, 38.83],
                  [-104.73, 38.81],
                ],
              ],
            },
          },
        ],
      },
      perimeterDown: false,
      terrainDown: false,
      elev: 6000,
      liveHits: [],
      ...world,
    };
    const server = createServer((req, res) => {
      const url = String(req.url || "");
      if (url.startsWith("/v2/hex/")) {
        state.liveHits.push(Date.now());
        if (state.liveStatus === 429) {
          res.writeHead(429, { "Retry-After": String(state.retryAfter || 30), "Content-Type": "application/json" });
          res.end('{"error":"slow down"}');
          return;
        }
        if (state.liveStatus !== 200) {
          res.writeHead(state.liveStatus);
          res.end("down");
          return;
        }
        const body = JSON.stringify({ now: state.now, ac: state.ac });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(body);
        return;
      }
      if (url.includes("WFIGS_Incident_Locations")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ features: state.fires }));
        return;
      }
      if (url.startsWith("/perim")) {
        if (state.perimeterDown) {
          res.writeHead(503);
          res.end("down");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(state.perimeters));
        return;
      }
      if (url.startsWith("/tfr-wfs")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ type: "FeatureCollection", features: state.tfrs || [] }));
        return;
      }
      if (url.startsWith("/tfr-list")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("[]");
        return;
      }
      if (url.startsWith("/terrain")) {
        if (state.terrainDown) {
          res.writeHead(503);
          res.end("down");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ value: state.elev }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    servers.push(server);
    const feedPort = await listen(server);
    const dataDir = world?.dataDir || mkdtempSync(join(tmpdir(), "atv-rec-"));
    const settings = join(mkdtempSync(join(tmpdir(), "atv-rec-set-")), "local-settings.json");
    writeFileSync(
      settings,
      JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1, editorPass: FAKE_PASS }),
    );
    const port = await freePort();
    const child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        PORT: String(port),
        ATV_SETTINGS_FILE: settings,
        ATV_DATA_DIR: dataDir,
        EDITOR_PASS: FAKE_PASS,
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
        ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
        ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
        ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
        ATV_PERIMETER_URL: `http://127.0.0.1:${feedPort}/perim`,
        ATV_TFR_WFS: `http://127.0.0.1:${feedPort}/tfr-wfs`,
        ATV_TFR_LIST: `http://127.0.0.1:${feedPort}/tfr-list`,
        ATV_TFR_DOWNLOAD: `http://127.0.0.1:${feedPort}/tfr-download/`,
        ATV_TERRAIN_URL: `http://127.0.0.1:${feedPort}/terrain`,
        ATV_RECORDER_SETTINGS: join(ROOT, "server", "recorder-settings.test.json"),
      },
      stdio: "ignore",
    });
    children.push(child);
    await waitFor(async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/health`);
        return r.ok;
      } catch {
        return false;
      }
    });
    return { port, dataDir, state, child, feedPort };
  }

  function ac( partial ) {
    return {
      hex: HEX,
      lat: 39.5,
      lon: -105.0,
      alt_baro: 12000,
      alt_geom: 12100,
      gs: 220,
      track: 90,
      baro_rate: 0,
      seen_pos: 0,
      nic: 8,
      nac_p: 9,
      rc: 75,
      ...partial,
    };
  }

  async function setClock(ctx, ms) {
    ctx.state.now = ms;
  }

  it("records with no page open, skips repeats, and survives restart", async () => {
    const ctx = await boot({});
    ctx.state.ac = [ac({})];
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);
    const first = readPoints(ctx.dataDir).length;
    await new Promise((r) => setTimeout(r, 2200));
    expect(readPoints(ctx.dataDir).length).toBe(first);
    const health = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
    expect(health.recorder.running).toBe(true);
    expect(health.recorder.aircraftSeenToday).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(health)).not.toContain(FAKE_KEY);

    children.pop();
    await new Promise((resolve) => {
      ctx.child.once("exit", () => resolve());
      ctx.child.kill("SIGTERM");
    });
    const ctx2 = await boot({ dataDir: ctx.dataDir });
    ctx2.state.now = ctx.state.now;
    ctx2.state.ac = [ac({})];
    await new Promise((r) => setTimeout(r, 2200));
    expect(readPoints(ctx.dataDir).length).toBe(first);
  }, 30000);

  it("does not save a stale feed or ignore Retry-After", async () => {
    const ctx = await boot({});
    ctx.state.ac = [ac({ lat: 39.51 })];
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);
    const saved = readPoints(ctx.dataDir).length;
    ctx.state.liveStatus = 503;
    await new Promise((r) => setTimeout(r, 2500));
    expect(readPoints(ctx.dataDir).length).toBe(saved);

    const ctx429 = await boot({ liveStatus: 429, retryAfter: 20 });
    await new Promise((r) => setTimeout(r, 3500));
    expect(ctx429.state.liveHits.length).toBe(1);
  }, 30000);

  it("keeps running when the folder cannot be written, and when terrain is down", async () => {
    const blocked = mkdtempSync(join(tmpdir(), "atv-rec-block-"));
    const filePath = join(blocked, "not-a-dir");
    writeFileSync(filePath, "nope");
    const ctx = await boot({ dataDir: filePath });
    ctx.state.ac = [ac({})];
    const health = await waitFor(async () => {
      const body = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
      return body.recorder && body.recorder.error ? body : null;
    });
    expect(health.ok).toBe(true);
    expect(health.recorder.writable).toBe(false);
    const aircraft = await fetch(`http://127.0.0.1:${ctx.port}/api/aircraft`);
    expect(aircraft.status).toBe(200);

    const down = await boot({ terrainDown: true });
    down.state.ac = [ac({ alt_baro: 12000, lat: 39.6 })];
    await waitFor(() => readPoints(down.dataDir).length >= 1);
    const n = readPoints(down.dataDir).length;
    await setClock(down, down.state.now + 2000);
    down.state.ac = [ac({ alt_baro: 12000, lat: 39.61, seen_pos: 0 })];
    await waitFor(() => readPoints(down.dataDir).length > n);
    const healthDown = await fetch(`http://127.0.0.1:${down.port}/api/health`).then((r) => r.json());
    expect(healthDown.recorder.terrainDown).toBe(true);
  }, 30000);

  it("saves ground moves, ignores parked drift, and records signal loss", async () => {
    const ctx = await boot({});
    const t0 = Date.now();
    await setClock(ctx, t0);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.8, lon: -104.7, alt_geom: 6000 })];
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);

    await setClock(ctx, t0 + 15000);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.80004, lon: -104.7, alt_geom: 6000 })];
    await new Promise((r) => setTimeout(r, 2200));
    expect(readPoints(ctx.dataDir).length).toBe(1);

    await setClock(ctx, t0 + 20000);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 4, lat: 38.8002, lon: -104.7, alt_geom: 6000 })];
    await waitFor(() => readPoints(ctx.dataDir).some((p) => p.gs === 4));

    await setClock(ctx, t0 + 35000);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 3, lat: 38.80025, lon: -104.7, alt_geom: 6000 })];
    await waitFor(() => readPoints(ctx.dataDir).filter((p) => Number(p.gs) > 0).length >= 2);

    const beforeLoss = readPoints(ctx.dataDir);
    ctx.state.ac = [];
    await new Promise((r) => setTimeout(r, 2200));
    const afterLoss = readPoints(ctx.dataDir);
    expect(afterLoss.length).toBeGreaterThanOrEqual(beforeLoss.length);
    expect(afterLoss[afterLoss.length - 1].lat).toBe(38.80025);

    await setClock(ctx, t0 + 50000);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.81, lon: -104.71, alt_geom: 6000 })];
    await waitFor(() => readPoints(ctx.dataDir).some((p) => p.reason === "back" && p.lat === 38.81));
  }, 40000);

  it("saves a 60 ft ground shift even if speed is zero", async () => {
    const ctx = await boot({});
    const t0 = Date.now();
    await setClock(ctx, t0);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.8, lon: -104.7 })];
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);
    await setClock(ctx, t0 + 10000);
    // About 60 ft north.
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.800165, lon: -104.7 })];
    await waitFor(() => readPoints(ctx.dataDir).length >= 2);
  }, 20000);

  it("keeps fires, perimeters, holes, updates, and a down perimeter service", async () => {
    const holey = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            poly_IncidentName: "Bear Creek",
            poly_IRWINID: "abc-1",
            poly_GISAcres: 200,
            poly_MapMethod: "IR",
            poly_PolygonDateTime: 1700000001000,
          },
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [-104.74, 38.80],
                  [-104.70, 38.80],
                  [-104.70, 38.84],
                  [-104.74, 38.84],
                  [-104.74, 38.80],
                ],
                [
                  [-104.725, 38.815],
                  [-104.715, 38.815],
                  [-104.715, 38.825],
                  [-104.725, 38.825],
                  [-104.725, 38.815],
                ],
              ],
              [
                [
                  [-104.69, 38.80],
                  [-104.68, 38.80],
                  [-104.68, 38.81],
                  [-104.69, 38.81],
                  [-104.69, 38.80],
                ],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: {
            poly_IncidentName: "No Match",
            poly_IRWINID: "{FFFF}",
            poly_GISAcres: 10,
            poly_MapMethod: "GPS",
            poly_PolygonDateTime: 1700000002000,
          },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-105.0, 39.0],
                [-104.99, 39.0],
                [-104.99, 39.01],
                [-105.0, 39.01],
                [-105.0, 39.0],
              ],
            ],
          },
        },
      ],
    };
    const ctx = await boot({ perimeters: holey });
    await waitFor(() => {
      try {
        return readFileSync(join(ctx.dataDir, "perimeters.jsonl"), "utf8").includes("No Match");
      } catch {
        return false;
      }
    });
    const first = readFileSync(join(ctx.dataDir, "perimeters.jsonl"), "utf8").trim().split("\n");
    expect(first).toHaveLength(1);
    const saved = JSON.parse(first[0]);
    expect(saved.perimeters.some((p) => p.unmatched)).toBe(true);
    expect(saved.perimeters[0].geometry.type).toBe("MultiPolygon");
    expect(saved.perimeters[0].geometry.coordinates[0]).toHaveLength(2);

    ctx.state.fires = [];
    await waitFor(() => {
      const rows = readFileSync(join(ctx.dataDir, "fires.jsonl"), "utf8").trim().split("\n");
      return rows.length >= 2;
    });
    const fireRows = readFileSync(join(ctx.dataDir, "fires.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(fireRows[0].fires.length).toBe(1);
    expect(fireRows[fireRows.length - 1].fires.length).toBe(0);

    ctx.state.perimeters.features[0].properties.poly_PolygonDateTime = 1700000099000;
    await waitFor(() => readFileSync(join(ctx.dataDir, "perimeters.jsonl"), "utf8").trim().split("\n").length >= 2);

    const beforeDown = readFileSync(join(ctx.dataDir, "perimeters.jsonl"), "utf8");
    ctx.state.perimeterDown = true;
    await new Promise((r) => setTimeout(r, 2000));
    expect(readFileSync(join(ctx.dataDir, "perimeters.jsonl"), "utf8")).toBe(beforeDown);
    const health = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
    expect(health.recorder.perimeters.ageSec).toBeGreaterThanOrEqual(0);
    expect(health.recorder.perimeters.count).toBeGreaterThan(0);
  }, 40000);

  it("locks history behind the editor session and cleans old points", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-rec-clean-"));
    const ctx = await boot({ dataDir });
    const denied = await fetch(`http://127.0.0.1:${ctx.port}/api/history?hex=${HEX}`);
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ ok: false, error: "Editor locked, sign in again" });

    const login = await fetch(`http://127.0.0.1:${ctx.port}/api/editor-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: FAKE_PASS }),
    });
    const token = (await login.json()).token;
    ctx.state.ac = [ac({})];
    await waitFor(() => readPoints(dataDir).length >= 1);
    const ok = await fetch(`http://127.0.0.1:${ctx.port}/api/history?hex=${HEX}`, {
      headers: { "X-Editor-Token": token },
    });
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.points.length).toBeGreaterThanOrEqual(1);
    expect(body.points[0].lat).toBe(39.5);

    const old = Date.now() - 9 * 24 * 3600 * 1000;
    writeFileSync(
      join(dataDir, "points", HEX + ".jsonl"),
      JSON.stringify({ hex: HEX, t: old, lat: 1, lon: 2, alt_baro: 1000 }) +
        "\n" +
        readFileSync(join(dataDir, "points", HEX + ".jsonl"), "utf8"),
    );
    // Cleanup runs on the side timer. Force it by waiting for a side tick after restart.
    children.pop();
    await new Promise((resolve) => {
      ctx.child.once("exit", () => resolve());
      ctx.child.kill("SIGTERM");
    });
    const ctx2 = await boot({ dataDir, ac: [] });
    await waitFor(() => readPoints(dataDir).every((p) => p.t !== old));
    void ctx2;
  }, 30000);
});
