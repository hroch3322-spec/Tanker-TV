const KINDS = ["lat", "vlat", "scooper", "lead", "aa"];
const GACCS = new Set(["AKCC", "NWCC", "NOCC", "SOCC", "NRCC", "GBCC", "SWCC", "RMCC", "EACC", "SACC"]);
const TAIL_FIELDS = ["id", "r", "h", "sil", "t", "o", "g", "v", "k", "nia", "aktp", "mf", "role", "spd", "su", "delay", "mp", "do", "wk", "wkAdd", "wkSkip", "staff7", "leadMatch"];
const BASE_FIELDS = ["n", "c", "g", "la", "lo", "el", "v", "l", "m", "p", "pk", "ls", "oc", "hl", "fl", "hr", "rt", "rf", "d", "hz", "bf", "mp"];
const TEXT_MAX = 500;

function iso(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

function badName(value) {
  const text = String(value || "");
  return text === "__proto__" || text === "constructor" || text === "prototype";
}

function clipText(value) {
  const text = String(value ?? "");
  if (text.length > TEXT_MAX) return { error: "Text must be 500 characters or less." };
  return { text };
}

const ID_OK = /^[A-Za-z0-9 .\-\/]+$/;

function badId(value) {
  const text = String(value || "").trim();
  return !text || !ID_OK.test(text);
}

export function tailError(t, others) {
  const id = String(t.id || "").trim();
  if (!id) return "Tanker number is required.";
  if (badName(id) || badId(id)) return "Tanker number can use only letters, numbers, spaces, dashes, periods, and slashes.";
  if (t.r && badId(t.r)) return "N-number can use only letters, numbers, spaces, dashes, periods, and slashes.";
  if (others.some((o) => String(o.id || "").trim().toUpperCase() === id.toUpperCase())) return `${id} is already on the roster.`;
  const hex = String(t.h || "").trim().toLowerCase();
  if (hex && !/^[0-9a-f]{6}$/.test(hex)) return "ADS-B hex must be 6 hex characters, or blank.";
  if (hex && others.some((o) => String(o.h || "").trim().toLowerCase() === hex)) return `${hex} is already on another aircraft.`;
  if (!KINDS.includes(t.k)) return "Pick a kind.";
  if (!Number.isFinite(t.g) || t.g < 0) return "Gallons must be a number, zero or more.";
  if (t.k === "lead" && t.role !== "leadplane" && t.role !== "asm") return "Pick Leadplane or ASM.";
  if (t.delay != null && (!Number.isFinite(t.delay) || t.delay < 0)) return "Delay before takeoff must be zero or more minutes.";
  if (t.spd != null && (!Number.isFinite(t.spd) || t.spd < 0)) return "Cruise speed must be zero or more knots, or blank.";
  if ((t.mp || []).length > 20) return "An aircraft can have at most 20 MAP windows.";
  if ((t.do || []).length > 400) return "An aircraft can have at most 400 days off.";
  for (const range of t.mp ?? []) {
    if (!iso(range[0]) || !iso(range[1])) return "Each MAP window needs a start and end date.";
    if (range[0] > range[1]) return "A MAP window ends before it starts.";
  }
  for (const day of t.do ?? []) {
    if (!iso(day)) return `Day off ${day} needs YYYY-MM-DD.`;
  }
  return null;
}

export function baseError(b, others) {
  if (!String(b.n || "").trim()) return "Base name is required.";
  if (badName(b.n) || badName(b.c)) return "That name is not allowed.";
  const code = String(b.c || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(code)) return "Code is the 3 or 4 letter airport identifier.";
  if (others.some((o) => String(o.c || "").trim().toUpperCase() === code)) return `${code} is already on the roster.`;
  if (!GACCS.has(b.g)) return "Pick a region.";
  if (!Number.isFinite(b.la) || b.la < 18 || b.la > 72) return "Enter a latitude between 18 and 72.";
  if (!Number.isFinite(b.lo) || b.lo < -170 || b.lo > -66) return "Enter a longitude. A west longitude can be typed without a minus sign.";
  if (!Number.isFinite(b.el)) return "Elevation must be a number.";
  if ((b.mp || []).length > 20) return "A base can have at most 20 MAP windows.";
  for (const range of b.mp ?? []) {
    if (!iso(range[0]) || !iso(range[1])) return "Each MAP window needs a start and end date.";
    if (range[0] > range[1]) return "A MAP window ends before it starts.";
  }
  return null;
}

function cleanRanges(value) {
  if (value == null) return undefined;
  if (!Array.isArray(value)) return { error: "MAP windows must be a list." };
  if (value.length > 20) return { error: "At most 20 MAP windows." };
  const ranges = [];
  for (const range of value) {
    if (!Array.isArray(range) || range.length < 2) return { error: "Each MAP window needs a start and end date." };
    ranges.push([String(range[0]), String(range[1])]);
  }
  return ranges;
}

export function cleanTail(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Aircraft record is missing." };
  const tail = {};
  for (const key of TAIL_FIELDS) {
    if (badName(key) || !(key in raw)) continue;
    tail[key] = raw[key];
  }
  for (const key of ["id", "r", "h", "sil", "t", "o"]) {
    if (tail[key] == null) continue;
    const clipped = clipText(tail[key]);
    if (clipped.error) return clipped;
    tail[key] = clipped.text;
  }
  tail.id = String(tail.id || "").trim();
  tail.h = String(tail.h || "").trim().toLowerCase();
  tail.g = Number(tail.g);
  if (typeof raw.v !== "boolean" && raw.v != null) return { error: "VLAT flag must be true or false." };
  tail.v = raw.v === true;
  for (const key of ["nia", "aktp", "mf", "staff7", "leadMatch"]) {
    if (!(key in raw) || raw[key] == null) {
      delete tail[key];
      continue;
    }
    if (typeof raw[key] !== "boolean") return { error: key + " must be true or false." };
    if (raw[key] === false && key !== "leadMatch") {
      delete tail[key];
      continue;
    }
    tail[key] = raw[key];
  }
  if (tail.role != null && tail.role !== "") {
    if (tail.role !== "leadplane" && tail.role !== "asm" && tail.role !== "hlco") return { error: "Pick Leadplane, ASM, or HLCO." };
  } else delete tail.role;
  if (tail.sil != null && typeof raw.sil !== "string") return { error: "Silhouette must be text." };
  if (tail.spd != null && tail.spd !== "") tail.spd = Number(tail.spd);
  else delete tail.spd;
  if (tail.delay != null && tail.delay !== "") tail.delay = Number(tail.delay);
  else delete tail.delay;
  const ranges = cleanRanges(tail.mp);
  if (ranges && ranges.error) return ranges;
  if (ranges) tail.mp = ranges;
  else delete tail.mp;
  if (tail.do != null) {
    if (!Array.isArray(tail.do)) return { error: "Days off must be a list." };
    if (tail.do.length > 400) return { error: "At most 400 days off." };
    tail.do = tail.do.map((day) => String(day));
  }
  const week = cleanWeekOff(tail);
  if (week.error) return week;
  return { tail };
}

function realDate(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const when = new Date(text + "T00:00:00Z");
  return !Number.isNaN(when.getTime()) && when.toISOString().slice(0, 10) === text;
}

function cleanDateList(value, label) {
  if (value == null) return null;
  if (!Array.isArray(value)) return { error: label + " must be a list." };
  if (value.length > 400) return { error: "At most 400 days off." };
  const days = value.map((day) => String(day));
  if (days.some((day) => !realDate(day))) return { error: label + " needs real dates." };
  for (let i = 1; i < days.length; i++) if (days[i] < days[i - 1]) return { error: label + " dates must be in order." };
  return days;
}

function cleanWeekOff(tail) {
  if (tail.wk != null) {
    if (!Array.isArray(tail.wk)) return { error: "Weekday days off must be a list." };
    if (tail.wk.length > 10) return { error: "At most 10 weekday rows." };
    const rows = [];
    let lastFrom = "";
    for (const row of tail.wk) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return { error: "Each weekday row needs days." };
      if (!Array.isArray(row.days)) return { error: "Each weekday row needs days." };
      const days = [];
      for (const day of row.days) {
        if (!Number.isInteger(day) || day < 0 || day > 6) return { error: "Weekdays must be whole numbers from 0 to 6." };
        if (!days.includes(day)) days.push(day);
      }
      days.sort((a, b) => a - b);
      const next = { days };
      if (row.from != null && row.from !== "") {
        if (!realDate(row.from)) return { error: "A weekday change needs a real date." };
        if (lastFrom && row.from <= lastFrom) return { error: "Weekday change dates must be in order." };
        next.from = String(row.from);
        lastFrom = next.from;
      } else if (rows.length) return { error: "Only the first weekday row can omit its start date." };
      rows.push(next);
    }
    tail.wk = rows;
    delete tail.do;
  }
  const add = cleanDateList(tail.wkAdd, "Added days off");
  if (add && add.error) return add;
  if (add) tail.wkAdd = add;
  else delete tail.wkAdd;
  const skip = cleanDateList(tail.wkSkip, "Skipped days off");
  if (skip && skip.error) return skip;
  if (skip) tail.wkSkip = skip;
  else delete tail.wkSkip;
  return {};
}

