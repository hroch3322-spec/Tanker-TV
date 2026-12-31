export const KINDS = ["lat", "vlat", "seat", "scooper", "lead", "aa", "recon"];
export const isFireBoss = (t) => /fire\s*-?\s*boss/i.test(String(t || ""));
const GACCS = new Set(["AKCC", "NWCC", "NOCC", "SOCC", "NRCC", "GBCC", "SWCC", "RMCC", "EACC", "SACC"]);
const TAIL_FIELDS = ["id", "r", "h", "sil", "t", "o", "g", "v", "k", "nia", "aktp", "mf", "role", "spd", "su", "delay", "mp", "do", "wk", "wkAdd", "wkSkip", "staff7", "leadMatch", "hb", "src", "sc", "off", "offWhy", "offSince", "offUntil"];
const BASE_FIELDS = ["n", "c", "g", "la", "lo", "el", "v", "l", "m", "p", "pk", "ls", "oc", "hl", "fl", "hr", "rt", "rf", "d", "hz", "bf", "mp", "s", "s2", "ja", "src", "off", "offWhy", "offSince"];
export const BASE_TEXT_FIELDS = ["n", "c", "g", "p", "pk", "ls", "oc", "rt", "rf", "d", "hz", "src"];
export const JA_MAX = 5;
export const JA_FAR_NM = 40;
export const SRC_MAX = 80;
export const IMPORT_MAX_BYTES = 1024 * 1024;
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
  if (t.delay != null && (!Number.isFinite(t.delay) || t.delay < 0)) return "Delay before takeoff must be zero or more minutes.";
  if (t.spd != null && (!Number.isFinite(t.spd) || t.spd < 0)) return "Cruise speed must be zero or more knots, or blank.";
  if ((t.mp || []).length > 20) return "An aircraft can have at most 20 MAP windows.";
  if ((t.do || []).length > 400) return "An aircraft can have at most 400 days off.";
  for (const range of t.mp ?? []) {
    if (!iso(range[0]) || !iso(range[1])) return "Each MAP window needs a start and end date.";
    if (range[0] > range[1]) return "A MAP window ends before it starts.";
  }
  const contract = contractError(t.sc);
  if (contract) return contract;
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
  if (b.src != null && String(b.src).length > SRC_MAX) return "Source must be 80 characters or less.";
  if (b.ja != null) {
    if (!Array.isArray(b.ja)) return "Jettison area must be a list of points.";
    if (b.ja.length > JA_MAX) return "A base can have at most 5 jettison points.";
    for (const p of b.ja) {
      if (!p || !Number.isFinite(p.la) || p.la < 18 || p.la > 72) return "Enter a jettison latitude between 18 and 72.";
      if (!Number.isFinite(p.lo) || p.lo < -170 || p.lo > -66) return "Enter a jettison longitude between 170 and 66 west.";
    }
  }
  return null;
}

