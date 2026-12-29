/** Splits a long hex list into groups and joins the answers. */

/** Above the 450 hexes the roster can ask for, and under the 1,000 airplanes.live once documented. */
export const DEFAULT_GROUP = 500;

export function groupLimit(env = process.env) {
  const n = Number(env.ATV_FEED_GROUP);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_GROUP;
}

export function splitHexes(hexes, limit) {
  const out = [];
  for (let i = 0; i < hexes.length; i += limit) out.push(hexes.slice(i, i + limit));
  return out.length ? out : [[]];
}

const ms = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v) < 1e12 ? Number(v) * 1000 : Number(v));
const ageOf = (rec) => Number(rec.seen_pos ?? rec.seen ?? 0) || 0;

/**
 * Ask for each group in turn. `wait` runs between groups. Hexes in a failed
 * group are listed in `staleHexes`, and their last answers are carried over
 * marked stale. Throws only when every group fails.
 */
export async function fetchGroups(hexes, limit, ask, { wait = async () => {}, previous = null, now = Date.now, maxAgeMs = 900000 } = {}) {
  const groups = splitHexes(hexes, limit);
  if (groups.length === 1) return ask(groups[0]);
  const good = [];
  const failed = [];
  let error = null;
  for (let i = 0; i < groups.length; i++) {
    if (error?.status === 429) {
      failed.push(...groups[i]);
      continue;
    }
    if (i) await wait();
    try {
      const body = await ask(groups[i]);
      good.push({ body, at: ms(body.now) ?? now() });
    } catch (e) {
      error = e;
      failed.push(...groups[i]);
    }
  }
  if (!good.length) throw error;
  const at = Math.max(...good.map((g) => g.at));
  const shift = (rec, from) => {
    const age = ageOf(rec) + Math.max(0, at - from) / 1000;
    return { ...rec, seen_pos: age, ...(rec.seen != null ? { seen: Number(rec.seen) + Math.max(0, at - from) / 1000 } : {}) };
  };
  const ac = good.flatMap((g) => g.body.ac.map((rec) => shift(rec, g.at)));
  const out = { ...good[0].body, now: at, ac };
  if (failed.length) {
    const lost = new Set(failed);
    const before = ms(previous?.now) ?? at;
    for (const rec of previous?.ac || []) {
      if (!lost.has(String(rec.hex || "").toLowerCase())) continue;
      const held = shift(rec, before);
      if (held.seen_pos * 1000 < maxAgeMs) ac.push({ ...held, stale: true });
    }
    out.staleHexes = failed;
    out.groupError = String(error?.message || "failed");
  }
  return out;
}
