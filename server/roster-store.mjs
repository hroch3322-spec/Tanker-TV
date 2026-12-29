import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { contractLogText, baseError, baseValueText, cleanBase, cleanName, cleanTail, daysOffLogText, importKind, jettisonFarError, kindWord, planImport, tailError } from "../src/lib/roster-rules.mjs";

const refuse = (status, error, extra = {}) => ({ error: { status, body: { ok: false, error, ...extra } } });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const DAY_MS = 86400000;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function denverDay(ms) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

function writeAtomic(file, body) {
  const dir = join(file, "..");
  mkdirSync(dir, { recursive: true });
  const tmp = file + ".tmp";
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, body);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, file);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function validOverlay(saved) {
  return saved && typeof saved === "object" && Number.isFinite(saved.rev) && saved.fleet && typeof saved.fleet === "object" && saved.bases && typeof saved.bases === "object" && (saved.log == null || Array.isArray(saved.log));
}

export function createRosterStore(opts) {
  const dataDir = opts.dataDir;
  const bundledFleet = opts.fleet;
  const bundledBases = opts.bases;
  const nowMs = opts.nowMs || Date.now;
  const root = join(dataDir, "roster");
  const currentFile = join(root, "current.json");
  const logFile = join(root, "log.json");
  const dailyDir = join(root, "daily");
  const savingOffFile = join(root, "saving-off");

  let overlay = { rev: 0, fleet: {}, bases: {} };
  let log = [];
  let saving = true;
  let warning = "";
  let chain = Promise.resolve();

  function resolved() {
    const fleet = new Map(bundledFleet.map((row) => [row.id, clone(row)]));
    const bases = new Map(bundledBases.map((row) => [row.c, clone(row)]));
    for (const [id, row] of Object.entries(overlay.fleet)) {
      if (!row || (row.record == null && !row.follow)) fleet.delete(id);
      else if (!row.follow) fleet.set(row.record.id || id, clone(row.record));
    }
    for (const [code, row] of Object.entries(overlay.bases)) {
      if (!row || (row.record == null && !row.follow)) bases.delete(code);
      else if (!row.follow) bases.set(row.record.c || code, clone(row.record));
    }
    const versions = { fleet: {}, bases: {} };
    for (const [id, row] of Object.entries(overlay.fleet)) versions.fleet[id] = row.v || 0;
    for (const [code, row] of Object.entries(overlay.bases)) versions.bases[code] = row.v || 0;
    return { rev: overlay.rev, fleet: [...fleet.values()], bases: [...bases.values()], versions };
  }

  function persist(nextOverlay, nextLog) {
    mkdirSync(root, { recursive: true });
    const logCutoff = nowMs() - 365 * DAY_MS;
    const kept = nextLog.filter((row) => row.at >= logCutoff);
    writeAtomic(currentFile, JSON.stringify({ ...nextOverlay, log: kept }));
    try {
      mkdirSync(dailyDir, { recursive: true });
      const day = denverDay(nowMs());
      writeAtomic(join(dailyDir, day + ".json"), JSON.stringify({ ...nextOverlay, log: kept }));
      const cutoff = denverDay(nowMs() - 30 * DAY_MS);
      for (const name of readdirSync(dailyDir)) {
        if (name.slice(0, 10) < cutoff) rmSync(join(dailyDir, name), { force: true });
      }
    } catch {
      // A failed daily copy does not undo the save.
    }
    return kept;
  }

  function holdSavingOff(message) {
    saving = false;
    warning = message;
    try {
      mkdirSync(root, { recursive: true });
      writeAtomic(savingOffFile, message);
    } catch {
      // The warning still shows even if the marker cannot be written.
    }
  }

  function loadDaily() {
    if (!existsSync(dailyDir)) return null;
    const names = readdirSync(dailyDir).filter((name) => name.endsWith(".json")).sort().reverse();
    for (const name of names) {
      try {
        const saved = readJson(join(dailyDir, name));
        if (validOverlay(saved)) return saved;
      } catch {
        // Try an older daily copy.
      }
    }
    return null;
  }

  function load() {
    try {
      mkdirSync(root, { recursive: true });
    } catch {
      saving = false;
      warning = "The roster folder cannot be written. Saving is off.";
      return;
    }
    if (existsSync(savingOffFile)) {
      saving = false;
      try {
        warning = readFileSync(savingOffFile, "utf8") || "Saving is off.";
      } catch {
        warning = "Saving is off.";
      }
    }
    if (existsSync(logFile)) {
      try {
        const saved = readJson(logFile);
        if (!Array.isArray(saved)) throw new Error("damaged");
        log = saved;
      } catch {
        const aside = logFile + ".bad-" + nowMs();
        try {
          renameSync(logFile, aside);
        } catch {
          // Leave the damaged log if it cannot be set aside.
        }
        warning = warning || "The change log was damaged and was set aside.";
      }
    }
    if (!existsSync(currentFile)) return;
    try {
      const saved = readJson(currentFile);
      if (!validOverlay(saved)) throw new Error("damaged");
      overlay = { rev: saved.rev, fleet: saved.fleet, bases: saved.bases };
      if (Array.isArray(saved.log)) log = saved.log;
    } catch {
      const aside = currentFile + ".bad-" + nowMs();
      try {
        renameSync(currentFile, aside);
      } catch {
        // Leave the damaged file if it cannot be set aside.
      }
      const daily = loadDaily();
      if (daily) {
        overlay = daily;
        warning = "The saved roster was damaged. The newest daily copy is in use.";
        try {
          writeAtomic(currentFile, JSON.stringify(overlay));
        } catch {
        holdSavingOff("The saved roster was damaged, and the daily copy could not be saved. Saving is off.");
        }
      } else {
        overlay = { rev: 0, fleet: {}, bases: {} };
        holdSavingOff("The saved roster was damaged and no good copy was found. Saving is off. The original roster is in use.");
      }
    }
  }

  function enqueue(fn) {
    const run = chain.then(fn, fn);
    chain = run.then(() => undefined, () => undefined);
    return run;
  }

  function currentVersion(kind, key) {
    const bag = kind === "base" ? overlay.bases : overlay.fleet;
    return bag[key]?.v || 0;
  }

  function recordOf(kind, key) {
    const now = resolved();
    if (kind === "base") return now.bases.find((row) => row.c === key) || null;
    return now.fleet.find((row) => row.id === key) || null;
  }

  const FIELD_NAMES = {
    id: "tanker number",
    r: "N-number",
    h: "hex",
    t: "type",
    o: "owner",
    g: "gallons",
    v: "VLAT",
    k: "kind",
    nia: "Non-IA",
    aktp: "AKTP",
    mf: "MAFFS",
    role: "role",
    spd: "cruise speed",
    delay: "delay",
    mp: "MAP dates",
    do: "days off",
    wk: "days off",
    wkAdd: "added days off",
    wkSkip: "skipped days off",
    staff7: "7 day staffing",
    leadMatch: "Lead/ASM matching",
    sil: "silhouette",
    n: "name",
    c: "code",
    la: "latitude",
    lo: "longitude",
    el: "elevation",
    p: "pits",
    pk: "park",
    ls: "simul",
    oc: "offload",
    rt: "retardant",
    rf: "ramp",
    d: "dispatch",
    hz: "hazards",
    s: "takes SEATs",
    s2: "takes S-2Ts",
    ja: "jettison area",
    src: "source",
    hb: "home base",
  };

  function plainValue(value) {
    if (value == null || value === "" || value === false) return value === false ? "No" : "blank";
    if (Array.isArray(value) && value.length && Array.isArray(value[0])) {
      return value.map((range) => range.join(" - ")).join(", ");
    }
    if (Array.isArray(value)) return value.join(", ") || "blank";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    return String(value);
  }

  const SAME_WHEN_OFF = new Set(["nia", "aktp", "mf", "staff7", "v"]);

  function sameWhenOff(key, left, right) {
    if (!SAME_WHEN_OFF.has(key)) return false;
    const off = (value) => value == null || value === "" || value === false;
    return off(left) && off(right);
  }

  function changedFields(before, after) {
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    const fields = [];
    for (const key of keys) {
      const left = before?.[key];
      const right = after?.[key];
      if (sameWhenOff(key, left, right)) continue;
      if (key === "s" || key === "s2" || key === "ja" || key === "src") {
        const [was, now] = [baseValueText(key, left), baseValueText(key, right)];
        if (was !== now) fields.push(`${FIELD_NAMES[key]} · ${was} to ${now}`);
        continue;
      }
      if (key === "k" && left && right && left !== right) {
        fields.push(`kind · ${kindWord(left)} to ${kindWord(right)}`);
        continue;
      }
      if (key === "sc") {
        const [was, now] = [contractLogText(left), contractLogText(right)];
        if (was !== now) fields.push(`state contract · ${was} to ${now}`);
        continue;
      }
      if (key === "wk" || key === "do") {
        if (fields.some((field) => field.startsWith("days off ·"))) continue;
        const text = daysOffLogText(before, after);
        if (text) fields.push(text);
        continue;
      }
      if (plainValue(left) !== plainValue(right) && JSON.stringify(left ?? null) !== JSON.stringify(right ?? null)) {
        fields.push(`${FIELD_NAMES[key] || key} · ${plainValue(left)} to ${plainValue(right)}`);
      }
    }
    return fields;
  }

  function summary(kind, before, after) {
    const label = kind === "base" ? (after?.c || before?.c || "") : (after?.id || before?.id || "");
    if (!before && after) return `${label} · added`;
    if (before && !after) return `${label} · removed`;
    if (kind === "fleet" && before && after && before.id !== after.id) return `${before.id} · renamed to ${after.id}`;
    if (kind === "base" && before && after && before.c !== after.c) return `${before.c} · code changed to ${after.c}`;
    const fields = changedFields(before, after);
    return `${label} · ${fields.join("; ") || "changed"}`;
  }

  function basesChangedForHistory(before, after) {
    const beforeMap = new Map(before.map((row) => [row.c, row]));
    const afterMap = new Map(after.map((row) => [row.c, row]));
    if (beforeMap.size !== afterMap.size) return true;
    for (const [code, row] of beforeMap) {
      const next = afterMap.get(code);
      if (!next) return true;
      if (row.la !== next.la || row.lo !== next.lo || row.c !== next.c) return true;
    }
    return false;
  }

  async function commit(mutator) {
    if (!saving) return { status: 503, body: { ok: false, error: warning || "Saving is off." } };
    const before = resolved();
    const nextOverlay = clone(overlay);
    const nextLog = clone(log);
    const result = mutator(nextOverlay, nextLog, before);
    if (result.error) return result.error;
    let keptLog;
    try {
      keptLog = persist(nextOverlay, nextLog);
    } catch {
      return { status: 500, body: { ok: false, error: "Not saved. The disk did not accept the change." } };
    }
    overlay = nextOverlay;
    log = keptLog;
    const after = resolved();
    return {
      status: 200,
      body: { ok: true, rev: overlay.rev, fleet: after.fleet, bases: after.bases, versions: after.versions },
      history: basesChangedForHistory(before.bases, after.bases),
      tracking: true,
    };
  }

  load();

  return {
    snapshot() {
      return { ...resolved(), warning, saving };
    },
    warning() {
      return warning;
    },
    saving() {
      return saving;
    },
    logPage(offset, limit) {
      const start = Math.max(0, offset || 0);
      const size = Math.min(50, Math.max(1, limit || 50));
      const rows = log.slice().reverse();
      const page = rows.slice(start, start + size).map((row) => (row.group ? { ...row, group: row.group.map((g) => ({ key: g.key, text: g.text })) } : row));
      return { rows: page, more: start + size < rows.length, total: rows.length };
    },
    previewImport(input) {
      const now = resolved();
      const kind = input && input.kind === "fleet" ? "fleet" : "base";
      const plan = planImport(input && input.file, kind === "fleet" ? now.fleet : now.bases, kind === "fleet" ? now.versions.fleet : now.versions.bases, kind);
      if (plan.error) return { status: 400, body: { ok: false, error: plan.error } };
      return { status: 200, body: { ok: true, plan } };
    },
    importBases(input) {
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        const named = cleanName(input.name);
        if (named.error) return refuse(400, named.error);
        const kind = input.kind === "fleet" ? "fleet" : "base";
        const K = importKind(kind);
        const records = kind === "fleet" ? before.fleet : before.bases;
        const bag = kind === "fleet" ? nextOverlay.fleet : nextOverlay.bases;
        const picks = Array.isArray(input.picks) ? input.picks : [];
        if (!picks.length) return refuse(400, `Check at least one ${K.one}.`);
        if (picks.length > 500) return refuse(400, `One import can hold at most 500 ${K.noun}.`);
        if (input.src != null && typeof input.src !== "string") return refuse(400, "Source must be text.");
        const src = String(input.src || "").trim();
        const byKey = new Map(records.map((r) => [K.key(r), r]));
        // Removed records keep their version under the original spelling.
        const removed = new Map(Object.keys(bag).map((k) => [k.toUpperCase(), k]));
        const seen = new Set();
        const conflicts = [];
        const group = [];
        let live = records.slice();
        for (const pick of picks) {
          const raw = pick && pick.record;
          const match = K.key(raw);
          if (seen.has(match)) return refuse(400, `${match.slice(0, 20)} appears more than once. Nothing was saved.`);
          seen.add(match);
          const current = byKey.get(match) || null;
          const code = current ? K.keyOf(current) : kind === "fleet" ? removed.get(match) || String(raw?.id || "").trim() : match;
          const version = currentVersion(kind, code);
          const others = kind === "fleet" ? live.filter((r) => r !== current) : [];
          const checked = K.check(current, raw, src, others, pick.jaFar === true);
          if (Number(pick.version || 0) !== version) {
            conflicts.push({ key: code, version, current, mine: checked.record || null, changes: checked.record ? K.diff(current, checked.record) : [], error: checked.record ? "" : checked.error });
            continue;
          }
          if (checked.error) return refuse(400, `${code.slice(0, 20) || "A " + K.one}: ${checked.error} Nothing was saved.`);
          const changes = current ? K.diff(current, checked.record) : [];
          if (current && !changes.length) continue;
          live = [...live.filter((r) => r !== current), checked.record];
          group.push({
            key: code,
            before: current,
            after: checked.record,
            text: current ? `${code} · ${changes.map((c) => `${c.label} · ${c.from} to ${c.to}`).join("; ")}` : `${code} · added ${K.name(checked.record)}`.trim(),
          });
          if (!current && kind === "fleet") group[group.length - 1].after = { ...checked.record, id: code };
        }
        if (conflicts.length) return refuse(409, `Someone else changed these ${K.noun} first.`, { importConflict: true, conflicts });
        if (!group.length) return refuse(400, `Those ${K.noun} already match the roster.`);
        if (kind === "fleet" && live.length > 400) return refuse(400, "The roster can have at most 400 aircraft. Nothing was saved.");
        nextOverlay.rev += 1;
        for (const g of group) bag[g.key] = { v: nextOverlay.rev, record: g.after };
        const added = group.filter((g) => !g.before).length;
        nextLog.push({
          id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind, key: "", action: "import",
          before: null, after: null, group,
          summary: `Imported ${kind === "fleet" ? added + " new aircraft" : plural(added, "new base")}, changed ${group.length - added}`,
          version: nextOverlay.rev,
        });
        return {};
      }));
    },
    save(input) {
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        const kind = input.kind === "base" ? "base" : "fleet";
        const cleaned = kind === "base" ? cleanBase(input.record) : cleanTail(input.record);
        if (cleaned.error) return { error: { status: 400, body: { ok: false, error: cleaned.error } } };
        const record = kind === "base" ? cleaned.base : cleaned.tail;
        const key = String(input.key || (kind === "base" ? record.c : record.id));
        const version = Number(input.version || 0);
        const liveVersion = currentVersion(kind, key);
        if (version !== liveVersion) {
          return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind } } };
        }
        const othersFleet = before.fleet.filter((row) => row.id !== key);
        const othersBases = before.bases.filter((row) => row.c !== key);
        const problem = kind === "base" ? baseError(record, othersBases) : tailError(record, othersFleet);
        if (problem) return { error: { status: 400, body: { ok: false, error: problem } } };
        if (kind === "base") {
          const far = jettisonFarError(record, input.jaFar);
          if (far) return refuse(400, far);
        }
        const nextCount = kind === "fleet" ? othersFleet.length + 1 : before.fleet.length;
        if (nextCount > 400) return { error: { status: 400, body: { ok: false, error: "The roster can have at most 400 aircraft." } } };
        const bag = kind === "base" ? nextOverlay.bases : nextOverlay.fleet;
        const beforeRecord = recordOf(kind, key);
        if (beforeRecord && changedFields(beforeRecord, record).length === 0 && (kind === "base" ? beforeRecord.c === record.c : beforeRecord.id === record.id)) {
          return { error: { status: 200, body: { ok: true, rev: overlay.rev, fleet: before.fleet, bases: before.bases, versions: before.versions }, history: false } };
        }
        const newKey = kind === "base" ? record.c : record.id;
        nextOverlay.rev += 1;
        if (newKey !== key) bag[key] = { v: nextOverlay.rev, record: null };
        bag[newKey] = { v: nextOverlay.rev, record };
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind,
          key: newKey,
          action: "save",
          before: beforeRecord,
          after: record,
          summary: summary(kind, beforeRecord, record),
          version: bag[newKey].v,
        });
        return {};
      }));
    },
    remove(input) {
      return enqueue(() => commit((nextOverlay, nextLog) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        const kind = input.kind === "base" ? "base" : "fleet";
        const key = String(input.key || "");
        const version = Number(input.version || 0);
        const liveVersion = currentVersion(kind, key);
        if (version !== liveVersion) {
          return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind } } };
        }
        const beforeRecord = recordOf(kind, key);
        if (!beforeRecord) return { error: { status: 404, body: { ok: false, error: "That record is not on the roster." } } };
        const bag = kind === "base" ? nextOverlay.bases : nextOverlay.fleet;
        nextOverlay.rev += 1;
        bag[key] = { v: nextOverlay.rev, record: null };
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind,
          key,
          action: "remove",
          before: beforeRecord,
          after: null,
          summary: summary(kind, beforeRecord, null),
          version: bag[key].v,
        });
        return {};
      }));
    },
    undo(input) {
      return enqueue(() => commit((nextOverlay, nextLog) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        const entry = nextLog.find((row) => row.id === String(input.id));
        if (!entry) return { error: { status: 404, body: { ok: false, error: "That change is not in the log." } } };
        if (entry.group) {
          const noun = entry.kind === "fleet" ? "aircraft" : "base";
          const bag = entry.kind === "fleet" ? nextOverlay.fleet : nextOverlay.bases;
          const stale = entry.group.filter((g) => currentVersion(entry.kind, g.key) !== entry.version).map((g) => g.key);
          const rest = entry.group.filter((g) => !stale.includes(g.key));
          if (!rest.length) return refuse(409, `Every ${noun} in this group has changed since, so nothing can be undone.`, { groupConflict: true, changed: stale, rest: 0 });
          const agreed = Array.isArray(input.skip) ? input.skip.map(String) : [];
          if (stale.some((code) => !agreed.includes(code))) return refuse(409, "Some records changed since.", { groupConflict: true, changed: stale, rest: rest.length });
          nextOverlay.rev += 1;
          const group = rest.map((g) => {
            bag[g.key] = { v: nextOverlay.rev, record: g.before };
            return { key: g.key, before: g.after, after: g.before, text: `${g.key} · ${g.before ? "put back" : "removed"}` };
          });
          nextLog.push({
            id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: entry.kind, key: "", action: "undo",
            before: null, after: null, group,
            summary: "Undo · " + entry.summary + (stale.length ? ` (left ${stale.join(", ")} alone)` : ""),
            version: nextOverlay.rev,
          });
          return {};
        }
        const kind = entry.kind;
        const key = entry.after ? (kind === "base" ? entry.after.c : entry.after.id) : entry.key;
        const liveVersion = currentVersion(kind, key);
        const undoVersion = input.version == null ? entry.version : Number(input.version);
        if (liveVersion !== undoVersion) {
          return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind, restore: entry.before, undo: entry } } };
        }
        const bag = kind === "base" ? nextOverlay.bases : nextOverlay.fleet;
        if (entry.before && entry.after && ((kind === "base" && entry.before.c !== entry.after.c) || (kind === "fleet" && entry.before.id !== entry.after.id))) {
          const oldKey = kind === "base" ? entry.before.c : entry.before.id;
          const newKey = kind === "base" ? entry.after.c : entry.after.id;
          nextOverlay.rev += 1;
          bag[newKey] = { v: nextOverlay.rev, record: null };
          bag[oldKey] = { v: nextOverlay.rev, record: entry.before };
        } else if (entry.action === "restore") {
          nextOverlay.rev += 1;
          const backKey = kind === "base" ? entry.before.c : entry.before.id;
          bag[backKey] = { v: nextOverlay.rev, record: entry.before };
        } else if (!entry.before && entry.after) {
          nextOverlay.rev += 1;
          bag[key] = { v: nextOverlay.rev, record: null };
        } else if (entry.before) {
          nextOverlay.rev += 1;
          const backKey = kind === "base" ? entry.before.c : entry.before.id;
          bag[backKey] = { v: nextOverlay.rev, record: entry.before };
        } else {
          nextOverlay.rev += 1;
        }
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind,
          key: entry.key,
          action: "undo",
          before: entry.after,
          after: entry.before,
          summary: "Undo · " + entry.summary,
          version: currentVersion(kind, entry.before ? (kind === "base" ? entry.before.c : entry.before.id) : key) ,
        });
        const last = nextLog[nextLog.length - 1];
        const backKey = entry.before ? (kind === "base" ? entry.before.c : entry.before.id) : key;
        last.version = (kind === "base" ? nextOverlay.bases : nextOverlay.fleet)[backKey]?.v || 0;
        return {};
      }));
    },
    restore(input) {
      return enqueue(() => commit((nextOverlay, nextLog) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        const kind = input.kind === "base" ? "base" : "fleet";
        const key = String(input.key || "");
        const version = Number(input.version || 0);
        const liveVersion = currentVersion(kind, key);
        if (version !== liveVersion) {
          return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind } } };
        }
        const bundled = kind === "base" ? bundledBases.find((row) => row.c === key) : bundledFleet.find((row) => row.id === key);
        if (!bundled) return { error: { status: 400, body: { ok: false, error: "There is no original record. Use Remove to take it off the roster." } } };
        const bag = kind === "base" ? nextOverlay.bases : nextOverlay.fleet;
        if (!bag[key]) return { error: { status: 400, body: { ok: false, error: "This record already matches the original roster." } } };
        const beforeRecord = recordOf(kind, key);
        nextOverlay.rev += 1;
        bag[key] = { v: nextOverlay.rev, follow: true };
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind,
          key,
          action: "restore",
          before: beforeRecord,
          after: bundled,
          summary: `${key} · used the original record`,
          version: nextOverlay.rev,
        });
        return {};
      }));
    },
  };
}
