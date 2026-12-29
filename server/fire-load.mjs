/** Load check for fire answers: 14 days, 6 legs a day, 2,000 fires, 60 TFRs, 300 perimeters. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { PNG } from "pngjs";
import { at, fire, fly, GROUND, recorded, run, tfr } from "./fire-fixtures.mjs";
import { encodePoint, pacificDay } from "./recorder.mjs";
import { startTestServer } from "./test-server.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const HEX = "a5cd6c", DAY = 86400000;
const dir = mkdtempSync(join(tmpdir(), "atv-fire-load-"));
const now = Date.now();
const first = now - 16 * DAY;

const png = new PNG({ width: 256, height: 256 });
const e = Math.round(GROUND / 3.28084) + 32768;
for (let i = 0; i < png.data.length; i += 4) png.data.set([e >> 8, e & 255, (i >> 2) % 200, 255], i);
const tile = PNG.sync.write(png);
const feed = createServer((req, res) => {
  if (req.url.startsWith("/t/")) { res.writeHead(200, { "content-type": "image/png" }); return res.end(tile); }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ now: Date.now(), ac: [] }));
});
await new Promise((r) => feed.listen(0, "127.0.0.1", r));
const port0 = feed.address().port;

const ring = (x, y, r, o) => ({ type: "Polygon", coordinates: [Array.from({ length: 201 }, (_, i) => { const a = ((i % 200) / 200) * 2 * Math.PI, q = r * (1 + 0.1 * Math.sin(i)); const p = at(x + q * Math.cos(a), y + q * Math.sin(a), o); return [p.lon, p.lat]; })] });
const spot = (i) => (i < 6 ? at((i % 3) * 12 - 6, Math.floor(i / 3) * 14 - 7) : { lat: 32 + (i % 50) * 0.3, lon: -122 + Math.floor(i / 50) * 0.5 + 8 });
const fires = Array.from({ length: 2000 }, (_, i) => ({ ...fire("Fire" + i, 0, 0, { disc: first }, spot(i)), t: first }));
const tfrs = Array.from({ length: 60 }, (_, i) => ({ ...tfr({ id: "6/" + (1000 + i), o: spot(i < 2 ? i : 100 + i * 20) }), t: first }));
const peris = Array.from({ length: 300 }, (_, i) => ({ id: "fire" + i, t: first, op: "upsert", data: { name: "Fire" + i, irwin: "fire" + i, mappedAt: first, geometry: ring(0, 0, 1, spot(i)) } }));
for (const [kind, rows] of [["fires", fires], ["tfrs", tfrs], ["perimeters", peris]]) {
  const d = join(dir, "archives", kind);
  mkdirSync(d, { recursive: true });
  const day = pacificDay(first);
  writeFileSync(join(d, day + ".jsonl.gz"), gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n"));
  writeFileSync(join(d, day + ".snap.gz"), gzipSync(JSON.stringify(rows)));
  writeFileSync(join(d, "through.json"), JSON.stringify({ t: now - 8 * DAY }));
  writeFileSync(join(dir, kind + ".jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
}
mkdirSync(join(dir, "points", HEX), { recursive: true });
const days = {};
const startDay = new Date(now - DAY).toISOString().slice(0, 10);
for (let d = 0; d < 14; d++) {
  for (let l = 0; l < 6; l++) {
    const t0 = Date.parse(startDay + "T14:00:00Z") - d * DAY + l * 5400000;
    const leg = fly(run(200), { o: spot(l), t0, step: 5000 });
    const pts = recorded(leg, HEX);
    pts.unshift({ ...pts[0], t: t0 - 60000, alt_baro: "ground", alt_geom: null, gs: 0 });
    for (const p of pts) (days[pacificDay(p.t)] ||= []).push(encodePoint(p));
  }
}
for (const [d, rows] of Object.entries(days)) writeFileSync(join(dir, "points", HEX, d + ".pts.gz"), gzipSync(rows.join("\n") + "\n"));

const { child, port } = await startTestServer({ cwd: ROOT, env: { ...process.env, ATV_PROD: "1", ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake", ATV_SETTINGS_FILE: "/nonexistent", ATV_DATA_DIR: dir, ATV_TERRAIN_URL: `http://127.0.0.1:${port0}/t`, ATV_ADSB_FI: `http://127.0.0.1:${port0}/fi/`, ATV_ADSB_LOL: `http://127.0.0.1:${port0}/lol/` } });
try {
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(base + "/api/app-auth", { method: "POST", headers: { "content-type": "application/json" }, body: '{"password":"fake"}' });
  const headers = { cookie: login.headers.get("set-cookie").split(";")[0] };
  const timed = async (path) => { const t = performance.now(); const body = await (await fetch(base + path, { headers })).json(); return { ms: performance.now() - t, body }; };
  const rss = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, "utf8"))[1]) / 1024;
  const url = `/api/legs?hex=${HEX}&days=14&start=${startDay}`;
  await timed("/api/aircraft");
  const cold = await timed(url);
  let peak = rss(), worstPoll = 0, worstHist = 0, done = false;
  const t = performance.now();
  const poller = (async () => { while (!done) { worstPoll = Math.max(worstPoll, (await timed("/api/aircraft")).ms); peak = Math.max(peak, rss()); await new Promise((r) => setTimeout(r, 100)); } })();
  let items;
  for (;;) {
    const r = await timed(url);
    worstHist = Math.max(worstHist, r.ms);
    items = r.body.days.flatMap((d) => d.items).filter((i) => i.kind === "leg");
    if (!items.some((i) => i.fire === "checking") || performance.now() - t > 120000) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  done = true;
  await poller;
  const checking = cold.body.days.flatMap((d) => d.items).filter((i) => i.fire === "checking").length;
  console.log(JSON.stringify({ legs: items.length, checkingAtFirst: checking, answered: items.filter((i) => i.fire?.items).length, firstOpenMs: Math.round(cold.ms), worstHistWhileLoadingMs: Math.round(worstHist), worstPollMs: Math.round(worstPoll), peakMb: Math.round(peak), backgroundSec: +((performance.now() - t) / 1000).toFixed(1) }));
} finally {
  child.kill();
  feed.close();
  rmSync(dir, { recursive: true, force: true });
}
