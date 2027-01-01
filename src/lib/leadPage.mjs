/** Lead pilot page rules. Initials only. No phone numbers, emails, or full names. */
import { cleanInitials, phoneDay } from "./crews.mjs";

export const ORGS = {
  fs: { words: "Forest Service", call: "Bravo" },
  blm: { words: "U.S. Wildland Fire Service / BLM", call: "Kilo" },
  cal: { words: "Cal Fire", call: "Charlie" },
  ak: { words: "State of Alaska", call: "Alpha" },
  contract: { words: "Contract company", call: "" },
};

export const DAY_STATUS = {
  av: { words: "Available", code: "AV", color: "#3B6D11" },
  ana: { words: "Available, not assigned", code: "ANA", color: "#854F0B" },
  tvl: { words: "Travel", code: "TVL", color: "#185FA5" },
  do: { words: "Day off", code: "DO", color: "#5E5E5E" },
  c: { words: "Other project", code: "C", color: "#534AB7" },
  ua: { words: "Unavailable", code: "UA", color: "#A32D2D" },
  mech: { words: "Mechanical", code: "Mech", color: "#2C2C2C" },
};

export const SETUPS = [
  { id: 1, name: "Leadplane, just me", seats: [{ key: "left", seat: "Left seat", role: "pilot", kind: "pilot" }] },
  { id: 2, name: "Leadplane, trainee watching", seats: [{ key: "left", seat: "Left seat", role: "evaluator", kind: "pilot" }, { key: "right", seat: "Right seat", role: "trainee pilot", kind: "pilot", trainee: true }] },
  { id: 3, name: "Leadplane, trainee flying", seats: [{ key: "left", seat: "Left seat", role: "trainee pilot", kind: "pilot", trainee: true }, { key: "right", seat: "Right seat", role: "evaluator", kind: "pilot" }] },
  { id: 4, name: "ASM", seats: [{ key: "left", seat: "Left seat", role: "ATP", kind: "pilot" }, { key: "right", seat: "Right seat", role: "AITS", kind: "aits" }] },
  { id: 5, name: "ASM, AITS trainee, early training", seats: [{ key: "left", seat: "Left seat", role: "ATP", kind: "pilot" }, { key: "right", seat: "Right seat", role: "AITS trainee", kind: "aits", trainee: true }, { key: "extra", seat: "Extra person", role: "AITS evaluator", kind: "aits" }] },
  { id: 6, name: "ASM, AITS trainee, later training", seats: [{ key: "left", seat: "Left seat", role: "ATP, evaluator", kind: "pilot" }, { key: "right", seat: "Right seat", role: "AITS trainee", kind: "aits", trainee: true }] },
  { id: 7, name: "ASM, pilot trainee", seats: [{ key: "left", seat: "Left seat", role: "trainee pilot", kind: "pilot", trainee: true }, { key: "right", seat: "Right seat", role: "AITS", kind: "aits" }, { key: "extra", seat: "Extra person", role: "ATP evaluator", kind: "pilot" }] },
];

export function isLeadPage(fl) {
  return !!fl && fl.k === "lead" && fl.role !== "hlco" && !fl.loose;
}

export function defaultOrg(id) {
  const letter = String(id || "").trim().charAt(0).toUpperCase();
  if (letter === "K") return "blm";
  if (letter === "C") return "cal";
  if (letter === "A") return "ak";
  return "fs";
}

export function hyphenNumber(id) {
  const match = /^[A-Z]-(\d+)$/i.exec(String(id || ""));
  if (!match) return String(id || "");
  const n = match[1];
  return n.length >= 2 ? n[0] + "-" + n.slice(1) : n;
}

export function orgCall(profile, id) {
  const org = profile && profile.org ? profile.org : defaultOrg(id);
  if (org === "contract") return (ORGS[profile && profile.flyingFor] || ORGS.fs).call;
  return (ORGS[org] || ORGS.fs).call;
}

export function isAsmSetup(setup) {
  return setup >= 4 && setup <= 7;
}

export function traineeSeat(setup, seats, id) {
  const spec = SETUPS.find((row) => row.id === setup);
  if (!spec || !seats) return false;
  return spec.seats.some((seat) => seat.trainee && seats[seat.key] && seats[seat.key].id === id);
}

export function leadShown(fl) {
  if (!fl || fl.k !== "lead") return fl && fl.id ? fl.id : "";
  if (fl.leadShow) return fl.leadShow;
  const role = fl.leadRole || "";
  const num = hyphenNumber(fl.id);
  const trainee = fl.leadTrainee ? "T" : "";
  if (role === "asm") return orgCall(fl.leadOrg, fl.id) + " " + num + trainee;
  if (role === "leadplane" || role === "training") return "Lead " + num + trainee;
  return String(fl.id || "");
}