const LOG_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LOG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function logDay(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return String(iso || "");
  return `${LOG_MONTHS[+match[2] - 1]} ${+match[3]}, ${match[1]}`;
}

function weekLogWords(rows) {
  if (!Array.isArray(rows) || !rows.length) return "none";
  return rows.map((row, index) => {
    const days = Array.isArray(row?.days) ? row.days.map((day) => LOG_DAYS[day] || String(day)).join(", ") || "none" : "none";
    if (!index || !row?.from) return days;
    return `${days} from ${logDay(row.from)}`;
  }).join(", then ");
}

function dateSpan(dates) {
  const sorted = [...dates].sort();
  if (sorted.length <= 5) return sorted.join(", ") || "none";
  return `${sorted.length} dates, ${sorted[0]} to ${sorted[sorted.length - 1]}`;
}

function daysOffSide(record) {
  if (record?.staff7) return "7 day staffing";
  if (record?.wk) return weekLogWords(record.wk);
  if (Array.isArray(record?.do) && record.do.length) {
    const year = String(record.do[0]).slice(0, 4);
    return `${record.do.length} single dates in ${year}`;
  }
  return "none";
}

/** Conflict box text. The change log keeps the "to" wording. */
export function daysOffConflictText(theirs, mine, undo = false) {
  const left = daysOffSide(theirs);
  const right = daysOffSide(mine);
  if (left === right) return "";
  if (undo) return `now ${left}, undo would put back ${right}`;
  return `days off: theirs ${left}, yours ${right}`;
}

