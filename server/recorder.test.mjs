import "./test-fetch.mjs";
import { startTestServer } from "./test-server.mjs";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { decodePoint, distToGeometryNm, pacificDay, recorderEnabled, replayActive, simplifyGeometry } from "./recorder.mjs";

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
  return new Promise((resolve) => {
    server.close(() => resolve());
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
  });
}

function readPoints(dir, hex = HEX) {
  const folder = join(dir, "points", hex);
  if (!existsSync(folder)) return [];
  const out = [];
  for (const name of readdirSync(folder).sort()) {
    if (!name.endsWith(".pts") && !name.endsWith(".pts.gz")) continue;
    const file = join(folder, name);
    let text = readFileSync(file);
    if (name.endsWith(".gz")) text = gunzipSync(text);
    for (const line of text.toString("utf8").split("\n")) {
      const point = decodePoint(line, hex);
      if (point) out.push(point);
    }
  }
  return out;
}

function readEvents(dir, name) {
  try {
    return readFileSync(join(dir, name), "utf8")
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
      [-104.7, 38.8],
      [-104.69, 38.8],
      [-104.68, 38.8],
      [-104.68, 38.81],
      [-104.7, 38.81],
      [-104.7, 38.8],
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

describe("recorder off by default", () => {
  it("turns recording on only in the live Render file", () => {
    const yaml = readFileSync(join(ROOT, "render.yaml"), "utf8");
    expect(yaml).toMatch(/key: ATV_RECORDER\n\s+value: "1"/);
    expect(recorderEnabled({})).toBe(false);
    expect(recorderEnabled({ ATV_RECORDER: "0" })).toBe(false);
    expect(recorderEnabled({ ATV_RECORDER: "1" })).toBe(true);
  });

  it("says off and makes no background feed request", async () => {
    let hits = 0;
    const feed = createServer((req, res) => {
      if (req.headers["user-agent"] !== "cursor-port-probe") hits += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"now":1,"ac":[]}');
    });
    const feedPort = await listen(feed);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-off-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 }));
    const { child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        ATV_SETTINGS_FILE: settings,
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
        ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
        ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
        ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
        ATV_DATA_DIR: mkdtempSync(join(tmpdir(), "atv-off-data-")),
      },
    });
    try {
      await waitFor(async () => {
        try {
          return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok;
        } catch {
          return false;
        }
      });
      await new Promise((r) => setTimeout(r, 1500));
      const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
      expect(health.recorder.status).toBe("off");
      expect(health.recorder.enabled).toBe(false);
      expect(health.recorder.running).toBe(false);
      expect(hits).toBe(0);
    } finally {
      child.kill("SIGTERM");
      await closeServer(feed);
    }
  }, 20000);
});