export function aloneRole(fl) {
  const q = (fl && fl.q) || {};
  const trainFor = (fl && fl.trainFor) || "";
  if (q.lead) return { role: "leadplane", why: "" };
  if (q.training && !q.leadT && !q.asmT && !trainFor) return { role: "", why: "In training with no qualified Leadplane is not counted." };
  if (!q.lead && (q.training || q.leadT || q.asmT || trainFor)) return { role: "", why: "A trainee with no trainer on board is never counted." };
  return { role: "", why: "The pilot does not have the Leadplane qual." };
}

export function shownCall(crew, shown, profiles, countedRole) {
  const id = shown || "";
  const profile = (profiles && profiles[id]) || { org: defaultOrg(id) };
  const trainee = crew ? traineeSeat(crew.setup, crew.seats, id) : false;
  const role = shownStyle(crew, countedRole) === "asm" ? "asm" : "leadplane";
  return leadShown({ id, k: "lead", leadRole: role, leadTrainee: trainee, leadOrg: profile });
}

function qualsOf(id, roster) {
  const row = roster && roster[id];
  return (row && row.q) || {};
}

function isEvaluator(q) {
  return !!(q && (q.evaluator || q.finalEvaluator));
}

function isAtp(q) {
  return !!(q && q.asm);
}

export function seatWarning(setup, seats, roster) {
  const spec = SETUPS.find((row) => row.id === setup);
  if (!spec) return "";
  const notes = [];
  for (const seat of spec.seats) {
    const who = seats && seats[seat.key];
    if (!who || who.other || !who.id) continue;
    const q = qualsOf(who.id, roster);
    if (/evaluator/i.test(seat.role) && !isEvaluator(q)) notes.push(who.id + " is not an evaluator.");
    if (/\bATP\b/.test(seat.role) && !seat.trainee && !isAtp(q) && seat.kind === "pilot") notes.push(who.id + " is not an ATP.");
  }
  return notes.join(" ");
}

export function countLead(crew, roster) {
  if (!crew || !crew.setup) return { role: "", why: "No crew setup is saved." };
  const setup = Number(crew.setup);
  const seats = crew.seats || {};
  const person = (key) => seats[key] || null;
  const known = (who) => who && who.id && !who.other && roster && roster[who.id];
  const q = (who) => (known(who) ? qualsOf(who.id, roster) : {});
  if (setup === 1) {
    const pilot = person("left");
    if (!known(pilot)) return { role: "", why: "The pilot is not a known Lead number." };
    const row = roster && roster[pilot.id];
    return aloneRole(row || { q: q(pilot) });
  }
  if (setup === 2 || setup === 3) {
    const evaluator = setup === 2 ? person("left") : person("right");
    const trainee = setup === 2 ? person("right") : person("left");
    if (!known(evaluator) || !isEvaluator(q(evaluator))) return { role: "", why: "The evaluator seat needs a mission evaluator." };
    if (!trainee) return { role: "", why: "The trainee seat is empty." };
    if (q(evaluator).lead) return { role: "leadplane", why: "" };
    return { role: "", why: "The qualified evaluator does not have the Leadplane qual." };
  }
  if (setup === 4 || setup === 5 || setup === 7) {
    const atp = setup === 7 ? person("extra") : person("left");
    const aits = setup === 5 ? person("extra") : person("right");
    if (!known(atp) || !isAtp(q(atp))) return { role: "", why: "ASM needs a qualified ATP." };
    if (!aits || aits.kind === "aits" && !String(aits.initials || "").trim() && !aits.other) return { role: "", why: "ASM needs a qualified AITS." };
    if (setup === 5 && (!aits || !aits.initials)) return { role: "", why: "The AITS evaluator seat is empty." };
    if (setup !== 5 && !(aits && (aits.initials || aits.id))) return { role: "", why: "ASM needs a qualified AITS." };
    if (setup === 4 || setup === 7) {
      if (aits.other || !aits.known) return { role: "", why: "An AITS typed through Other is not counted until someone else has saved them." };
    }
    if (setup === 5 && (aits.other || !aits.known)) return { role: "", why: "An AITS typed through Other is not counted until someone else has saved them." };
    return { role: "asm", why: "" };
  }
  if (setup === 6) {
    const pilot = person("left");
    if (!known(pilot)) return { role: "", why: "The pilot is not a known Lead number." };
    if (q(pilot).lead) return { role: "leadplane", why: "Setup 6 has no qualified AITS, so it is not counted as an ASM." };
    return { role: "", why: "Setup 6 has no qualified AITS, and the pilot does not have the Leadplane qual." };
  }
  return { role: "", why: "That setup is not known." };
}

