/** Crew numbers, qualifications, who is on board, and editor status. No personal names. */
import { hexForNNumber } from "./roster-rules.mjs";

export const QUAL_KEYS = ["lead", "maffs", "asm", "evaluator", "finalEvaluator", "leadT", "maffsT", "asmT", "evaluatorT", "finalEvaluatorT", "training", "recurrentDue", "contractAtp", "stateInstructorOnly"];
export const QUAL_WORDS = {
  lead: "Leadplane",
  maffs: "MAFFS",
  asm: "ATP/ASM",
  evaluator: "Mission evaluator",
  finalEvaluator: "Mission final evaluator",
  leadT: "Leadplane trainee",
  maffsT: "MAFFS trainee",
  asmT: "ATP/ASM trainee",
  evaluatorT: "Mission evaluator trainee",
  finalEvaluatorT: "Mission final evaluator trainee",
  training: "In training",
  recurrentDue: "Recurrent training due",
  contractAtp: "Contract ATP",
  stateInstructorOnly: "Instructor for state pilots only",
};
export const QUAL_CODES = {
  lead: "L",
  maffs: "M",
  asm: "A",
  evaluator: "E",
  finalEvaluator: "FE",
  training: "T",
  recurrentDue: "**",
  contractAtp: "*",
  stateInstructorOnly: "##",
};

export const CREW_KINDS = ["lead", "aa", "maffs"];
export const ONBOARD_KINDS = ["lat", "vlat", "seat", "scooper", "aa", "lead"];

export const POSITIONS = {
  lat: [
    { key: "pic", label: "Captain (PIC)" },
    { key: "fo", label: "First Officer" },
    { key: "fe", label: "Flight Engineer" },
    { key: "mech", label: "Mechanic", many: true },
  ],
  vlat: [
    { key: "pic", label: "Captain (PIC)" },
    { key: "fo", label: "First Officer" },
    { key: "fe", label: "Flight Engineer" },
    { key: "mech", label: "Mechanic", many: true },
  ],
  scooper: [
    { key: "pic", label: "Captain (PIC)" },
    { key: "fo", label: "First Officer" },
    { key: "mech", label: "Mechanic" },
    { key: "manager", label: "Manager" },
    { key: "managerTrainee", label: "Manager trainee" },
  ],
  seat: [
    { key: "pic", label: "Pilot (PIC)" },
    { key: "mech", label: "Mechanic or driver" },
  ],
  aa: [
    { key: "pic", label: "Pilot (PIC)" },
    { key: "atgs", label: "ATGS" },
  ],
  lead: [
    { key: "pic", label: "Pilot (PIC)" },
    { key: "aits", label: "AITS" },
    { key: "instructor", label: "Instructor" },
    { key: "aitsTrainee", label: "AITS trainee" },
  ],
};

export const STATUS = {
  av: { code: "AV", words: "Available" },
  a: { code: "A", words: "Available" },
  do: { code: "DO", words: "Day off" },
  tvl: { code: "TVL", words: "Travel" },
  mech: { code: "Mech", words: "Mechanical" },
  ana: { code: "ANA", words: "Available not assigned" },
  c: { code: "C", words: "Committed to other projects" },
  ua: { code: "UA", words: "Unavailable" },
  nr: { code: "NR", words: "No report" },
};

export const STATUS_ORDER = ["av", "do", "tvl", "mech", "ana", "c", "ua", "nr"];
export const UNAVAILABLE = new Set(["do", "tvl", "mech", "c", "ua"]);
export const AHEAD_MAX_DAYS = 14;
export const ASSIGN_START = "2000-01-01";

const INITIALS = /^(?:[A-Za-z]|[A-Za-z] [A-Za-z])$/;

export function isCrewKind(k) {
  return CREW_KINDS.includes(k);
}

export function splitsTail(k) {
  return k === "lead" || k === "aa" || k === "maffs";
}

export function initialsError(value) {
  if (value == null || value === "") return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > 3) return "Use initials only: one letter, or two letters with a space.";
  if (!INITIALS.test(text)) return "Use initials only: one letter, or two letters with a space.";
  return null;
}

export function cleanInitials(value) {
  if (value == null || value === "") return { text: "" };
  const text = String(value).trim().toUpperCase().replace(/\s+/g, " ");
  const error = initialsError(text);
  if (error) return { error };
  return { text };
}

