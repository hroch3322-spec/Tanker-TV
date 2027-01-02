/** Works out fire answers for finished legs in the background and saves them. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildWorld, judgeLeg, planLeg, workRole } from "./fire-work.mjs";
import { fillAltitudes, heightAboveGround } from "./heights.mjs";
import { buildDayItems, farFromFields, fieldNear, legShip, rulesVersion } from "./legs.mjs";
import { groundElevations } from "./terrain.mjs";

const DAY = 86400000;
const KINDS = ["fires", "tfrs", "perimeters"];
const breathe = () => new Promise((r) => setImmediate(r));

export function createFireHistory({ recorder, dataDir, settings, nowMs = Date.now, elevations = (pts) => groundElevations(dataDir, pts) }) {
  const cfg = settings;
  const version = rulesVersion(cfg);
  const memo = new Map();
  const queue = [];
  const queued = new Set();
  const timelines = [];
  let running = null;

  const fileOf = (hex, start) => join(dataDir, "legs", hex, "fire", start + ".json");
  const keyOf = (hex, item, role) => `${version}|${hex}|${item.start}|${item.end}|${role}`;

  function remember(key, value) {
    memo.delete(key);
    memo.set(key, value);
    while (memo.size > cfg.fireMemoKeep) memo.delete(memo.keys().next().value);
  }

  function lookup(hex, item, role) {
    const key = keyOf(hex, item, role);
    const hit = memo.get(key);
    if (hit && (!hit.until || hit.until > nowMs())) return hit;
    const file = fileOf(hex, item.start);
    if (existsSync(file)) {
      try {
        const saved = JSON.parse(readFileSync(file, "utf8"));
        if (saved.key === key) {
          remember(key, saved);
          return saved;
        }
      } catch {
        // Worked out again.
      }
    }
    return null;
  }

  function save(hex, item, key, answer) {
    const value = { key, answer };
    if (answer?.retry) {
      remember(key, { ...value, until: nowMs() + cfg.fireRetryMs });
      return;
    }
    remember(key, value);
    try {
      const file = fileOf(hex, item.start);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + ".tmp", JSON.stringify(value));
      renameSync(file + ".tmp", file);
    } catch {
      // Kept in memory only.
    }
  }

  /** One replayable timeline serves every leg inside its span. */
  async function worldAt(from, to) {
    let line = timelines.find((l) => from >= l.from && to <= l.to && (l.fresh > nowMs() || l.to < nowMs() - DAY));
    if (!line) {
      const end = Math.min(nowMs(), to + 2 * DAY);
      line = { from: from - DAY, to: end, fresh: nowMs() + cfg.fireRetryMs, rows: {}, incomplete: false };
      for (const kind of KINDS) {
        await breathe();
        const got = recorder.eventsThrough(kind, end);
        line.rows[kind] = got.rows;
        if (got.incomplete) line.incomplete = true;
      }
      timelines.unshift(line);
      timelines.length = Math.min(timelines.length, cfg.fireTimelineKeep);
    }
    const snap = {};
    for (const kind of KINDS) {
      const active = new Map();
      for (const ev of line.rows[kind]) {
        if (ev.t > to) break;
        if (ev.op === "remove") active.delete(ev.id);
        else if (ev.op === "upsert") active.set(ev.id, ev);
      }
      snap[kind] = [...active.values()];
    }
    await breathe();
    return { world: buildWorld(snap, to, cfg), incomplete: line.incomplete };
  }

  async function judge(raw, item, role) {
    const { world, incomplete } = await worldAt(item.start, item.end);
    const cells = new Map();
    const cell = (p) => p.lat.toFixed(2) + "," + p.lon.toFixed(2);
    const usCells = new Map();
    const leg = {
      points: raw.pts.map((p, i) => ({ ...p, ground: raw.ground ? !!raw.ground[i] : p.alt_baro === "ground" })),
      origin: raw.origin,
      landed: raw.landed,
      landedAt: raw.landed ? fieldNear(raw.landed.lat, raw.landed.lon, cfg.baseNearNm ?? 3)?.item.c || null : null,
      zone: item.zone,
      inUS(p) {
        const c = p.lat.toFixed(1) + "," + p.lon.toFixed(1);
        if (!usCells.has(c)) usCells.set(c, !farFromFields(p));
        return usCells.get(c);
      },
    };
    const plan = planLeg(leg, world, role, cfg);
    if (!plan) return incomplete ? { items: [], retry: true } : null;
    await breathe();
    const alts = fillAltitudes(leg.points);
    const picked = plan.sample.map((i) => ({ ...leg.points[i], altFt: alts[i], baroFt: typeof leg.points[i].alt_baro === "number" ? leg.points[i].alt_baro : null }));
    for (const p of picked) {
      const c = cell(p);
      if (!cells.has(c)) cells.set(c, fieldNear(p.lat, p.lon, cfg.firePatternNm));
      const f = cells.get(c);
      if (f) p.field = f;
    }
    const fields = [...new Set(picked.filter((p) => p.field && p.field.item.el == null).map((p) => p.field.item))];
    const got = await elevations([...picked, ...fields.map((f) => ({ lat: f.la, lon: f.lo }))]);
    const fieldEl = new Map(fields.map((f, i) => [f, got.feet[picked.length + i]]));
    picked.forEach((p, i) => {
      p.groundFt = got.feet[i] ?? null;
      p.heightFt = heightAboveGround(p.altFt, p.groundFt, false);
      if (p.field) {
        p.fieldNm = p.field.d;
        p.fieldFt = p.field.item.el ?? fieldEl.get(p.field.item) ?? null;
      }
      delete p.field;
    });
    await breathe();
    const answer = judgeLeg(leg, plan, picked, role, cfg);
    return incomplete ? { items: answer?.items || [], retry: true } : answer;
  }

  async function work(job) {
    const raws = new Map();
    const from = Math.min(...job.items.map((i) => i.start)) - DAY;
    const to = Math.max(...job.items.map((i) => i.end)) + DAY;
    const pts = recorder.readHistory(job.hex, from, to);
    const earlier = recorder.lastPointBefore(job.hex, from);
    await breathe();
    buildDayItems(earlier ? [earlier, ...pts] : pts, cfg, job.hex, (raw) => raws.set(raw.start, raw));
    for (const item of job.items) {
      const key = keyOf(job.hex, item, job.role);
      try {
        const raw = raws.get(item.start);
        const answer = raw ? await judge(raw, item, job.role) : { items: [], retry: true };
        save(job.hex, item, key, answer);
      } catch {
        save(job.hex, item, key, { items: [], retry: true });
      }
      queued.delete(key);
      await breathe();
    }
  }

  function pump() {
    if (running || !queue.length) return;
    running = (async () => {
      await breathe();
      while (queue.length) {
        const job = queue.shift();
        try {
          await work(job);
        } catch {
          for (const item of job.items) {
            const key = keyOf(job.hex, item, job.role);
            save(job.hex, item, key, { items: [], retry: true });
            queued.delete(key);
          }
        }
      }
      running = null;
    })();
  }

  /** Answers for legs without waiting. Unfinished ones come back as "checking". */
  function answers(hex, items, { full = false } = {}) {
    const out = new Map();
    const role = workRole(legShip(hex));
    if (!role || !recorder.hasEvents()) return out;
    const todo = [];
    for (const item of items) {
      if (item.kind !== "leg") continue;
      if (item.open && nowMs() - item.end < cfg.fireSettleMs) continue;
      const hit = lookup(hex, item, role);
      if (hit) {
        const list = hit.answer?.items || [];
        if (list.length) out.set(item.start, { items: full ? list : list.map(({ kind, text, names }) => ({ kind, text, names })) });
        continue;
      }
      out.set(item.start, "checking");
      const key = keyOf(hex, item, role);
      if (!queued.has(key)) {
        queued.add(key);
        todo.push(item);
      }
    }
    if (todo.length) {
      const job = { hex, role, items: todo };
      if (full) queue.unshift(job);
      else queue.push(job);
      pump();
    }
    return out;
  }

  return { answers, idle: async () => { while (running) await running; } };
}