export function qualifiedId(setup, seats) {
  if (setup === 2) return seats && seats.left && seats.left.id;
  if (setup === 3) return seats && seats.right && seats.right.id;
  if (setup === 7) return seats && seats.extra && seats.extra.id;
  return seats && seats.left && seats.left.id;
}

export function shownId(crew) {
  if (!crew) return "";
  if (crew.shown && String(crew.shown).includes(":")) return String(crew.shown).split(":")[0];
  if (crew.shown && /^[A-Z]-\d+$/i.test(String(crew.shown))) return String(crew.shown);
  return qualifiedId(crew.setup, crew.seats) || "";
}

export function aitsFilled(crew) {
  if (!crew) return false;
  const setup = Number(crew.setup);
  const seats = crew.seats || {};
  const seat = setup === 5 ? seats.extra : setup === 4 || setup === 6 || setup === 7 ? seats.right : null;
  return !!(seat && (String(seat.initials || "").trim() || seat.id));
}

export function shownStyle(crew, countedRole) {
  const raw = crew && crew.shown ? String(crew.shown) : "";
  if (raw.endsWith(":lead")) return "lead";
  if (raw.endsWith(":asm")) return "asm";
  if (aitsFilled(crew)) return "asm";
  return countedRole === "asm" ? "asm" : "lead";
}

export function automaticShown(crew, countedRole) {
  const id = qualifiedId(crew && crew.setup, crew && crew.seats) || "";
  if (!id) return "";
  return id + ":" + shownStyle({ ...crew, shown: "" }, countedRole);
}

/** The box 11 value to open on. A saved pick wins. A bare id gets the automatic style. */
export function openShownPick(saved, crew, countedRole) {
  const raw = String(saved || "");
  const auto = automaticShown(crew, countedRole);
  if (!raw) return auto;
  if (raw.includes(":")) return raw;
  const style = shownStyle({ ...crew, shown: "" }, countedRole);
  return raw + ":" + style;
}

export function shownChoices(crew, profiles) {
  if (!crew || !crew.setup) return [];
  const setup = Number(crew.setup);
  const seats = crew.seats || {};
  const qualified = qualifiedId(setup, seats);
  const trainee = setup === 2 ? seats.right && seats.right.id : setup === 3 || setup === 7 ? seats.left && seats.left.id : "";
  const ids = [qualified, trainee].filter(Boolean);
  const asm = setup >= 4;
  const out = [];
  const add = (id, style) => {
    const profile = (profiles && profiles[id]) || { org: defaultOrg(id) };
    const traineeSeatOn = traineeSeat(setup, seats, id);
    const words = leadShown({ id, k: "lead", leadRole: style === "asm" ? "asm" : "leadplane", leadTrainee: traineeSeatOn, leadOrg: profile });
    const value = id + ":" + style;
    if (!out.some((row) => row.words === words)) out.push({ value, id, style, words });
  };
  for (const id of ids) {
    if (asm) add(id, "asm");
    add(id, "lead");
  }
  return out;
}

/** Seat-list name for the setup picked right now. */
export function seatListName(id, setup, profile, initials, trainee) {
  const num = hyphenNumber(id);
  const mark = trainee ? "T" : "";
  const call = Number(setup) >= 4 ? orgCall(profile, id) : "Lead";
  const name = call + " " + num + mark;
  const letters = String(initials || "").replace(/\s+/g, "").toUpperCase();
  return letters ? name + " · " + letters : name;
}

export function orgWord(profile, id) {
  const org = profile && profile.org ? profile.org : defaultOrg(id);
  if (org === "contract") {
    const flying = ORGS[profile && profile.flyingFor] || ORGS.fs;
    return flying.call || flying.words;
  }
  return (ORGS[org] && (ORGS[org].call || ORGS[org].words)) || "";
}

/** When two names in a list match, add the organization to both. */
export function disambiguateNames(rows) {
  const counts = new Map();
  for (const row of rows || []) counts.set(row.name, (counts.get(row.name) || 0) + 1);
  return (rows || []).map((row) => {
    if ((counts.get(row.name) || 0) < 2) return row.name;
    const org = row.orgWord || "";
    const letters = String(row.initials || "").replace(/\s+/g, "").toUpperCase();
    return row.name + (org ? " · " + org : "") + (letters && !String(row.name).includes(letters) ? " · " + letters : "");
  });
}