export function emptyQuals() {
  return {
    lead: false,
    maffs: false,
    asm: false,
    evaluator: false,
    finalEvaluator: false,
    leadT: false,
    maffsT: false,
    asmT: false,
    evaluatorT: false,
    finalEvaluatorT: false,
    training: false,
    recurrentDue: false,
    contractAtp: false,
    stateInstructorOnly: false,
  };
}

export function cleanQuals(raw) {
  const q = emptyQuals();
  if (raw == null) return { q };
  if (typeof raw !== "object" || Array.isArray(raw)) return { error: "Qualifications must be a set of switches." };
  for (const key of QUAL_KEYS) {
    if (!(key in raw) || raw[key] == null) continue;
    if (typeof raw[key] !== "boolean") return { error: QUAL_WORDS[key] + " must be on or off." };
    q[key] = raw[key];
  }
  return { q };
}

export function anyTraineeQual(q) {
  return !!(q && (q.leadT || q.asmT || q.maffsT || q.evaluatorT || q.finalEvaluatorT));
}

/** Move old Training for and Contract ATP onto Q and T. Who counts must stay the same. */
export function migrateLeadQuals(q, trainFor) {
  const next = { ...emptyQuals(), ...(q || {}) };
  if (trainFor === "lead" && !next.lead) next.leadT = true;
  if (trainFor === "asm" && !next.asm) next.asmT = true;
  if (next.contractAtp && !next.asm) next.asm = true;
  if (next.contractAtp) next.contractAtp = false;
  if (anyTraineeQual(next)) next.training = true;
  if (next.lead && next.leadT) next.leadT = false;
  if (next.asm && next.asmT) next.asmT = false;
  if (next.maffs && next.maffsT) next.maffsT = false;
  if (next.evaluator && next.evaluatorT) next.evaluatorT = false;
  if (next.finalEvaluator && next.finalEvaluatorT) next.finalEvaluatorT = false;
  return next;
}

export function hasAits(onboard) {
  const aits = onboard && (onboard.aits || (onboard.positions && onboard.positions.aits));
  if (Array.isArray(aits)) return aits.some((row) => String(row || "").trim());
  return !!String(aits || "").trim();
}

export function todayRole(fl) {
  if (!fl || fl.k !== "lead") return null;
  if (fl.role === "hlco") return "hlco";
  const q = fl.q || {};
  const aits = hasAits(fl.onboard) || hasAits(fl);
  if (q.asm && aits) return "asm";
  if (q.lead) return "leadplane";
  if (q.training || anyTraineeQual(q)) return "training";
  return "unknown";
}

export function roleWords(role) {
  if (role === "asm") return "ASM";
  if (role === "leadplane") return "Lead";
  if (role === "training") return "In training";
  if (role === "hlco") return "HLCO";
  return "Lead or ASM not confirmed";
}

export const TRAINING_NOTE = "In training, confirm the instructor's qualifications with dispatch.";

function hyphenLead(n) {
  return n.length >= 2 ? n[0] + "-" + n.slice(1) : n;
}

/** Forest Service Lead numbers are spoken as Lead or Bravo. Other prefixes keep their letter. */
export function spokenCallSign(cs, role) {
  const text = String(cs || "");
  const match = /^L-(\d+)$/i.exec(text);
  if (!match) return text;
  const num = hyphenLead(match[1]);
  if (role === "asm") return "Bravo " + num;
  if (role === "leadplane") return "Lead " + num;
  return text;
}

export function supervisionLabel(fl) {
  if (!fl) return "";
  if (fl.role === "hlco") return (fl.id || "") + ", HLCO";
  if (fl.k === "aa") return (fl.id || "") + ", Air Attack";
  if (fl.k !== "lead") return fl.id || "";
  if (fl.leadShow) return fl.leadShow + (fl.leadRole === "asm" ? ", ASM" : fl.leadRole === "leadplane" ? ", Lead" : fl.leadWhy ? ", " + fl.leadWhy : "");
  const role = todayRole(fl);
  if (role === "training") {
    const instructor = (fl.onboard && fl.onboard.instructor) || "";
    return spokenCallSign(fl.id, role) + ", In training" + (instructor ? ", instructor " + instructor : "");
  }
  return spokenCallSign(fl.id, role) + ", " + roleWords(role);
}

export function canBeGreen(fl) {
  if (fl && fl.leadRole) return fl.leadRole === "leadplane" || fl.leadRole === "asm";
  const role = todayRole(fl);
  return role === "leadplane" || role === "asm";
}

export function maffsQualified(fl) {
  return !!(fl && fl.q && fl.q.maffs);
}