describe("recorder server", () => {
  const children = [];
  const servers = [];
  const clockTimers = [];

  afterEach(async () => {
    while (clockTimers.length) clearInterval(clockTimers.pop());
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
      now: world?.now || Date.now(),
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
      perimeterHits: [],
      hangSide: false,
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
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ now: state.now, ac: state.ac }));
        return;
      }
      if (url.includes("WFIGS_Incident_Locations")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ features: state.fires }));
        return;
      }
      if (url.startsWith("/perim")) {
        state.perimeterHits.push(Date.now());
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
      res.writeHead(404);
      res.end();
    });
    servers.push(server);
    const feedPort = await listen(server);
    let sidePort = feedPort;
    if (world?.hangSide) {
      const side = createServer(() => {
        // Leave fire, TFR, and perimeter requests unanswered.
      });
      servers.push(side);
      sidePort = await listen(side);
    }
    const dataDir = world?.dataDir || mkdtempSync(join(tmpdir(), "atv-rec-"));
    const settings = join(mkdtempSync(join(tmpdir(), "atv-rec-set-")), "local-settings.json");
    writeFileSync(
      settings,
      JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: world?.pollSeconds || 1, editorPass: FAKE_PASS }),
    );
    const clockFile = join(mkdtempSync(join(tmpdir(), "atv-rec-clock-")), "clock.txt");
    writeFileSync(clockFile, String(state.now));
    const { child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        ATV_RECORDER: "1",
        ATV_SETTINGS_FILE: settings,
        ATV_CLOCK_FILE: clockFile,
        ATV_DATA_DIR: dataDir,
        EDITOR_PASS: FAKE_PASS,
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
        ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
        ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
        ATV_FIRE_BASE: `http://127.0.0.1:${sidePort}/`,
        ATV_PERIMETER_URL: `http://127.0.0.1:${sidePort}/perim`,
        ATV_TFR_WFS: `http://127.0.0.1:${sidePort}/tfr-wfs`,
        ATV_TFR_LIST: `http://127.0.0.1:${sidePort}/tfr-list`,
        ATV_TFR_DOWNLOAD: `http://127.0.0.1:${sidePort}/tfr-download/`,
        ATV_RECORDER_SETTINGS: world?.recorderSettings || join(ROOT, "server", "recorder-settings.test.json"),
      },
    });
    children.push(child);
    await waitFor(async () => {
      try {
        return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok;
      } catch {
        return false;
      }
    });
    const clock = { port, dataDir, state, child, feedPort, clockFile, clockBase: state.now, clockReal: Date.now() };
    clock.timer = setInterval(() => {
      state.now = clock.clockBase + (Date.now() - clock.clockReal);
      writeClock(clockFile, state.now);
    }, 100);
    clockTimers.push(clock.timer);
    return clock;
  }

  // Replace the file in one step so the server never reads it half written.
  function writeClock(file, ms) {
    writeFileSync(file + ".tmp", String(ms));
    renameSync(file + ".tmp", file);
  }

  async function setClock(ctx, ms, aircraft) {
    if (aircraft) ctx.state.ac = aircraft;
    ctx.state.now = ms;
    ctx.clockBase = ms;
    ctx.clockReal = Date.now();
    writeClock(ctx.clockFile, ms);
  }

  /** Wait at least `ms`, and until the recorder has taken in two good polls of this aircraft. */
  async function waitForGoodPolls(ctx, since, ms) {
    const started = Date.now();
    const observed = async () => {
      const body = await fetch(`http://127.0.0.1:${ctx.port}/api/last-seen`).then((r) => r.json());
      return body.rows.find((row) => row.hex === HEX)?.t || 0;
    };
    const first = await waitFor(async () => {
      const t = await observed();
      return t >= since ? t : 0;
    });
    await waitFor(async () => (await observed()) > first);
    const left = ms - (Date.now() - started);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
    const health = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
    expect(health.aircraft.lastError).toBeFalsy();
    expect(health.aircraft.source).toBe("api.airplanes.live");
    expect(health.aircraft.count).toBe(1);
    expect(health.recorder.futureSkipped).toBe(0);
    expect(health.recorder.error).toBeFalsy();
  }

  function ac(partial) {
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

  it("records with no page open, skips a held repeat, and survives restart", async () => {
    const ctx = await boot({});
    ctx.state.ac = [ac({})];
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);
    const first = readPoints(ctx.dataDir).length;
    await setClock(ctx, ctx.state.now + 1000);
    ctx.state.ac = [ac({ seen_pos: 1 })];
    await new Promise((r) => setTimeout(r, 2200));
    expect(readPoints(ctx.dataDir).length).toBe(first);
    const health = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
    expect(health.recorder.status).toBe("on");
    expect(health.recorder.aircraftSeenToday).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(health)).not.toContain(FAKE_KEY);
    expect(health.recorder.terrainDown).toBeUndefined();

    children.pop();
    await new Promise((resolve) => {
      ctx.child.once("exit", () => resolve());
      ctx.child.kill("SIGTERM");
    });
    const ctx2 = await boot({ dataDir: ctx.dataDir, now: ctx.state.now });
    ctx2.state.ac = [ac({})];
    await new Promise((r) => setTimeout(r, 2200));
    const after = readPoints(ctx.dataDir);
    expect(after.length).toBeGreaterThanOrEqual(first);
    expect(after[0].lat).toBe(39.5);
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

  it("keeps the app up when the folder cannot be written, then recovers", async () => {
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
    expect(health.recorder.errorSince).toBeTruthy();
    const aircraft = await fetch(`http://127.0.0.1:${ctx.port}/api/aircraft`);
    expect(aircraft.status).toBe(200);
  }, 30000);

  it("saves every new airborne point, ground moves, and a parked 5-minute point", async () => {
    const ctx = await boot({});
    const t0 = Date.now();
    await setClock(ctx, t0, [ac({ lat: 39.5 })]);
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);
    await setClock(ctx, t0 + 5000, [ac({ lat: 39.51 })]);
    await waitFor(() => readPoints(ctx.dataDir).length >= 2);

    await setClock(ctx, t0 + 10000, [ac({ alt_baro: "ground", gs: 0, lat: 38.8, lon: -104.7, alt_geom: 6000 })]);
    await waitFor(() => readPoints(ctx.dataDir).some((p) => p.alt_baro === "ground"));

    await setClock(ctx, t0 + 25000, [ac({ alt_baro: "ground", gs: 0, lat: 38.80004, lon: -104.7, alt_geom: 6000 })]);
    await waitForGoodPolls(ctx, t0 + 25000, 2200);
    const parked = readPoints(ctx.dataDir).filter((p) => p.alt_baro === "ground");
    expect(parked).toHaveLength(1);

    await setClock(ctx, t0 + 30000, [ac({ alt_baro: "ground", gs: 4, lat: 38.8002, lon: -104.7, alt_geom: 6000 })]);
    await waitFor(() => readPoints(ctx.dataDir).some((p) => p.gs === 4));

    await setClock(ctx, t0 + 45000, [ac({ alt_baro: "ground", gs: 0, lat: 38.8002, lon: -104.7, alt_geom: 6000 })]);
    await waitForGoodPolls(ctx, t0 + 45000, 2200);

    await setClock(ctx, t0 + 45000 + 300000, [ac({ alt_baro: "ground", gs: 0, lat: 38.8002, lon: -104.7, alt_geom: 6000 })]);
    await waitFor(() => readPoints(ctx.dataDir).some((p) => p.lat === 38.8002 && p.gs === 0 && p.t >= t0 + 45000 + 300000));
  }, 40000);

  it("saves a 60 ft ground shift even if speed is zero", async () => {
    const ctx = await boot({});
    const t0 = Date.now();
    await setClock(ctx, t0);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.8, lon: -104.7 })];
    await waitFor(() => readPoints(ctx.dataDir).length >= 1);
    await setClock(ctx, t0 + 10000);
    ctx.state.ac = [ac({ alt_baro: "ground", gs: 0, lat: 38.800165, lon: -104.7 })];
    await waitFor(() => readPoints(ctx.dataDir).length >= 2);
  }, 20000);

  it("keeps one record per fire or perimeter change, including holes and removals", async () => {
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
                  [-104.74, 38.8],
                  [-104.7, 38.8],
                  [-104.7, 38.84],
                  [-104.74, 38.84],
                  [-104.74, 38.8],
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
                  [-104.69, 38.8],
                  [-104.68, 38.8],
                  [-104.68, 38.81],
                  [-104.69, 38.81],
                  [-104.69, 38.8],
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
    // A long retry wait, so several aircraft polls fit inside it on a slow machine.
    const recorderSettings = join(mkdtempSync(join(tmpdir(), "atv-rec-perim-")), "settings.json");
    writeFileSync(recorderSettings, JSON.stringify({ ...JSON.parse(readFileSync(join(ROOT, "server", "recorder-settings.test.json"), "utf8")), perimeterRetryMs: 600000 }));
    const ctx = await boot({ perimeters: holey, recorderSettings });
    await waitFor(() => readEvents(ctx.dataDir, "perimeters.jsonl").length >= 2);
    const peri = readEvents(ctx.dataDir, "perimeters.jsonl");
    expect(peri.every((row) => row.op === "upsert" && row.data)).toBe(true);
    expect(peri.some((row) => row.data.unmatched)).toBe(true);
    expect(peri.find((row) => row.id === "abc-1").data.geometry.type).toBe("MultiPolygon");
    expect(replayActive(peri, Date.now() + 1000).length).toBe(2);

    ctx.state.fires = [];
    await waitFor(() => readEvents(ctx.dataDir, "fires.jsonl").some((row) => row.op === "remove"));
    expect(replayActive(readEvents(ctx.dataDir, "fires.jsonl"), Date.now() + 1000)).toEqual([]);

    const before = readEvents(ctx.dataDir, "perimeters.jsonl").length;
    ctx.state.perimeters.features[0].properties.poly_PolygonDateTime = 1700000099000;
    await waitFor(() => readEvents(ctx.dataDir, "perimeters.jsonl").length > before);
    expect(readEvents(ctx.dataDir, "perimeters.jsonl").length).toBe(before + 1);

    const hitsBefore = ctx.state.perimeterHits.length;
    ctx.state.perimeterDown = true;
    await waitFor(async () => {
      if (ctx.state.perimeterHits.length <= hitsBefore) return false;
      const body = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
      return !!body.recorder.perimeters.lastError;
    }, 25000);
    const hitsAfterFail = ctx.state.perimeterHits.length;
    expect(hitsAfterFail).toBeGreaterThan(hitsBefore);
    const pollsAtFail = ctx.state.liveHits.length;
    const failedAt = Date.now();
    // Three polls span well over the normal 1 second perimeter interval.
    await waitFor(() => ctx.state.liveHits.length >= pollsAtFail + 3 && Date.now() - failedAt >= 2500, 25000);
    expect(ctx.state.perimeterHits.length).toBe(hitsAfterFail);
    const health = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
    expect(health.recorder.perimeters.count).toBeGreaterThan(0);
  }, 40000);

  it("locks history, ignores a torn last line, and deletes old day files", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-rec-clean-"));
    const oldDay = pacificDay(Date.now() - 10 * 24 * 3600 * 1000);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    writeFileSync(join(dataDir, "points", HEX, oldDay + ".pts"), "1,1,2,1000,,,,,,,,\n");
    const today = pacificDay(Date.now());
    writeFileSync(join(dataDir, "points", HEX, today + ".pts"), "2,39.5,-105,12000,,,,,,,\nHALF");
    const ctx = await boot({ dataDir });
    ctx.state.ac = [ac({ lat: 39.52 })];
    await waitFor(() => readPoints(dataDir).some((p) => p.lat === 39.52));
    const ok = await fetch(`http://127.0.0.1:${ctx.port}/api/history?hex=${HEX}&from=${Date.now() - 86400000}&to=${Date.now() + 1000}`);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.points.some((p) => p.lat === 39.52)).toBe(true);
    await waitFor(() => !existsSync(join(dataDir, "points", HEX, oldDay + ".pts")));
    const todayText = readFileSync(join(dataDir, "points", HEX, today + ".pts"), "utf8");
    expect(todayText.includes("HALF")).toBe(false);
    expect(todayText.endsWith("\n")).toBe(true);
  }, 30000);

  it("keeps polling on schedule when fire, TFR, and perimeter services hang", async () => {
    const ctx = await boot({ hangSide: true, pollSeconds: 2 });
    ctx.state.ac = [ac({ lat: 39.4 })];
    await waitFor(() => ctx.state.liveHits.length >= 1);
    const start = Date.now();
    await new Promise((r) => setTimeout(r, 7000));
    const hits = ctx.state.liveHits.filter((t) => t >= start);
    const gaps = [];
    for (let i = 1; i < hits.length; i++) gaps.push(hits[i] - hits[i - 1]);
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(2600);
  }, 20000);
});