/** Change-log and conflict text for days off. */
export function daysOffLogText(before, after) {
  const oldDo = Array.isArray(before?.do) ? before.do.map(String) : [];
  const newDo = Array.isArray(after?.do) ? after.do.map(String) : [];
  if (before?.wk || after?.wk || oldDo.length || newDo.length) {
    if (oldDo.length && after?.wk && !before?.wk) {
      const year = oldDo[0]?.slice(0, 4) || "";
      const sameYear = oldDo.every((day) => day.slice(0, 4) === year);
      const count = `${oldDo.length} single dates${sameYear && year ? " in " + year : ""}`;
      return `days off · ${count} to ${weekLogWords(after.wk)}`;
    }
    if (before?.wk || after?.wk) {
      if (JSON.stringify(before?.wk ?? null) === JSON.stringify(after?.wk ?? null) && JSON.stringify(before?.do ?? null) === JSON.stringify(after?.do ?? null)) return "";
      if (before?.wk || after?.wk) return `days off · ${weekLogWords(before?.wk)} to ${weekLogWords(after?.wk)}`;
    }
    const added = newDo.filter((day) => !oldDo.includes(day));
    const removed = oldDo.filter((day) => !newDo.includes(day));
    if (!added.length && !removed.length) return "";
    return `days off · added ${dateSpan(added)} · removed ${dateSpan(removed)}`;
  }
  return "";
}

export function cleanBase(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Base record is missing." };
  const base = {};
  for (const key of BASE_FIELDS) {
    if (!(key in raw)) continue;
    base[key] = raw[key];
  }
  for (const key of ["n", "c", "g", "p", "pk", "ls", "oc", "rt", "rf", "d", "hz"]) {
    if (base[key] == null) continue;
    const clipped = clipText(base[key]);
    if (clipped.error) return clipped;
    base[key] = clipped.text;
  }
  base.c = String(base.c || "").trim().toUpperCase();
  base.la = Number(base.la);
  base.lo = Number(base.lo);
  base.el = Number(base.el);
  for (const key of ["v", "l", "m", "hl", "fl", "hr", "bf"]) {
    if (key in raw && raw[key] != null && typeof raw[key] !== "boolean") return { error: key + " must be true or false." };
    base[key] = raw[key] === true;
  }
  const ranges = cleanRanges(base.mp);
  if (ranges && ranges.error) return ranges;
  if (ranges) base.mp = ranges;
  else delete base.mp;
  return { base };
}

export function cleanName(value) {
  const name = String(value || "").trim();
  if (!name) return { error: "Type your name before the first save." };
  if (name.length > 40) return { error: "Name must be 40 characters or less." };
  if (badName(name)) return { error: "That name is not allowed." };
  return { name };
}