export function compareLeadNumbers(a, b) {
  const left = /^[A-Z]-(\d+)$/i.exec(String(a || ""));
  const right = /^[A-Z]-(\d+)$/i.exec(String(b || ""));
  const na = left ? Number(left[1]) : Number.POSITIVE_INFINITY;
  const nb = right ? Number(right[1]) : Number.POSITIVE_INFINITY;
  if (na !== nb) return na - nb;
  return String(a || "").localeCompare(String(b || ""));
}

/** Words that find a Lead whatever they are flying as today. */
export function leadSearchBits(id, leadShow) {
  const text = String(id || "");
  const match = /^([A-Z])-(\d+)$/i.exec(text);
  if (!match) return [text, String(leadShow || "")];
  const letter = match[1].toUpperCase();
  const num = hyphenNumber(text);
  const calls = ["Lead", "Bravo", "Kilo", "Charlie", "Alpha"];
  return [
    text,
    text.replace("-", ""),
    letter + num,
    letter + "-" + num,
    num,
    num.replace("-", ""),
    ...calls.map((call) => call + " " + num),
    String(leadShow || ""),
  ];
}

export function parseTypedNumber(raw, leads) {
  const text = String(raw || "").trim();
  if (!text) return { text: "" };
  const plain = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const compact = plain.replace(/\s+/g, "");
  const digits = (compact.match(/(\d+)$/) || [])[1] || "";
  if (!digits) return { initials: text };
  const n = String(Number(digits));
  const letter = /^(k|kilo)|kilo|blm/.test(compact) || /\bkilo\b|\bblm\b/.test(plain) ? "K" : /^(c|charlie)|charlie|cal fire/.test(compact) || /\bcharlie\b/.test(plain) ? "C" : /^(a|alpha)|alpha|alaska/.test(compact) || /\balpha\b|\balaska\b/.test(plain) ? "A" : /^(l|lead|bravo)|lead|bravo|forest/.test(compact) || /\blead\b|\bbravo\b/.test(plain) ? "L" : "";
  const known = (leads || []).filter((row) => {
    const match = /^([A-Z])-(\d+)$/i.exec(row.id || row);
    if (!match) return false;
    if (String(Number(match[2])) !== n) return false;
    return !letter || match[1].toUpperCase() === letter;
  }).map((row) => row.id || row);
  if (known.length === 1) return { id: known[0] };
  if (known.length > 1) return { choices: known };
  const idLetter = letter || "L";
  return { id: idLetter + "-" + digits, unknown: true };
}

/** Tidy a tanker, air attack, or N-number. Leave other call signs as typed. */
export function tidyCallSign(raw, kind) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (kind === "n") {
    const up = text.toUpperCase().replace(/\s+/g, "");
    if (/^N?[0-9][0-9A-Z]*$/.test(up)) return up.startsWith("N") ? up : "N" + up;
    return text;
  }
  const compact = text.toUpperCase().replace(/\s+/g, "");
  if (/^T-?\d+$/.test(compact)) return "T-" + compact.replace(/^T-?/, "");
  if (kind === "aa" && /^AA-?[0-9A-Z]+$/.test(compact)) return compact.startsWith("AA-") || !/^AA\d/.test(compact) ? compact : compact;
  return text;
}

export function cleanLetter(value) {
  const text = String(value || "").trim().toUpperCase();
  if (!text) return { text: "" };
  if (!/^[A-Z]$/.test(text)) return { error: "Use one letter." };
  return { text };
}

export function cleanCompany(value) {
  const text = String(value || "").trim();
  if (text.length > 60) return { error: "Company name: 60 characters at most." };
  if (/[<>]/.test(text)) return { error: "Company name: use plain text." };
  return { text };
}

export function cleanLocText(value) {
  const text = String(value || "").trim();
  if (text.length > 40) return { error: "Location: 40 characters at most." };
  return { text };
}

export function cleanAits(value) {
  return cleanInitials(value);
}

export function dayAllowed(day, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const start = addIso(today, -365);
  const end = addIso(today, 730);
  return day >= start && day <= end;
}

export function trainingFlight(setup) {
  return setup === 2 || setup === 3 || setup === 5 || setup === 6 || setup === 7;
}