export function shipKey(row) {
  const hex = String(row && row.h || "").trim().toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return hex;
  const reg = String(row && row.r || "").trim().toUpperCase();
  return reg || "";
}

/** The calendar day on this clock. No zone means the phone or the server's own zone. */
export function phoneDay(when = new Date(), tz) {
  return new Intl.DateTimeFormat("en-CA", {
    ...(tz ? { timeZone: tz } : {}),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(when);
}

export function addDays(iso, days) {
  const when = new Date(String(iso) + "T12:00:00Z");
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

export function mapEndFromDays(start, days) {
  const n = Number(days);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isInteger(n) || n < 1) return "";
  return addDays(start, n - 1);
}

export function mapDaysFromEnd(start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return 0;
  return Math.round((Date.parse(end + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / 86400000) + 1;
}

export function rangesOverlap(a, b) {
  return a && b && a[0] <= b[1] && b[0] <= a[1];
}

function assignWhenMs(row, end) {
  if (!row) return null;
  if (end) {
    if (row.toAt != null && Number.isFinite(Number(row.toAt))) return Number(row.toAt);
    return null;
  }
  if (row.at != null && Number.isFinite(Number(row.at))) return Number(row.at);
  return null;
}

export function assignCovers(row, hex, day, whenMs) {
  if (String(row.h || "").toLowerCase() !== hex) return false;
  const ymd = String(day || "").slice(0, 10);
  const startAt = assignWhenMs(row, false);
  const endAt = assignWhenMs(row, true);
  if (whenMs != null) {
    if (startAt != null) {
      if (whenMs < startAt) return false;
    } else if (row.from && ymd && ymd < row.from) return false;
    if (endAt != null) {
      if (whenMs >= endAt) return false;
    } else if (row.to && ymd && ymd >= row.to) return false;
    return true;
  }
  if (row.from && ymd && ymd < row.from) return false;
  if (row.to && ymd && ymd >= row.to) return false;
  return true;
}

export function callSignOnDay(assigns, hex, day, fallback, whenMs) {
  const h = String(hex || "").toLowerCase();
  const ymd = String(day || "").slice(0, 10);
  const at = whenMs == null || whenMs === "" ? null : Number(whenMs);
  let found = null;
  for (const row of assigns || []) {
    if (!assignCovers(row, h, ymd, Number.isFinite(at) ? at : null)) continue;
    const rank = assignWhenMs(row, false) != null ? assignWhenMs(row, false) : Date.parse(String(row.from || ASSIGN_START) + "T00:00:00Z");
    const prev = found ? (assignWhenMs(found, false) != null ? assignWhenMs(found, false) : Date.parse(String(found.from || ASSIGN_START) + "T00:00:00Z")) : -Infinity;
    if (!found || rank >= prev) found = row;
  }
  return found ? found.cs : fallback || "";
}

export function callSignAt(assigns, hex, when, fallback) {
  const ms = when == null || when === "" ? null : (Number(when) < 1e12 ? Number(when) * 1000 : Number(when));
  let day = "";
  if (ms != null && Number.isFinite(ms)) {
    day = new Date(ms).toISOString().slice(0, 10);
  }
  return callSignOnDay(assigns, hex, day, fallback, ms);
}

export function currentAssign(assigns, cs) {
  let found = null;
  for (const row of assigns || []) {
    if (row.cs !== cs || row.to) continue;
    if (!found || String(row.from || "") >= String(found.from || "")) found = row;
  }
  return found;
}

export function tailHolder(assigns, hex, exceptCs) {
  const h = String(hex || "").toLowerCase();
  if (!h) return null;
  for (const row of assigns || []) {
    if (row.to) continue;
    if (String(row.h || "").toLowerCase() !== h) continue;
    if (exceptCs && row.cs === exceptCs) continue;
    return row.cs;
  }
  return null;
}

export function migrateSplit(fleet) {
  const ships = {};
  const crews = {};
  const assigns = [];
  for (const row of fleet || []) {
    if (!splitsTail(row.k)) continue;
    const key = shipKey(row);
    if (key) {
      ships[key] = {
        h: String(row.h || "").toLowerCase(),
        r: String(row.r || "").toUpperCase(),
        t: row.t || "",
        sil: row.sil || "",
        o: row.o || "",
        g: row.g || 0,
        spd: row.spd,
        su: row.su,
        delay: row.delay,
        color: row.color || "",
        k: row.k,
      };
    }
    crews[row.id] = {
      cs: row.id,
      kind: row.k,
      q: emptyQuals(),
      mp: row.mp,
      sc: row.sc,
      do: row.do,
      wk: row.wk,
      wkAdd: row.wkAdd,
      wkSkip: row.wkSkip,
      staff7: row.staff7,
      leadMatch: row.leadMatch,
      hb: row.hb,
      src: row.src,
      role: row.role === "hlco" ? "hlco" : undefined,
    };
    if (key) assigns.push({ cs: row.id, h: String(row.h || "").toLowerCase(), r: String(row.r || "").toUpperCase(), from: ASSIGN_START, to: null });
  }
  return { ships, crews, assigns };
}

const SHIP_FIELDS = ["h", "r", "t", "sil", "o", "g", "spd", "su", "delay", "color"];
const CREW_CAL = ["mp", "sc", "do", "wk", "wkAdd", "wkSkip", "staff7", "leadMatch", "hb", "src"];

export function aircraftId(ship) {
  const reg = String(ship && ship.r || "").trim().toUpperCase();
  if (reg) return reg;
  const hex = String(ship && ship.h || "").trim().toLowerCase();
  return hex || "";
}

export function isLeadPlane(row) {
  return !!row && row.k === "lead" && row.role !== "hlco";
}

function shipOffFields(ship) {
  const next = {};
  if (ship && ship.off) {
    next.aircraftOff = true;
    next.aircraftOffWhy = ship.offWhy || "";
    if (ship.offSince) next.aircraftOffSince = ship.offSince;
    if (ship.offUntil) next.aircraftOffUntil = ship.offUntil;
  }
  if (ship && ship.color) next.color = ship.color;
  return next;
}

export function resolveFleet(fleet, split) {
  if (!split || !split.crews) return (fleet || []).map((row) => ({ ...row }));
  const used = new Set();
  const out = [];
  for (const row of fleet || []) {
    if (!splitsTail(row.k)) {
      out.push({ ...row });
      continue;
    }
    const crew = split.crews[row.id] || { cs: row.id, kind: row.k, q: emptyQuals() };
    const assign = currentAssign(split.assigns, row.id);
    const ship = assign ? split.ships[assign.h] || split.ships[String(assign.r || "").toUpperCase()] : null;
    const leadPlane = (crew.kind || row.k) === "lead" && crew.role !== "hlco" && row.role !== "hlco";
    const next = { ...row, id: row.id, k: crew.kind || row.k };
    for (const key of CREW_CAL) {
      if (crew[key] != null) next[key] = crew[key];
      else delete next[key];
    }
    next.q = crew.q || emptyQuals();
    if (crew.role === "hlco") next.role = "hlco";
    else delete next.role;
    if (ship) {
      for (const key of SHIP_FIELDS) if (ship[key] != null && ship[key] !== "") next[key] = ship[key];
      if (assign.h) next.h = assign.h;
      if (assign.r) next.r = assign.r;
      used.add(shipKey(ship) || assign.h);
      if (leadPlane) {
        next.pilotId = row.id;
        next.aircraftId = aircraftId(ship) || aircraftId(assign);
        Object.assign(next, shipOffFields(ship));
        if (row.off) {
          next.pilotOff = true;
          next.pilotOffWhy = row.offWhy || "";
        }
      }
    } else {
      next.r = "";
      next.h = "";
      next.t = "";
      next.sil = "";
    }
    const role = todayRole(next);
    if (role === "asm" || role === "leadplane") next.role = role;
    out.push(next);
  }
  for (const [key, ship] of Object.entries(split.ships || {})) {
    if (used.has(key) || used.has(ship.h)) continue;
    const held = (split.assigns || []).some((row) => !row.to && (row.h === ship.h || row.r === ship.r));
    if (held) continue;
    const id = ship.r || key;
    if (out.some((row) => row.id === id)) continue;
    out.push({
      id,
      r: ship.r || "",
      h: ship.h || "",
      t: ship.t || "",
      sil: ship.sil || "",
      o: ship.o || "",
      g: ship.g || 0,
      v: false,
      k: ship.k === "aa" ? "aa" : "lead",
      spd: ship.spd,
      su: ship.su,
      delay: ship.delay,
      color: ship.color || "",
      aircraftId: aircraftId(ship) || id,
      loose: true,
      ...shipOffFields(ship),
    });
  }
  return out;
}

export function applyOverlaySplit(base, overlayFleet) {
  const split = migrateSplit(base);
  for (const row of overlayFleet || []) {
    if (!row || !splitsTail(row.k) || !row.id) continue;
    const crew = split.crews[row.id] || { cs: row.id, kind: row.k, q: emptyQuals() };
    crew.kind = row.k;
    for (const key of CREW_CAL) if (row[key] != null) crew[key] = row[key];
    if (row.q) crew.q = { ...emptyQuals(), ...row.q };
    split.crews[row.id] = crew;
    const key = shipKey(row);
    if (!key) {
      const open = currentAssign(split.assigns, row.id);
      if (open) open.to = ASSIGN_START;
      continue;
    }
    split.ships[key] = {
      ...(split.ships[key] || {}),
      h: String(row.h || "").toLowerCase(),
      r: String(row.r || "").toUpperCase(),
      t: row.t || (split.ships[key] && split.ships[key].t) || "",
      sil: row.sil || "",
      o: row.o || "",
      g: row.g || 0,
      spd: row.spd,
      su: row.su,
      delay: row.delay,
      color: row.color || (split.ships[key] && split.ships[key].color) || "",
      k: row.k,
    };
    const open = currentAssign(split.assigns, row.id);
    const hex = String(row.h || "").toLowerCase();
    const reg = String(row.r || "").toUpperCase();
    if (open) {
      open.h = hex;
      open.r = reg;
    } else split.assigns.push({ cs: row.id, h: hex, r: reg, from: ASSIGN_START, to: null });
  }
  return split;
}

export function cleanOnboard(kind, raw) {
  const spec = POSITIONS[kind] || [];
  const positions = {};
  if (raw == null) return { positions };
  if (typeof raw !== "object" || Array.isArray(raw)) return { error: "Crew positions must be a set of boxes." };
  for (const pos of spec) {
    const value = raw[pos.key];
    if (value == null || value === "") continue;
    if (pos.many) {
      const list = Array.isArray(value) ? value : [value];
      const cleaned = [];
      for (const item of list) {
        const one = cleanInitials(item);
        if (one.error) return { error: pos.label + ": " + one.error };
        if (one.text) cleaned.push(one.text);
      }
      if (cleaned.length) positions[pos.key] = cleaned;
      continue;
    }
    const one = cleanInitials(value);
    if (one.error) return { error: pos.label + ": " + one.error };
    if (one.text) positions[pos.key] = one.text;
  }
  return { positions };
}

export function crewOnDay(history, day) {
  const ymd = String(day || "").slice(0, 10);
  let found = null;
  for (const row of history || []) {
    if (!row || !row.starts || row.starts > ymd) continue;
    if (!found || row.starts > found.starts || (row.starts === found.starts && (row.entered || 0) >= (found.entered || 0))) found = row;
  }
  return found;
}

export function waitingCrews(history, day) {
  const ymd = String(day || "").slice(0, 10);
  return (history || []).filter((row) => row && row.starts > ymd).sort((a, b) => a.starts.localeCompare(b.starts));
}

export function monthDay(iso) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return String(iso || "");
  return months[+match[2] - 1] + " " + +match[3];
}

export function crewAgeText(entry) {
  if (!entry || !entry.enteredDay) return "";
  return "Crew entered " + monthDay(entry.enteredDay);
}

export function autoStatus(fl, day, flying) {
  if (flying) return "av";
  if (!fl) return "nr";
  const windows = fl.mp || [];
  const on = windows.some((range) => range[0] <= day && day <= range[1]);
  if (fl.do && fl.do.includes(day)) return "do";
  if (windows.length && !on) return "ua";
  if (on) return "av";
  return "nr";
}

export function statusWords(code) {
  const row = STATUS[code] || STATUS.nr;
  return row.words + " (" + row.code + ")";
}

export function parseCrewImport(text) {
  if (typeof text !== "string") return { error: "Choose a .json file." };
  if (new TextEncoder().encode(text).length > 1024 * 1024) return { error: "That file is over 1 MB." };
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { error: "That file is not valid JSON." };
  }
  if (!file || typeof file !== "object" || Array.isArray(file) || !Array.isArray(file.crews)) return { error: 'The file needs a "crews" list.' };
  if (!file.crews.length) return { error: "The file lists no crews." };
  if (file.crews.length > 500) return { error: "One import can hold at most 500 crews." };
  if (file.src != null && typeof file.src !== "string") return { error: "Source must be text." };
  if (file.asOf != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(file.asOf))) return { error: "asOf needs YYYY-MM-DD." };
  return { file };
}

const IMPORT_KIND = { lead: "lead", aa: "aa", airattack: "aa", "air attack": "aa", scooper: "scooper", lat: "lat", vlat: "vlat", seat: "seat", tanker: "lat", maffs: "maffs" };

export function importKindOf(raw) {
  const kind = String(raw || "").trim().toLowerCase();
  return IMPORT_KIND[kind] || "";
}

export function checkCrewImportRow(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Crew record is missing." };
  const cs = String(raw.cs || "").trim();
  if (!cs) return { error: "Call sign is required." };
  const kind = importKindOf(raw.kind);
  if (!kind) return { error: "Pick a kind." };
  const q = cleanQuals(raw.q);
  if (q.error) return q;
  const names = {};
  for (const key of ["pilot", "instructor", "aits", "aitsTrainee", "manager", "managerTrainee", "fo", "fe", "mech", "atgs"]) {
    if (raw[key] == null || raw[key] === "") continue;
    const one = cleanInitials(raw[key]);
    if (one.error) return { error: cs + ": " + one.error };
    names[key] = one.text;
  }
  let tail = "";
  let hex = "";
  if (raw.tail != null && raw.tail !== "") {
    tail = String(raw.tail).trim().toUpperCase();
    hex = hexForNNumber(tail);
  }
  return { record: { cs, kind, q: q.q, names, tail, hex, base: raw.base ? String(raw.base).trim().toUpperCase() : "" } };
}

export function planCrewImport(file, current) {
  const parsed = file && file.crews ? { file } : parseCrewImport(typeof file === "string" ? file : JSON.stringify(file || {}));
  if (parsed.error) return parsed;
  const src = String(parsed.file.src || "").trim();
  const asOf = parsed.file.asOf || "";
  const plan = { src, asOf, added: [], changed: [], same: [], problems: [] };
  const seen = new Set();
  parsed.file.crews.forEach((raw, index) => {
    const checked = checkCrewImportRow(raw);
    const cs = String(raw && raw.cs || "").trim();
    const row = { index, code: cs.slice(0, 40), name: cs.slice(0, 40) };
    if (checked.error) {
      plan.problems.push({ ...row, reason: checked.error });
      return;
    }
    if (seen.has(checked.record.cs.toUpperCase())) {
      plan.problems.push({ ...row, reason: checked.record.cs + " appears more than once in the file." });
      return;
    }
    seen.add(checked.record.cs.toUpperCase());
    const live = current && current[checked.record.cs];
    if (!live) {
      plan.added.push({ ...row, record: checked.record });
      return;
    }
    const sameQ = JSON.stringify(migrateLeadQuals(live.q, live.trainFor)) === JSON.stringify(migrateLeadQuals(checked.record.q, checked.record.trainFor));
    const sameTail = !checked.record.tail || String(live.r || "").toUpperCase() === checked.record.tail;
    const liveNames = live.onboard || {};
    const sameNames = ["pilot", "instructor", "aits", "aitsTrainee", "manager", "managerTrainee", "fo", "fe", "mech", "atgs"].every((key) => {
      const want = checked.record.names[key] || "";
      const got = key === "pilot" ? liveNames.pic || "" : liveNames[key] || "";
      const text = Array.isArray(got) ? got.join(" ") : String(got);
      return !want || text.toUpperCase() === want;
    });
    if (sameQ && sameTail && sameNames) plan.same.push(row);
    else plan.changed.push({ ...row, record: checked.record });
  });
  const claims = new Map();
  for (const raw of parsed.file.crews) {
    const checked = checkCrewImportRow(raw);
    if (checked.error || !checked.record.tail) continue;
    const tail = checked.record.tail;
    if (!claims.has(tail)) claims.set(tail, []);
    claims.get(tail).push(checked.record.cs);
  }
  plan.moves = [];
  for (const [tail, names] of claims) {
    if (names.length > 1) {
      for (const cs of names) plan.problems.push({ index: -1, code: cs, name: cs, reason: `${tail} is given to ${names.join(" and ")} in the file. Neither tail moves.` });
      continue;
    }
    const cs = names[0];
    const holder = Object.values(current || {}).find((row) => String(row.r || "").toUpperCase() === tail);
    if (holder && holder.id !== cs) plan.moves.push({ tail, from: holder.id, to: cs });
  }
  const blocked = new Set(plan.problems.filter((row) => /Neither tail moves/.test(row.reason)).map((row) => row.code));
  if (blocked.size) {
    plan.moves = plan.moves.filter((move) => !blocked.has(move.to) && !blocked.has(move.from));
  }
  return plan;
}