export function nmBetween(a1, o1, a2, o2) {
  const r = Math.PI / 180;
  const h = Math.sin(((a2 - a1) * r) / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(((o2 - o1) * r) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance of the farthest jettison point past 40 NM, or null. */
export function farJettisonNm(b) {
  let far = null;
  for (const p of Array.isArray(b.ja) ? b.ja : []) {
    if (!p || !Number.isFinite(p.la) || !Number.isFinite(p.lo) || !Number.isFinite(b.la) || !Number.isFinite(b.lo)) continue;
    const d = nmBetween(b.la, b.lo, p.la, p.lo);
    if (d > JA_FAR_NM && (far == null || d > far)) far = d;
  }
  return far;
}

export function jettisonFarError(b, confirmed) {
  const d = farJettisonNm(b);
  if (d == null || confirmed === true) return null;
  return `This jettison point is ${d.toFixed(1)} NM from the base. Points over 40 NM must be confirmed.`;
}

function coord(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return Number.NaN;
}

function cleanJettison(value) {
  if (value == null) return { ja: [] };
  if (!Array.isArray(value)) return { error: "Jettison area must be a list of points." };
  if (value.length > JA_MAX) return { error: "A base can have at most 5 jettison points." };
  const ja = [];
  for (const p of value) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return { error: "Each jettison point needs a latitude and a longitude." };
    const la = coord(p.la);
    let lo = coord(p.lo);
    if (Number.isFinite(lo) && lo > 0 && lo <= 180) lo = -lo;
    ja.push({ la, lo });
  }
  return { ja };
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

export const STATES = Object.fromEntries("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming|AS American Samoa|GU Guam|MP Northern Mariana Islands|PR Puerto Rico|VI U.S. Virgin Islands".split("|").map((s) => [s.slice(0, 2), s.slice(3)]));

export function contractError(list) {
  if (list == null) return null;
  if (!Array.isArray(list)) return "State contracts must be a list.";
  if (list.length > 20) return "An aircraft can have at most 20 state contracts.";
  for (const c of list) {
    if (!c || typeof c !== "object" || typeof c.st !== "string" || !Object.prototype.hasOwnProperty.call(STATES, c.st)) return "Pick a U.S. state or territory for each state contract.";
    if (!realDate(c.from) || !realDate(c.to)) return "Each state contract needs a real start and end date.";
    if (c.from > c.to) return "A state contract ends before it starts.";
  }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.st === b.st && a.from <= b.to && b.from <= a.to) return `Two ${a.st} contracts overlap.`;
  }
  return null;
}

function cleanContracts(value) {
  if (value == null) return { sc: [] };
  const list = Array.isArray(value) ? value.map((c) => (c && typeof c === "object" ? { st: typeof c.st === "string" ? c.st.trim().toUpperCase() : c.st, from: c.from, to: c.to } : c)) : value;
  const error = contractError(list);
  if (error) return { error };
  return { sc: list.sort((a, b) => a.from.localeCompare(b.from) || a.st.localeCompare(b.st)) };
}

/** "Jan 5 - Mar 31, 2027" */
export function contractSpan(c) {
  const from = c.from.slice(0, 4) === c.to.slice(0, 4) ? logDay(c.from).replace(/, \d{4}$/, "") : logDay(c.from);
  return `${from} - ${logDay(c.to)}`;
}

export function contractLogText(list) {
  return Array.isArray(list) && list.length ? list.map((c) => `${c.st} ${contractSpan(c)}`).join("; ") : "none";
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
  for (const [key, words] of [["hb", "Home base"], ["src", "Source"]]) {
    if (raw[key] != null && typeof raw[key] !== "string") return { error: words + " must be text." };
    const text = String(raw[key] || "").trim();
    if (text.length > SRC_MAX) return { error: words + " must be 80 characters or less." };
    if (text) tail[key] = text;
    else delete tail[key];
  }
  const off = cleanOff(raw);
  if (off.error) return off;
  if (off.off) {
    tail.off = true;
    tail.offWhy = off.offWhy;
    if (off.offSince) tail.offSince = off.offSince;
    if (off.offUntil) tail.offUntil = off.offUntil;
  } else {
    delete tail.off;
    delete tail.offWhy;
    delete tail.offSince;
    delete tail.offUntil;
  }
  const contracts = cleanContracts(raw.sc);
  if (contracts.error) return contracts;
  if (contracts.sc.length) tail.sc = contracts.sc;
  else delete tail.sc;
  if (tail.k === "seat" && isFireBoss(tail.t)) return { error: "A Fire Boss is a scooper. Pick Scooper." };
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
  for (const [key, words] of [["s", "Takes SEATs"], ["s2", "Takes S-2Ts"]]) {
    if (raw[key] != null && typeof raw[key] !== "boolean") return { error: words + " must be true or false." };
    if (raw[key] === true) base[key] = true;
    else delete base[key];
  }
  const points = cleanJettison(raw.ja);
  if (points.error) return points;
  if (points.ja.length) base.ja = points.ja;
  else delete base.ja;
  if (raw.src != null && typeof raw.src !== "string") return { error: "Source must be text." };
  const src = String(raw.src || "").trim();
  if (src.length > SRC_MAX) return { error: "Source must be 80 characters or less." };
  if (src) base.src = src;
  else delete base.src;
  const off = cleanOff(raw);
  if (off.error) return off;
  if (off.off) {
    base.off = true;
    base.offWhy = off.offWhy;
    if (off.offSince) base.offSince = off.offSince;
  } else {
    delete base.off;
    delete base.offWhy;
    delete base.offSince;
  }
  return { base };
}

function cleanOff(raw) {
  if (raw.off != null && typeof raw.off !== "boolean") return { error: "Unavailable must be on or off." };
  if (raw.off !== true) return { off: false, offWhy: "" };
  const why = String(raw.offWhy || "");
  if (why.length > 500) return { error: "Unavailable: 500 characters at most." };
  if (/[<>]/.test(why)) return { error: "Unavailable: use plain text." };
  return { off: true, offWhy: why, offSince: raw.offSince || "", offUntil: raw.offUntil || "" };
}

export const BASE_WORDS = {
  n: "name", c: "code", g: "region", la: "latitude", lo: "longitude", el: "elevation",
  v: "VLAT", l: "LAT", m: "MAFFS", s: "takes SEATs", s2: "takes S-2Ts", ja: "jettison area", src: "source",
  p: "pits", pk: "park", ls: "simul", oc: "offload", hl: "hot load", fl: "fuel and load", hr: "HR flag",
  rt: "retardant", rf: "ramp", d: "dispatch", hz: "hazards", bf: "FAA coords", mp: "MAP dates",
};

export function baseValueText(key, value) {
  if (["v", "l", "m", "s", "s2", "hl", "fl", "hr", "bf"].includes(key)) return value ? "Yes" : "No";
  if (key === "ja") return Array.isArray(value) && value.length ? value.map((p) => `${p.la}, ${p.lo}`).join("; ") : "none";
  if (key === "mp") return Array.isArray(value) && value.length ? value.map((r) => r.join(" - ")).join(", ") : "blank";
  if (value == null || value === "") return "blank";
  return String(value);
}

/** Fields that differ between two base records. */
export function baseDiff(before, after) {
  const out = [];
  for (const key of BASE_FIELDS) {
    const a = before ? before[key] : undefined;
    const b = after ? after[key] : undefined;
    if (baseValueText(key, a) !== baseValueText(key, b)) out.push({ key, label: BASE_WORDS[key] || key, from: baseValueText(key, a), to: baseValueText(key, b) });
  }
  return out;
}

/** U.S. N-number to the FAA Mode S address. Letters I and O are not used. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const HEX_BASE = 0xa00000;
const SUFFIX_CNT = { 1: 601, 2: 601, 3: 601, 4: 25, 5: 1 };
const SUBTREE_CNT = { 5: 1 };
for (let len = 4; len >= 1; len--) SUBTREE_CNT[len] = SUFFIX_CNT[len] + 10 * SUBTREE_CNT[len + 1];

const N_RE = /^N([1-9]\d{0,4})([A-HJ-NP-Z]{0,2})$/;

function suffixOffset(rootLen, suffix) {
  if (!suffix) return 0;
  const first = LETTERS.indexOf(suffix[0]);
  if (first < 0) return -1;
  if (suffix.length === 1) return 1 + (rootLen === 4 ? first : first * 25);
  if (rootLen >= 4 || suffix.length > 2) return -1;
  const second = LETTERS.indexOf(suffix[1]);
  if (second < 0) return -1;
  return 2 + first * 25 + second;
}

/** Canonical hex for a U.S. N-number, or "" when the registration is not a U.S. N-number. */
export function hexForNNumber(raw) {
  const n = String(raw || "")
    .trim()
    .toUpperCase();
  const match = N_RE.exec(n);
  if (!match) return "";
  const digits = match[1];
  const suffix = match[2];
  const rootLen = digits.length;
  if (rootLen === 5 && suffix) return "";
  if (rootLen === 4 && suffix.length > 1) return "";
  let idx = (Number(digits[0]) - 1) * SUBTREE_CNT[1];
  let prefixLen = 1;
  for (const digit of digits.slice(1)) {
    idx += SUFFIX_CNT[prefixLen];
    idx += Number(digit) * SUBTREE_CNT[prefixLen + 1];
    prefixLen += 1;
  }
  const off = suffixOffset(rootLen, suffix);
  if (off < 0) return "";
  idx += off;
  return (HEX_BASE + idx + 1).toString(16).padStart(6, "0");
}

/* ---------- Shared import for bases and aircraft ---------- */

export const TAIL_TEXT_FIELDS = ["id", "r", "h", "sil", "t", "o", "k", "role", "hb", "src"];
export const TAIL_WORDS = {
  id: "tanker number", r: "N-number", h: "hex", sil: "silhouette", t: "type", o: "owner", g: "gallons", v: "VLAT", k: "kind",
  nia: "Non-IA", aktp: "AKTP", mf: "MAFFS", role: "role", spd: "cruise speed", su: "startup", delay: "delay",
  mp: "MAP dates", do: "days off", wk: "weekday days off", wkAdd: "added days off", wkSkip: "skipped days off",
  staff7: "7 day staffing", leadMatch: "Lead/ASM matching", hb: "home base", src: "source", sc: "state contract",
};
const KIND_WORDS = { lat: "LAT", vlat: "VLAT", seat: "SEAT", scooper: "Scooper", lead: "Lead/ASM", aa: "Air Attack", recon: "Detection / Recon" };
export const kindWord = (k) => KIND_WORDS[k] || String(k ?? "");

export function tailValueText(key, value) {
  if (key === "leadMatch") return value === false ? "No" : "Yes";
  if (["v", "nia", "aktp", "mf", "staff7"].includes(key)) return value ? "Yes" : "No";
  if (key === "k") return value ? kindWord(value) : "blank";
  if (key === "wk") return weekLogWords(value);
  if (key === "sc") return contractLogText(value);
  if (key === "mp") return baseValueText(key, value);
  if (Array.isArray(value)) return value.length ? dateSpan(value) : "blank";
  if (value == null || value === "") return "blank";
  return String(value);
}

export function tailDiff(before, after) {
  const out = [];
  for (const key of TAIL_FIELDS) {
    const a = tailValueText(key, before ? before[key] : undefined);
    const b = tailValueText(key, after ? after[key] : undefined);
    if (a !== b) out.push({ key, label: TAIL_WORDS[key] || key, from: a, to: b });
    else if (Array.isArray(before?.[key]) && JSON.stringify(before[key]) !== JSON.stringify(after?.[key])) out.push({ key, label: TAIL_WORDS[key] || key, from: a, to: b + ", some dates differ" });
  }
  return out;
}

const KEEP_FIELDS = ["mp", "sc", "do", "wk", "wkAdd", "wkSkip", "staff7"];
const BLANK_TAIL = { id: "", r: "", h: "", t: "", o: "", g: 0, v: false };
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const upper = (v) => (typeof v === "string" || typeof v === "number" ? String(v).trim().toUpperCase() : "");
const isEmpty = (v) => v === "" || v === false || (Array.isArray(v) && !v.length);

export function checkImportTail(current, raw, src, others) {
  if (!isObj(raw)) return { error: "Aircraft record is missing." };
  for (const key of TAIL_TEXT_FIELDS) {
    if (raw[key] != null && typeof raw[key] === "object") return { error: TAIL_WORDS[key] + " must be text." };
  }
  const merged = { ...(current || BLANK_TAIL) };
  const given = (key) => Object.prototype.hasOwnProperty.call(raw, key) && raw[key] != null && !(KEEP_FIELDS.includes(key) && isEmpty(raw[key]));
  for (const key of TAIL_FIELDS) if (given(key)) merged[key] = raw[key];
  // Switching between the three ways of storing days off would erase the old one.
  if (current) {
    const has = (k) => current[k] != null && !isEmpty(current[k]);
    if ((given("wk") && (has("do") || has("staff7"))) || (given("do") && (has("wk") || has("staff7"))) || (given("staff7") && (has("do") || has("wk")))) {
      return { error: "This would replace the days off already saved. Change them in the Editor." };
    }
  }
  if (current) merged.id = current.id;
  if (raw.src == null && src) merged.src = src;
  if (typeof merged.k === "string") merged.k = merged.k.trim().toLowerCase();
  if (given("k") && !given("v")) merged.v = merged.k === "vlat";
  if (given("r")) merged.r = upper(raw.r);
  if (isFireBoss(merged.t) && (merged.k === "seat" || !merged.k)) merged.k = "scooper";
  const cleaned = cleanTail(merged);
  if (cleaned.error) return cleaned;
  const tail = cleaned.tail;
  const reg = upper(tail.r);
  for (const o of others) {
    if (tail.h && String(o.h || "").toLowerCase() === tail.h) return { error: `Hex ${tail.h} is already on ${o.id}. This looks like the same airplane.` };
    if (reg && upper(o.r) === reg) return { error: `N-number ${reg} is already on ${o.id}.` };
  }
  const problem = tailError(tail, others);
  if (problem) return { error: problem };
  const expected = hexForNNumber(reg);
  if (expected && tail.h && expected !== tail.h) return { error: `Hex ${tail.h} doesn't match ${reg}. The standard U.S. hex is ${expected}.` };
  return { record: tail };
}

const IMPORTS = {
  base: {
    list: "bases", noun: "bases", one: "base",
    key: importCode, keyOf: (r) => r.c, name: (r) => (isObj(r) && typeof r.n === "string" ? r.n : ""),
    diff: baseDiff,
    check: (cur, raw, src, others, ok) => { const c = checkImportBase(cur, raw, src, others, ok); return { ...c, record: c.base }; },
    dupes: [],
  },
  fleet: {
    list: "aircraft", noun: "aircraft", one: "aircraft",
    key: (raw) => (isObj(raw) ? upper(raw.id) : ""), keyOf: (r) => r.id, name: (r) => (isObj(r) && typeof r.r === "string" ? r.r : ""),
    diff: tailDiff, check: checkImportTail,
    dupes: [["h", "Hex", (v) => upper(v).toLowerCase()], ["r", "N-number", upper]],
  },
};
export const importKind = (kind) => IMPORTS[kind === "fleet" ? "fleet" : "base"];

/** Read an import file. Returns { file } or { error }. */
export function parseImport(text, kind = "base") {
  if (typeof text !== "string") return { error: "Choose a .json file." };
  if (new TextEncoder().encode(text).length > IMPORT_MAX_BYTES) return { error: "That file is over 1 MB." };
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { error: "That file is not valid JSON." };
  }
  const problem = importShapeError(file, kind);
  return problem ? { error: problem } : { file };
}