export function seatLabel(setup, key) {
  const labels = {
    1: { left: "Left seat, flying: Leadplane Pilot (LPIL)" },
    2: { left: "Left seat, flying: Leadplane Pilot (LPIL), evaluator", right: "Right seat: Leadplane Pilot (LPIL), trainee" },
    3: { left: "Left seat, flying: Leadplane Pilot (LPIL), trainee", right: "Right seat: Leadplane Pilot (LPIL), evaluator" },
    4: { left: "Left seat: Air Tactical Pilot (ATP)", right: "Right seat: Air Tactical Supervisor (AITS)" },
    5: { left: "Left seat: Air Tactical Pilot (ATP)", right: "Right seat: Air Tactical Supervisor (AITS), trainee", extra: "Extra person: Air Tactical Supervisor (AITS), evaluator" },
    6: { left: "Left seat: Air Tactical Pilot (ATP), evaluator", right: "Right seat: Air Tactical Supervisor (AITS), trainee" },
    7: { left: "Left seat, flying: Air Tactical Pilot (ATP), trainee", right: "Right seat: Air Tactical Supervisor (AITS)", extra: "Extra person: Air Tactical Pilot (ATP), evaluator" },
  };
  return (labels[setup] && labels[setup][key]) || "";
}

export function defaultSeats(setup, id, kind) {
  const spec = SETUPS.find((row) => row.id === setup);
  const seats = {};
  if (!spec) return seats;
  for (const seat of spec.seats) seats[seat.key] = seat.kind === "aits" ? { initials: "", kind: "aits" } : { id: "", kind: "pilot" };
  if (kind === "trainee" && setup === 2) seats.right = { id, kind: "pilot" };
  else if (kind === "trainee" && setup === 3) seats.left = { id, kind: "pilot" };
  else if (kind === "asmTrainee" && setup === 7) seats.left = { id, kind: "pilot" };
  else if (setup === 3) seats.right = { id, kind: "pilot" };
  else if (setup === 7) seats.extra = { id, kind: "pilot" };
  else seats.left = { id, kind: "pilot" };
  return seats;
}

export function monthTitle(ym) {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const match = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
  if (!match) return String(ym || "");
  return months[+match[2] - 1] + " " + match[1];
}

export function dayWords(iso) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return String(iso || "");
  return months[+match[2] - 1] + " " + +match[3];
}

export function dayRuns(changes) {
  const rows = [...(changes || [])].sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const runs = [];
  for (const row of rows) {
    const last = runs[runs.length - 1];
    if (last && last.status === (row.status || "") && addIso(last.to, 1) === row.day) last.to = row.day;
    else runs.push({ status: row.status || "", from: row.day, to: row.day });
  }
  const words = runs.map((run) => {
    const status = run.status ? (DAY_STATUS[run.status] && DAY_STATUS[run.status].words) || run.status : "Erase days";
    return status + " " + dayWords(run.from) + (run.from === run.to ? "" : " to " + dayWords(run.to));
  });
  if (words.length <= 3) return words.join("; ");
  return words.slice(0, 3).join("; ") + " and " + (words.length - 3) + " more";
}

export function addIso(iso, days) {
  const when = new Date(String(iso) + "T12:00:00Z");
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

export function eachDay(from, to) {
  const a = from < to ? from : to;
  const b = from < to ? to : from;
  const out = [];
  for (let day = a; day <= b; day = addIso(day, 1)) out.push(day);
  return out;
}

export function convertOldCrew(onboard, id) {
  if (!onboard) return { setup: 1, seats: { left: { id } }, certain: true };
  const pic = String(onboard.pic || "").trim();
  const aits = String(onboard.aits || "").trim();
  const instructor = String(onboard.instructor || "").trim();
  const trainee = String(onboard.aitsTrainee || "").trim();
  if (!aits && !instructor && !trainee) return { setup: 1, seats: { left: { id, initials: pic } }, certain: true };
  if (aits && !instructor && !trainee) return { setup: 4, seats: { left: { id, initials: pic }, right: { initials: aits, kind: "aits", known: true } }, certain: true };
  if (aits && trainee && !instructor) return { setup: 5, seats: { left: { id, initials: pic }, right: { initials: trainee, kind: "aits", known: true }, extra: { initials: aits, kind: "aits", known: true } }, certain: true };
  return { certain: false, onboard: { pic, aits, instructor, aitsTrainee: trainee } };
}

export function seatKeys(setup) {
  const spec = SETUPS.find((row) => row.id === setup);
  return spec ? spec.seats.map((seat) => seat.key) : [];
}

export function pilotIds(setup, seats) {
  const spec = SETUPS.find((row) => row.id === setup);
  if (!spec || !seats) return [];
  return spec.seats.filter((seat) => seat.kind === "pilot").map((seat) => seats[seat.key] && seats[seat.key].id).filter(Boolean);
}

export function localDay(when, tz) {
  return phoneDay(when, tz);
}