function importShapeError(file, kind) {
  const K = importKind(kind);
  if (!isObj(file) || !Array.isArray(file[K.list])) return `The file needs a "${K.list}" list.`;
  if (!file[K.list].length) return `The file lists no ${K.noun}.`;
  if (file[K.list].length > 500) return `One import can hold at most 500 ${K.noun}.`;
  if (file.src != null && typeof file.src !== "string") return "Source must be text.";
  if (String(file.src || "").trim().length > SRC_MAX) return "Source must be 80 characters or less.";
  return null;
}

const BLANK_BASE = { n: "", c: "", g: "", la: null, lo: null, el: null, v: false, l: false, m: false, p: "", pk: "", ls: "", oc: "", hl: false, fl: false, hr: false, rt: "", rf: "", d: "", hz: "", bf: false };

/** Lay the fields present in the file over the current record. */
export function mergeImportBase(current, raw, src) {
  const merged = { ...(current || BLANK_BASE) };
  for (const key of BASE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key) || raw[key] == null) continue;
    // An import never erases MAP dates.
    if (key === "mp" && Array.isArray(raw.mp) && !raw.mp.length) continue;
    merged[key] = raw[key];
  }
  if (raw.src == null && src) merged.src = src;
  if (typeof merged.lo === "number" || (typeof merged.lo === "string" && merged.lo.trim())) {
    const lo = Number(merged.lo);
    if (lo > 0 && lo <= 180) merged.lo = -lo;
  }
  for (const key of ["la", "lo", "el"]) merged[key] = coord(merged[key]);
  return merged;
}

/** Check one imported base with the normal save rules. */
export function checkImportBase(current, raw, src, others, confirmed) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Base record is missing." };
  for (const key of BASE_TEXT_FIELDS) {
    if (raw[key] != null && typeof raw[key] === "object") return { error: (BASE_WORDS[key] || key) + " must be text." };
  }
  const cleaned = cleanBase(mergeImportBase(current, raw, src));
  if (cleaned.error) return cleaned;
  const problem = baseError(cleaned.base, others);
  if (problem) return { error: problem };
  const far = jettisonFarError(cleaned.base, confirmed);
  if (far) return { error: far, far: farJettisonNm(cleaned.base), base: cleaned.base };
  return cleaned;
}

export function importCode(raw) {
  return raw && typeof raw === "object" && (typeof raw.c === "string" || typeof raw.c === "number") ? String(raw.c).trim().toUpperCase() : "";
}

/** Sort a file into new, changed, unchanged, and problem rows. */
export function planImport(file, records, versions = {}, kind = "base") {
  const shape = importShapeError(file, kind);
  if (shape) return { error: shape };
  const K = importKind(kind);
  const rows = file[K.list];
  const src = String(file.src || "").trim();
  const byKey = new Map(records.map((r) => [K.key(r), r]));
  const tally = (get) => {
    const m = new Map();
    for (const raw of rows) { const v = get(raw); if (v) m.set(v, (m.get(v) || 0) + 1); }
    return m;
  };
  const counts = tally(K.key);
  const dupes = K.dupes.map(([f, label, get]) => [f, label, get, tally((raw) => (isObj(raw) ? get(raw[f]) : ""))]);
  const plan = { src, added: [], changed: [], same: [], problems: [] };
  const old = new Map(Object.entries(versions).map(([k, v]) => [k.toUpperCase(), v]));
  rows.forEach((raw, index) => {
    const key = K.key(raw);
    const row = { index, code: (kind === "fleet" && key ? String(raw.id).trim() : key).slice(0, 120), name: K.name(raw).slice(0, 120) };
    if (key && counts.get(key) > 1) {
      plan.problems.push({ ...row, reason: `${row.code} appears more than once in the file.` });
      return;
    }
    for (const [f, label, get, seen] of dupes) {
      const v = isObj(raw) ? get(raw[f]) : "";
      if (v && seen.get(v) > 1) {
        plan.problems.push({ ...row, reason: `${label} ${v.slice(0, 40)} is used more than once in the file.` });
        return;
      }
    }
    const current = byKey.get(key) || null;
    const others = kind === "fleet" ? records.filter((r) => r !== current) : [];
    const checked = K.check(current, raw, src, others, false);
    if (checked.error && checked.far == null) {
      plan.problems.push({ ...row, reason: checked.error });
      return;
    }
    const code = K.keyOf(checked.record);
    const entry = { ...row, code, name: K.name(checked.record), version: versions[code] || (kind === "fleet" ? old.get(key) : 0) || 0, base: checked.record };
    const changes = current ? K.diff(current, checked.record) : [];
    if (current && !changes.length) {
      plan.same.push(row);
      return;
    }
    if (current) entry.changes = changes;
    if (checked.far != null) plan.problems.push({ ...entry, reason: checked.error, far: checked.far, isNew: !current });
    else (current ? plan.changed : plan.added).push(entry);
  });
  return plan;
}

export function cleanName(value) {
  const name = String(value || "").trim();
  if (!name) return { error: "Type your name before the first save." };
  if (name.length > 40) return { error: "Name must be 40 characters or less." };
  if (badName(name)) return { error: "That name is not allowed." };
  return { name };
}
