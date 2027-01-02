import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { contractLogText, baseError, baseValueText, cleanBase, cleanName, cleanTail, daysOffLogText, hexForNNumber, importKind, jettisonFarError, kindWord, planImport, tailError } from "../src/lib/roster-rules.mjs";
import {
  applyOverlaySplit,
  autoStatus,
  aircraftId,
  callSignAt,
  callSignOnDay,
  isLeadPlane,
  cleanOnboard,
  cleanQuals,
  crewOnDay,
  currentAssign,
  emptyQuals,
  migrateSplit,
  monthDay,
  parseCrewImport,
  planCrewImport,
  resolveFleet,
  shipKey,
  splitsTail,
  STATUS,
  tailHolder,
  todayRole,
  waitingCrews,
  phoneDay,
  migrateLeadQuals,
} from "../src/lib/crews.mjs";
import { addIso, aloneRole, automaticShown, cleanCompany, cleanLetter, cleanLocText, convertOldCrew, countLead, DAY_STATUS, dayAllowed, dayRuns, defaultOrg, leadShown, orgWord, pilotIds, qualifiedId, seatKeys, SETUPS, shownCall, shownId, shownStyle, traineeSeat } from "../src/lib/leadPage.mjs";
import { crewTrainees } from "../src/lib/pilotLegs.mjs";
import { cleanInitials } from "../src/lib/crews.mjs";

const refuse = (status, error, extra = {}) => ({ error: { status, body: { ok: false, error, ...extra } } });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const DAY_MS = 86400000;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function distNM(a1, o1, a2, o2) {
  const rad = (d) => (d * Math.PI) / 180;
  const p1 = rad(a1);
  const p2 = rad(a2);
  const h = Math.sin(rad(a2 - a1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(o2 - o1) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.sqrt(h));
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

  let overlay = { rev: 0, fleet: {}, bases: {}, ships: {}, crews: {}, assigns: [], onboard: {}, status: {}, leads: {}, leadCrews: {}, crewSpans: [], legNotes: [], leadDaysMoved: false, editorLookMoved: false, pilotsPlanesMoved: false };
  let log = [];
  let saving = true;
  let warning = "";
  let chain = Promise.resolve();

  function dayText(day) {
    return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
  }

  function lastQualDay(id) {
    for (let i = log.length - 1; i >= 0; i--) {
      const row = log[i];
      if (row && row.key === id && /qual/i.test(String(row.summary || ""))) return denverDay(row.at);
    }
    return "";
  }

  function migrateLeadDays() {
    if (overlay.leadDaysMoved) return;
    overlay.leads = overlay.leads || {};
    for (const [id, row] of Object.entries(overlay.status || {})) {
      const rec = row && row.record;
      if (!rec || !rec.status) continue;
      const live = bundledFleet.find((item) => item.id === id);
      if (!live || live.k !== "lead") continue;
      const profile = (overlay.leads[id] && overlay.leads[id].record) || { days: {}, dayRev: {}, org: defaultOrg(id) };
      const days = { ...(profile.days || {}) };
      const start = rec.since || denverDay(nowMs());
      const status = rec.status === "a" ? "av" : rec.status;
      if (rec.until) {
        for (let day = start; day <= rec.until; day = addIso(day, 1)) days[day] = status;
        overlay.leads[id] = { v: row.v || 1, record: { ...profile, days, dayRev: profile.dayRev || {} } };
      } else {
        overlay.leads[id] = { v: row.v || 1, record: { ...profile, days, dayRev: profile.dayRev || {}, hold: { status, since: start } } };
      }
    }
    overlay.leadDaysMoved = true;
    if (existsSync(currentFile)) {
      try { writeAtomic(currentFile, JSON.stringify(overlay)); } catch { /* keep going with the moved days in memory */ }
    }
  }

  function migrateEditorLook() {
    if (overlay.editorLookMoved) return;
    overlay.crews = overlay.crews || {};
    const crewIds = new Set([...Object.keys(overlay.crews), ...bundledFleet.filter((row) => row.k === "lead").map((row) => row.id)]);
    for (const id of crewIds) {
      const crew = overlay.crews[id] || { cs: id, kind: "lead", q: (bundledFleet.find((row) => row.id === id) || {}).q || {} };
      const wasContract = !!(crew.q && crew.q.contractAtp);
      const next = migrateLeadQuals(crew.q, crew.trainFor);
      crew.q = next;
      overlay.crews[id] = crew;
      if (wasContract) {
        const profile = (overlay.leads[id] && overlay.leads[id].record) || { org: defaultOrg(id), days: {}, dayRev: {} };
        const chosen = profile.org && profile.org !== defaultOrg(id) ? profile.org : "";
        if (!chosen) {
          profile.org = "contract";
          profile.flyingFor = defaultOrg(id);
          overlay.leads[id] = { v: (overlay.leads[id] && overlay.leads[id].v) || 1, record: profile };
        }
      }
      delete crew.trainFor;
    }
    for (const [id, row] of Object.entries(overlay.status || {})) {
      const rec = row && row.record;
      if (!rec || rec.status !== "ua") continue;
      const live = bundledFleet.find((item) => item.id === id) || (overlay.fleet[id] && overlay.fleet[id].record);
      if (!live || live.k === "lead") continue;
      const bag = overlay.fleet[id] && overlay.fleet[id].record ? overlay.fleet[id].record : { ...live };
      bag.off = true;
      bag.offWhy = bag.offWhy || "";
      bag.offSince = rec.since || denverDay(nowMs());
      if (rec.until) bag.offUntil = rec.until;
      overlay.fleet[id] = { v: (overlay.fleet[id] && overlay.fleet[id].v) || row.v || 1, record: bag };
    }
    overlay.editorLookMoved = true;
    if (existsSync(currentFile)) {
      try { writeAtomic(currentFile, JSON.stringify(overlay)); } catch { /* keep the moved quals in memory */ }
    }
  }

  function migratePilotsPlanes() {
    if (overlay.pilotsPlanesMoved) return;
    const backupName = "kept-before-pilots-planes.json";
    const backupFile = join(root, backupName);
    try {
      mkdirSync(root, { recursive: true });
      if (existsSync(currentFile) && !existsSync(backupFile)) {
        writeAtomic(backupFile, readFileSync(currentFile, "utf8"));
      }
      const next = clone(overlay);
      const hadSplit = next.crewSplit === true && Array.isArray(next.assigns) && next.crews && next.ships;
      ensureSplit(next);
      next.ships = next.ships || {};
      next.crews = next.crews || {};
      next.assigns = next.assigns || [];
      const raw = [];
      const fleet = new Map(bundledFleet.map((row) => [row.id, clone(row)]));
      for (const [id, row] of Object.entries(next.fleet || {})) {
        if (!row || (row.record == null && !row.follow)) fleet.delete(id);
        else if (!row.follow) fleet.set(row.record.id || id, clone(row.record));
      }
      for (const row of fleet.values()) raw.push(row);
      if (!hadSplit) {
        for (const row of raw) {
          if (!row || row.k !== "lead" || row.role === "hlco") continue;
          const key = shipKey(row);
          if (!key) continue;
          const ship = next.ships[key] || next.ships[String(row.h || "").toLowerCase()] || next.ships[String(row.r || "").toUpperCase()] || {};
          next.ships[key] = {
            ...ship,
            h: String(row.h || ship.h || "").toLowerCase(),
            r: String(row.r || ship.r || "").toUpperCase(),
            t: ship.t || row.t || "",
            sil: ship.sil || row.sil || "",
            o: ship.o || row.o || "",
            g: ship.g || row.g || 0,
            spd: ship.spd != null ? ship.spd : row.spd,
            su: ship.su != null ? ship.su : row.su,
            delay: ship.delay != null ? ship.delay : row.delay,
            color: ship.color || row.color || "",
            k: "lead",
          };
          if (!currentAssign(next.assigns, row.id)) {
            next.assigns.push({ cs: row.id, h: String(row.h || "").toLowerCase(), r: String(row.r || "").toUpperCase(), from: "2000-01-01", to: null });
          }
        }
      }
      const openByHex = new Map();
      for (const row of next.assigns) {
        if (!row || row.to || !row.h) continue;
        const hex = String(row.h).toLowerCase();
        if (!openByHex.has(hex)) openByHex.set(hex, []);
        openByHex.get(hex).push(row);
      }
      const day = denverDay(nowMs());
      for (const [hex, rows] of openByHex) {
        if (rows.length < 2) continue;
        const members = new Set();
        for (const crew of Object.values(next.leadCrews || {})) {
          for (const id of crew.members || []) members.add(id);
        }
        const crewPair = rows.every((row) => members.has(row.cs)) && rows.length === 2;
        if (crewPair) continue;
        rows.sort((a, b) => String(b.from || "").localeCompare(String(a.from || "")) || Number(b.at || 0) - Number(a.at || 0));
        const keep = rows[0];
        for (const extra of rows.slice(1)) {
          const hadAircraft = !!(extra.h || extra.r);
          extra.to = day;
          extra.toAt = nowMs();
          if (!hadAircraft) continue;
          log.push({
            id: "upgrade-" + extra.cs,
            at: nowMs(),
            name: "Tanker TV",
            kind: "lead",
            key: extra.cs,
            action: "save",
            summary: spokenLead(extra.cs) + " · left with no aircraft because " + spokenLead(keep.cs) + " has " + (keep.r || hex),
            version: next.rev || 0,
          });
        }
      }
      next.pilotsPlanesMoved = true;
      overlay = next;
      if (existsSync(currentFile)) {
        writeAtomic(currentFile, JSON.stringify({ ...overlay, log }));
      }
    } catch (err) {
      if (existsSync(backupFile)) {
        try {
          writeAtomic(currentFile, readFileSync(backupFile, "utf8"));
          overlay = readJson(currentFile);
        } catch {
          // Keep the in-memory roster if the backup cannot be restored.
        }
      }
      warning = "The Lead pilot and aircraft upgrade did not finish. The old roster file was kept.";
    }
  }

  function crewFor(id) {
    for (const row of Object.values(overlay.leadCrews || {})) {
      if (row && Array.isArray(row.members) && row.members.includes(id)) return row;
    }
    return null;
  }

  function certainOldCrew(id, day) {
    const hist = overlay.onboard && overlay.onboard[id] && overlay.onboard[id].history;
    const current = crewOnDay(hist, day);
    const converted = convertOldCrew(current && current.positions, id);
    if (!converted.certain) return null;
    return { setup: converted.setup, seats: converted.seats, shown: "", members: [id], enteredDay: current && current.enteredDay, fromOld: true };
  }

  function assignOnly(nextOverlay, cs, r, h, day) {
    ensureSplit(nextOverlay);
    const hex = String(h || "").trim().toLowerCase();
    const reg = String(r || "").trim().toUpperCase();
    const open = currentAssign(nextOverlay.assigns, cs);
    if (!hex && !reg) {
      if (open) {
        open.to = day;
        open.toAt = nowMs();
      }
      return;
    }
    if (!open || String(open.h || "").toLowerCase() !== hex || String(open.r || "").toUpperCase() !== reg) {
      if (open) {
        open.to = day;
        open.toAt = nowMs();
      }
      nextOverlay.assigns.push({ cs, h: hex, r: reg, from: day, to: null, at: nowMs() });
    }
  }

  function heldTail(fleet, id) {
    const row = (fleet || []).find((item) => item.id === id || item.pilotId === id);
    if (row && (row.r || row.h) && !row.withPilot) return { r: row.r || "", h: row.h || "", t: row.t || "" };
    const assign = currentAssign(overlay.assigns, id);
    if (assign) return { r: assign.r || "", h: assign.h || "", t: "" };
    return { r: "", h: "", t: "" };
  }

  function findPilot(snap, id) {
    const plane = (snap.fleet || []).find((item) => item.id === id || item.pilotId === id);
    const pilot = (snap.pilots || []).find((item) => item.id === id);
    if (!pilot && !plane) return null;
    if (plane && plane.k === "lead" && plane.role !== "hlco" && !plane.loose) {
      return { ...plane, id, r: plane.r || (pilot && pilot.r) || "", h: plane.h || (pilot && pilot.h) || "" };
    }
    if (!pilot) return null;
    return {
      id,
      k: "lead",
      r: pilot.r || "",
      h: pilot.h || "",
      t: "",
      q: pilot.q,
      trainFor: pilot.trainFor,
      leadShow: pilot.leadShow,
      leadTrainee: pilot.leadTrainee,
      off: pilot.off,
      offWhy: pilot.offWhy,
      ms: pilot.ms,
      withPilot: pilot.withPilot,
    };
  }

  function callSignOf(id) {
    const snap = resolved();
    const names = (snap.pilots || []).map((row) => {
      const profile = (overlay.leads[row.id] && overlay.leads[row.id].record) || { org: defaultOrg(row.id) };
      return { id: row.id, name: row.leadShow || spokenLead(row.id), org: orgWord(profile, row.id) };
    });
    const mine = names.find((row) => row.id === id);
    const name = (mine && mine.name) || spokenLead(id);
    if (names.filter((row) => row.name === name).length < 2) return name;
    return name + (mine && mine.org ? " · " + mine.org : "");
  }

  function traineeThen(id, assign) {
    const snap = resolved();
    const pilot = (snap.pilots || []).find((row) => row.id === id);
    if (pilot && pilot.leadTrainee) return true;
    if (pilot && pilot.q && pilot.q.leadT && !pilot.q.lead) return true;
    const crew = crewFor(id);
    if (crew && traineeSeat(crew.setup, crew.seats, id)) return true;
    for (const span of overlay.crewSpans || []) {
      if (!(span.trainees || []).includes(id)) continue;
      if (assign && span.hex && assign.h && String(span.hex).toLowerCase() !== String(assign.h).toLowerCase()) continue;
      if (assign && span.from && assign.to && assign.to < span.from) continue;
      if (assign && span.to && assign.from && assign.from >= span.to) continue;
      return true;
    }
    return false;
  }

  function ownCall(id, traineeNow) {
    const snap = resolved();
    const pilot = (snap.pilots || []).find((row) => row.id === id);
    const profile = (overlay.leads[id] && overlay.leads[id].record) || { org: defaultOrg(id), flyingFor: "fs" };
    const trainee = traineeNow === true || traineeThen(id, null);
    const asm = !trainee && !!(pilot && pilot.q && pilot.q.asm && !pilot.q.lead);
    return leadShown({ id, k: "lead", leadRole: asm ? "asm" : trainee ? "training" : "leadplane", leadTrainee: trainee, leadOrg: profile });
  }

  function assignDayCovers(row, day) {
    if (!row || !day) return false;
    if (row.from && day < row.from) return false;
    if (row.to && day >= row.to) return false;
    return true;
  }

  function assignsOverlap(left, right) {
    if (!left || !right) return false;
    const leftHex = String(left.h || "").toLowerCase();
    const rightHex = String(right.h || "").toLowerCase();
    if (!leftHex || leftHex !== rightHex) return false;
    const leftStart = left.from || "2000-01-01";
    const rightStart = right.from || "2000-01-01";
    const leftEnd = left.to || "9999-12-31";
    const rightEnd = right.to || "9999-12-31";
    return leftStart < rightEnd && rightStart < leftEnd;
  }

  function historyLeadShow(assign, hex) {
    const own = ownCall(assign.cs, traineeThen(assign.cs, assign));
    const mates = new Set();
    for (const other of overlay.assigns || []) {
      if (!other || other.cs === assign.cs || !assignsOverlap(assign, other)) continue;
      mates.add(other.cs);
    }
    const day = denverDay(nowMs());
    for (const crew of Object.values(overlay.leadCrews || {})) {
      if (!crew || !(crew.members || []).includes(assign.cs)) continue;
      const entered = crew.enteredDay || "";
      const coversJoin = !assign.to && (!entered || assignDayCovers(assign, entered) || assignDayCovers(assign, day));
      if (!coversJoin) continue;
      const holder = (crew.members || []).find((member) => {
        const open = currentAssign(overlay.assigns, member);
        return open && String(open.h || "").toLowerCase() === String(hex || assign.h || "").toLowerCase();
      });
      if (!holder) continue;
      for (const member of crew.members || []) {
        if (member !== assign.cs) mates.add(member);
      }
    }
    if (!mates.size) return own;
    const people = [assign.cs, ...mates].map((id) => {
      const trainee = traineeThen(id, assign);
      return { id, name: ownCall(id, trainee), trainee };
    });
    people.sort((a, b) => Number(b.trainee) - Number(a.trainee) || String(a.name).localeCompare(String(b.name)));
    return people[0].name + " with " + people.slice(1).map((row) => row.name).join(" and ");
  }

  function staleClient(input) {
    return overlay.pilotsPlanesMoved && input && input.fromHttp && input.pilotsPlanes !== 1;
  }

  function rosterById() {
    const map = {};
    for (const row of bundledFleet) map[row.id] = { id: row.id, q: row.q || {} };
    for (const [id, crew] of Object.entries(overlay.crews || {})) map[id] = { id, q: (crew && crew.q) || (map[id] && map[id].q) || {}, trainFor: (crew && crew.trainFor) || "" };
    return map;
  }

  function knownAits() {
    const found = new Set();
    const add = (value) => {
      const text = String(value || "").trim().toUpperCase();
      if (text) found.add(text);
    };
    for (const row of Object.values(overlay.onboard || {})) {
      for (const entry of (row && row.history) || []) {
        const pos = entry && entry.positions;
        if (!pos) continue;
        add(pos.aits);
        add(pos.aitsTrainee);
      }
    }
    for (const crew of Object.values(overlay.leadCrews || {})) {
      for (const seat of Object.values((crew && crew.seats) || {})) {
        if (seat && seat.kind === "aits" && seat.known && seat.initials) add(seat.initials);
      }
    }
    return [...found].sort();
  }

  function isLeadId(id, fleet) {
    const row = (fleet || []).find((item) => item.id === id || item.pilotId === id);
    if (row && row.k === "lead" && row.role !== "hlco" && !row.loose) return true;
    if (bundledFleet.some((item) => item.id === id && item.k === "lead" && item.role !== "hlco")) return true;
    const crew = overlay.crews && overlay.crews[id];
    return !!(crew && crew.kind === "lead" && crew.role !== "hlco");
  }

  function leadTouch(ids, crewIds) {
    const leads = {};
    const crews = {};
    const fleet = {};
    const pilotCrews = {};
    for (const id of ids) {
      leads[id] = overlay.leads && overlay.leads[id] ? clone(overlay.leads[id]) : null;
      fleet[id] = overlay.fleet && overlay.fleet[id] ? clone(overlay.fleet[id]) : null;
      pilotCrews[id] = overlay.crews && overlay.crews[id] ? clone(overlay.crews[id]) : null;
    }
    for (const id of crewIds) crews[id] = overlay.leadCrews && overlay.leadCrews[id] ? clone(overlay.leadCrews[id]) : null;
    const fleetIds = Object.keys(fleet);
    return { leads, crews, fleet, pilotCrews, ships: clone(overlay.ships || {}), assigns: clone(overlay.assigns || []), assignsFor: assignsFor(overlay.assigns, fleetIds) };
  }

  function assignsFor(assigns, ids) {
    const set = new Set(ids);
    return (assigns || []).filter((row) => row && set.has(row.cs));
  }

  function touchChanged(entry) {
    const saved = entry.saved || {};
    for (const [id, version] of Object.entries(saved.leads || {})) {
      if (((overlay.leads[id] && overlay.leads[id].v) || 0) !== version) return true;
    }
    for (const [id, after] of Object.entries(saved.crews || {})) {
      if (JSON.stringify(overlay.leadCrews[id] || null) !== JSON.stringify(after || null)) return true;
    }
    for (const [id, version] of Object.entries(saved.fleet || {})) {
      if (((overlay.fleet[id] && overlay.fleet[id].v) || 0) !== version) return true;
    }
    const ids = Object.keys(saved.fleet || {});
    if (ids.length && JSON.stringify(assignsFor(overlay.assigns, ids)) !== JSON.stringify(saved.assignsFor || [])) return true;
    for (const [id, after] of Object.entries(saved.pilotCrews || {})) {
      if (JSON.stringify(overlay.crews[id] || null) !== JSON.stringify(after || null)) return true;
    }
    return false;
  }

  function restoreTouch(nextOverlay, touch) {
    for (const [id, row] of Object.entries(touch.leads || {})) {
      if (row) nextOverlay.leads[id] = clone(row);
      else delete nextOverlay.leads[id];
    }
    for (const [id, row] of Object.entries(touch.crews || {})) {
      if (row) nextOverlay.leadCrews[id] = clone(row);
      else delete nextOverlay.leadCrews[id];
    }
    for (const [id, row] of Object.entries(touch.fleet || {})) {
      if (row) nextOverlay.fleet[id] = clone(row);
      else delete nextOverlay.fleet[id];
    }
    for (const [id, row] of Object.entries(touch.pilotCrews || {})) {
      if (row) nextOverlay.crews[id] = clone(row);
      else delete nextOverlay.crews[id];
    }
    if (touch.assigns) nextOverlay.assigns = clone(touch.assigns);
    else {
      const ids = Object.keys(touch.fleet || {});
      if (ids.length) {
        const keep = (nextOverlay.assigns || []).filter((row) => !ids.includes(row.cs));
        nextOverlay.assigns = keep.concat(clone(touch.assignsFor || assignsFor(touch.assigns, ids)));
      }
    }
  }

  function applyDayChanges(prev, changes, today, rev) {
    const days = { ...(prev.days || {}) };
    const dayRev = { ...(prev.dayRev || {}) };
    const beforeDays = {};
    for (const change of changes) {
      const day = String(change.day || "");
      if (!dayAllowed(day, today)) return { error: "My days: that date is out of range." };
      const status = String(change.status || "");
      if (status && !DAY_STATUS[status]) return { error: "My days: pick a status." };
      if (Number(change.version || 0) !== Number(dayRev[day] || 0)) return { error: "Someone else changed " + day + " first.", conflict: true };
      beforeDays[day] = days[day] || "";
      if (status) days[day] = status;
      else delete days[day];
      dayRev[day] = rev;
    }
    const hold = prev.hold && changes.some((change) => String(change.day) >= today) ? undefined : prev.hold;
    return { days, dayRev, beforeDays, hold };
  }

  function shipDay(fl, extra) {
    const zone = extra && extra.zones && fl && fl.h ? extra.zones[String(fl.h).toLowerCase()] : "";
    if (zone) return phoneDay(new Date(nowMs()), zone);
    return dayText(extra && extra.day) || denverDay(nowMs());
  }

  function resolved(extra) {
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
    const versions = { fleet: {}, bases: {}, crews: {}, status: {}, onboard: {} };
    for (const [id, row] of Object.entries(overlay.fleet)) versions.fleet[id] = row.v || 0;
    for (const [code, row] of Object.entries(overlay.bases)) versions.bases[code] = row.v || 0;
    for (const [id, row] of Object.entries(overlay.crews || {})) versions.crews[id] = row.v || 0;
    for (const [id, row] of Object.entries(overlay.status || {})) versions.status[id] = row.v || 0;
    for (const [id, row] of Object.entries(overlay.onboard || {})) versions.onboard[id] = row.v || 0;
    const rawFleet = [...fleet.values()];
    const split = overlay.crewSplit
      ? { ships: overlay.ships || {}, crews: overlay.crews || {}, assigns: overlay.assigns || [] }
      : applyOverlaySplit(bundledFleet, rawFleet.filter((row) => splitsTail(row.k)));
    const resolvedFleet = resolveFleet(rawFleet, split).map((row) => {
      const pilotKey = row.pilotId || row.id;
      const day = shipDay(row, extra);
      const hist = overlay.onboard && overlay.onboard[pilotKey] && overlay.onboard[pilotKey].history;
      const current = crewOnDay(hist, day);
      const savedStatus = overlay.status && overlay.status[pilotKey] && overlay.status[pilotKey].record;
      const next = { ...row };
      if (next.k === "lead") next.q = migrateLeadQuals(next.q, next.trainFor);
      if (next.off && next.offUntil && next.offUntil < day) next.off = false;
      if (next.aircraftOff && next.aircraftOffUntil && next.aircraftOffUntil < day) next.aircraftOff = false;
      if (current && current.positions) next.onboard = current.positions;
      if (current) next.crewEntered = current.enteredDay;
      const waiting = waitingCrews(hist, day)[0];
      if (waiting) next.nextCrew = { starts: waiting.starts, positions: waiting.positions || {} };
      if (savedStatus && savedStatus.status && savedStatus.status !== "ua" && !(savedStatus.until && savedStatus.until < day)) {
        next.ms = savedStatus.status;
        if (savedStatus.since) next.statusSince = savedStatus.since;
        if (savedStatus.until) next.statusUntil = savedStatus.until;
      }
      if (next.off) {
        next.ms = "ua";
        if (next.offUntil) next.statusUntil = next.offUntil;
        else delete next.statusUntil;
      }
      if (next.k === "lead" && next.role !== "hlco" && !next.loose) {
        const profile = overlay.leads && overlay.leads[pilotKey] && overlay.leads[pilotKey].record;
        const square = profile && profile.days && profile.days[day];
        if (next.off) {
          next.ms = "ua";
          next.pilotOff = true;
          next.pilotOffWhy = next.offWhy || "";
          delete next.statusUntil;
        } else if (square) {
          next.ms = square;
          delete next.statusUntil;
        } else if (profile && profile.hold && day >= profile.hold.since) {
          next.ms = profile.hold.status;
          delete next.statusUntil;
        }
        next.trainFor = (overlay.crews[pilotKey] && overlay.crews[pilotKey].trainFor) || "";
        const crew = crewFor(pilotKey) || certainOldCrew(pilotKey, day);
        if (crew) {
          const counted = countLead(crew, rosterById(extra));
          const shown = shownId(crew) || pilotKey;
          const profiles = {};
          for (const [pid, item] of Object.entries(overlay.leads || {})) profiles[pid] = item && item.record;
          next.leadRole = counted.role;
          next.leadWhy = counted.why;
          next.leadShow = shownCall(crew, shown, profiles, counted.role);
          next.leadTrainee = traineeSeat(crew.setup, crew.seats, pilotKey);
          const mate = (crew.members || []).find((member) => member !== pilotKey);
          if (mate) next.crewMate = mate;
          if (shown !== pilotKey) {
            next.withPilot = shown;
            next.r = "";
            next.h = "";
            next.leadRole = "";
            delete next.role;
          } else if (counted.role === "asm" || counted.role === "leadplane") next.role = counted.role;
          else delete next.role;
        } else {
          const alone = aloneRole(next);
          next.leadRole = alone.role;
          next.leadWhy = alone.why;
          next.leadTrainee = !!(next.q && next.q.leadT && !next.q.lead);
          next.leadShow = leadShown({ id: pilotKey, k: "lead", leadRole: alone.role === "leadplane" ? "leadplane" : "training", leadTrainee: next.leadTrainee, leadOrg: profile || { org: defaultOrg(pilotKey) } });
          if (alone.role === "leadplane") next.role = "leadplane";
          else delete next.role;
        }
        if (next.aircraftOff) {
          next.ms = next.ms || "ua";
        }
      } else if (next.k === "lead" && next.loose) {
        next.leadShow = next.r || next.id;
        if (next.aircraftOff) {
          next.off = true;
          next.offWhy = next.aircraftOffWhy || "";
          next.ms = "ua";
        }
      } else if (next.k === "lead") {
        const role = todayRole(next);
        if (role === "asm" || role === "leadplane") next.role = role;
        else if (next.role !== "hlco") delete next.role;
      }
      return next;
    }).filter((row) => {
      if (row.k !== "lead" || row.role === "hlco" || row.loose) return true;
      if (row.withPilot) return true;
      return !!(row.r || row.h);
    });
    const pilots = [];
    const seenPilots = new Set();
    for (const row of rawFleet) {
      if (!row || row.k !== "lead" || row.role === "hlco") continue;
      seenPilots.add(row.id);
    }
    for (const id of Object.keys(split.crews || {})) {
      const crew = split.crews[id];
      if (!(crew && crew.kind === "lead" && crew.role !== "hlco")) continue;
      if (rawFleet.some((row) => row.id === id)) seenPilots.add(id);
      else if (overlay.fleet[id] && overlay.fleet[id].record) seenPilots.add(id);
    }
    for (const id of seenPilots) {
      const live = rawFleet.find((row) => row.id === id) || {};
      const crew = (split.crews && split.crews[id]) || {};
      const assign = currentAssign(split.assigns, id);
      const ship = assign ? (split.ships[assign.h] || split.ships[String(assign.r || "").toUpperCase()]) : null;
      const profile = (overlay.leads[id] && overlay.leads[id].record) || {};
      const day = dayText(extra && extra.day) || denverDay(nowMs());
      const plane = resolvedFleet.find((item) => item.pilotId === id || item.id === id);
      const shared = crewFor(id);
      const shown = shared ? (shownId(shared) || id) : id;
      const held = ship || (shared && shown !== id ? (() => {
        const other = currentAssign(split.assigns, shown);
        return other ? (split.ships[other.h] || split.ships[String(other.r || "").toUpperCase()]) : null;
      })() : null);
      const profiles = {};
      for (const [pid, item] of Object.entries(overlay.leads || {})) profiles[pid] = item && item.record;
      let leadShow = plane && plane.leadShow ? plane.leadShow : "";
      let leadTrainee = !!(crew.q && crew.q.leadT && !crew.q.lead);
      if (!leadShow) {
        const crewRow = shared || certainOldCrew(id, day);
        if (crewRow) {
          const counted = countLead(crewRow, rosterById(extra));
          const shownNow = shownId(crewRow) || id;
          leadShow = shownCall(crewRow, shownNow, profiles, counted.role);
          leadTrainee = traineeSeat(crewRow.setup, crewRow.seats, id);
        } else {
          const alone = aloneRole({ id, k: "lead", q: migrateLeadQuals(crew.q || live.q, crew.trainFor || live.trainFor), trainFor: crew.trainFor || live.trainFor });
          leadTrainee = !!(crew.q && crew.q.leadT && !crew.q.lead);
          leadShow = leadShown({ id, k: "lead", leadRole: alone.role === "leadplane" ? "leadplane" : alone.role === "asm" ? "asm" : "training", leadTrainee, leadOrg: profile.org ? profile : { org: defaultOrg(id) } });
        }
      }
      let first = profile.first || "";
      let last = profile.last || "";
      if (!first && !last) {
        const hist = overlay.onboard && overlay.onboard[id] && overlay.onboard[id].history;
        const current = crewOnDay(hist, day);
        const pic = String((current && current.positions && current.positions.pic) || "").trim().toUpperCase();
        const parts = pic.split(/\s+/).filter(Boolean);
        if (parts.length === 2 && parts[0].length === 1 && parts[1].length === 1) {
          first = parts[0];
          last = parts[1];
        } else if (parts.length === 1 && parts[0].length === 1) first = parts[0];
      }
      pilots.push({
        id,
        r: held ? (held.r || "") : "",
        h: held ? (held.h || "") : "",
        aircraftId: held ? aircraftId(held) : "",
        q: migrateLeadQuals(crew.q || live.q, crew.trainFor || live.trainFor),
        trainFor: crew.trainFor || "",
        leadShow,
        leadTrainee,
        org: profile.org || defaultOrg(id),
        flyingFor: profile.flyingFor || "fs",
        first,
        last,
        off: !!live.off,
        offWhy: live.offWhy || "",
        ms: plane && plane.pilotId === id ? plane.ms : (profile.days && profile.days[day]) || (profile.hold && day >= profile.hold.since ? profile.hold.status : ""),
        withPilot: shared && shown !== id ? shown : "",
      });
    }
    pilots.sort((a, b) => String(a.id).localeCompare(String(b.id), "en", { numeric: true }));
    return {
      rev: overlay.rev,
      fleet: resolvedFleet,
      bases: [...bases.values()],
      versions,
      assigns: clone(split.assigns || []),
      ships: clone(split.ships || {}),
      pilots,
      pilotsPlanesMoved: overlay.pilotsPlanesMoved === true,
    };
  }

  function rawFleetNow() {
    const fleet = new Map(bundledFleet.map((row) => [row.id, clone(row)]));
    for (const [id, row] of Object.entries(overlay.fleet)) {
      if (!row || (row.record == null && !row.follow)) fleet.delete(id);
      else if (!row.follow) fleet.set(row.record.id || id, clone(row.record));
    }
    return [...fleet.values()];
  }

  function syncCrewSpans(target) {
    if (!target) return;
    if (!Array.isArray(target.crewSpans)) target.crewSpans = [];
    if (!Array.isArray(target.legNotes)) target.legNotes = [];
    const day = denverDay(nowMs());
    const at = nowMs();
    const live = [];
    for (const crew of Object.values(target.leadCrews || {})) {
      if (!crew || !(crew.members || []).length) continue;
      const shown = shownId(crew) || crew.members[0];
      const assign = currentAssign(target.assigns, shown);
      if (!assign || !assign.h) continue;
      live.push({
        crewId: crew.id,
        members: [...crew.members].sort(),
        trainees: crewTrainees(crew),
        setup: Number(crew.setup) || 0,
        hex: String(assign.h).toLowerCase(),
        r: assign.r || "",
      });
    }
    for (const span of target.crewSpans) {
      if (!span || span.to) continue;
      const match = live.find((row) => row.crewId === span.crewId && row.hex === String(span.hex || "").toLowerCase() && row.members.join() === [...(span.members || [])].sort().join());
      if (!match) {
        span.to = day;
        span.toAt = at;
      }
    }
    for (const row of live) {
      const open = target.crewSpans.find((span) => span && !span.to && span.crewId === row.crewId && String(span.hex || "").toLowerCase() === row.hex);
      if (!open) target.crewSpans.push({ crewId: row.crewId, members: row.members, trainees: row.trainees, setup: row.setup, hex: row.hex, r: row.r, from: day, to: null, at });
      else {
        open.members = row.members;
        open.trainees = row.trainees;
        open.setup = row.setup;
        open.r = row.r;
      }
    }
  }

  function ensureSplit(target) {
    if (target.crewSplit && Array.isArray(target.assigns) && target.crews && target.ships) return;
    const raw = [];
    const fleet = new Map(bundledFleet.map((row) => [row.id, clone(row)]));
    for (const [id, row] of Object.entries(target.fleet || {})) {
      if (!row || (row.record == null && !row.follow)) fleet.delete(id);
      else if (!row.follow) fleet.set(row.record.id || id, clone(row.record));
    }
    for (const row of fleet.values()) raw.push(row);
    const split = applyOverlaySplit(bundledFleet, raw);
    target.ships = split.ships;
    target.crews = split.crews;
    target.assigns = split.assigns;
    target.onboard = target.onboard || {};
    target.status = target.status || {};
    target.crewSplit = true;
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
    if (!existsSync(currentFile)) {
      ensureSplit(overlay);
      return;
    }
    try {
      const saved = readJson(currentFile);
      if (!validOverlay(saved)) throw new Error("damaged");
      overlay = {
        rev: saved.rev,
        fleet: saved.fleet,
        bases: saved.bases,
        ships: saved.ships || {},
        crews: saved.crews || {},
        assigns: saved.assigns,
        onboard: saved.onboard || {},
        morning: saved.morning || {},
        status: saved.status || {},
        leads: saved.leads || {},
        leadCrews: saved.leadCrews || {},
        crewSpans: Array.isArray(saved.crewSpans) ? saved.crewSpans : [],
        legNotes: Array.isArray(saved.legNotes) ? saved.legNotes : [],
        leadDaysMoved: saved.leadDaysMoved === true,
        editorLookMoved: saved.editorLookMoved === true,
        crewSplit: saved.crewSplit === true,
        pilotsPlanesMoved: saved.pilotsPlanesMoved === true,
      };
      if (Array.isArray(saved.log)) log = saved.log;
      ensureSplit(overlay);
      if (!Array.isArray(overlay.crewSpans)) overlay.crewSpans = [];
      if (!Array.isArray(overlay.legNotes)) overlay.legNotes = [];
      syncCrewSpans(overlay);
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
        if (!Array.isArray(overlay.crewSpans)) overlay.crewSpans = [];
        if (!Array.isArray(overlay.legNotes)) overlay.legNotes = [];
        syncCrewSpans(overlay);
        warning = "The saved roster was damaged. The newest daily copy is in use.";
        try {
          writeAtomic(currentFile, JSON.stringify(overlay));
        } catch {
        holdSavingOff("The saved roster was damaged, and the daily copy could not be saved. Saving is off.");
        }
      } else {
        overlay = { rev: 0, fleet: {}, bases: {}, ships: {}, crews: {}, assigns: [], onboard: {}, status: {}, crewSpans: [], legNotes: [] };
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
    if (kind === "status") return overlay.status?.[key]?.v || 0;
    if (kind === "onboard") return overlay.onboard?.[key]?.v || 0;
    if (kind === "crew") return overlay.crews?.[key]?.v || 0;
    const bag = kind === "base" ? overlay.bases : overlay.fleet;
    return bag[key]?.v || 0;
  }

  function lastTouch(id) {
    for (let i = log.length - 1; i >= 0; i--) {
      const row = log[i];
      if (row.key === id) return row;
      if (Array.isArray(row.group) && row.group.some((item) => item.key === id)) return row;
    }
    return null;
  }

  function samePositions(a, b) {
    return JSON.stringify(a || {}) === JSON.stringify(b || {});
  }

  function rosterFields(live) {
    const keep = ["id", "r", "h", "sil", "t", "o", "g", "v", "k", "nia", "aktp", "mf", "role", "spd", "su", "delay", "mp", "do", "wk", "wkAdd", "wkSkip", "staff7", "leadMatch", "hb", "src", "sc", "off", "offWhy", "offSince", "offUntil"];
    const record = {};
    for (const key of keep) if (live[key] != null) record[key] = clone(live[key]);
    return record;
  }

  function applyCrewSave(nextOverlay, record, input, day) {
    ensureSplit(nextOverlay);
    const crew = nextOverlay.crews[record.id] || { cs: record.id, kind: record.k, q: emptyQuals() };
    crew.kind = record.k;
    for (const key of ["mp", "sc", "do", "wk", "wkAdd", "wkSkip", "staff7", "leadMatch", "hb", "src"]) {
      if (record[key] != null) crew[key] = record[key];
      else delete crew[key];
    }
    if (input.q) {
      const cleaned = cleanQuals(input.q);
      if (!cleaned.error) crew.q = cleaned.q;
    } else if (record.q) crew.q = { ...emptyQuals(), ...record.q };
    const trainFor = input && (input.trainFor === "lead" || input.trainFor === "asm" || input.trainFor === "") ? input.trainFor : record.trainFor;
    if (trainFor === "lead" || trainFor === "asm" || trainFor === "") crew.trainFor = trainFor;
    if (record.role === "hlco") crew.role = "hlco";
    nextOverlay.crews[record.id] = crew;
    const hex = String(record.h || "").trim().toLowerCase();
    const reg = String(record.r || "").trim().toUpperCase();
    const key = shipKey(record);
    if (key) {
      const openNow = currentAssign(nextOverlay.assigns, record.id);
      const prevKey = openNow ? shipKey({ h: openNow.h, r: openNow.r }) : "";
      const prevShip = prevKey ? nextOverlay.ships[prevKey] : null;
      const known = nextOverlay.ships[key] || nextOverlay.ships[hex] || nextOverlay.ships[reg] || null;
      const tailChanged = !openNow || String(openNow.h || "") !== hex || String(openNow.r || "").toUpperCase() !== reg;
      const sameShip = (left, right) => ["t", "sil", "o", "spd", "delay"].every((field) => String(left?.[field] ?? "") === String(right?.[field] ?? ""));
      const stale = tailChanged && known && prevShip && sameShip(record, prevShip) && !sameShip(record, known);
      const base = stale ? known : record;
      const keep = (field, fallback) => {
        const submitted = base[field];
        if (tailChanged && known && (submitted == null || submitted === "") && known[field] != null && known[field] !== "") return known[field];
        return submitted == null || submitted === "" ? fallback : submitted;
      };
      if (!(record.k === "lead" && record.role !== "hlco" && input && input.pilotOnly)) {
        nextOverlay.ships[key] = {
          h: hex,
          r: reg,
          t: keep("t", "") || "",
          sil: keep("sil", "") || "",
          o: keep("o", "") || "",
          g: base.g || (tailChanged && known ? known.g || 0 : 0),
          spd: keep("spd", undefined),
          su: keep("su", undefined),
          delay: keep("delay", undefined),
          color: keep("color", (known && known.color) || "") || "",
          k: record.k,
          off: known && known.off,
          offWhy: known && known.offWhy,
          offSince: known && known.offSince,
          offUntil: known && known.offUntil,
        };
      }
    }
    const when = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : day;
    const open = currentAssign(nextOverlay.assigns, record.id);
    const holder = hex ? tailHolder(nextOverlay.assigns, hex, record.id) : null;
    if (holder) {
      const other = currentAssign(nextOverlay.assigns, holder);
      if (other) {
        other.to = when;
        other.toAt = nowMs();
      }
    }
    if (!key) {
      if (open) {
        open.to = when;
        open.toAt = nowMs();
      }
      return;
    }
    if (!open || open.h !== hex || open.r !== reg) {
      if (open) {
        open.to = when;
        open.toAt = nowMs();
      }
      nextOverlay.assigns.push({ cs: record.id, h: hex, r: reg, from: when, to: null, at: nowMs() });
    }
  }

  function recordOf(kind, key) {
    const now = resolved();
    if (kind === "base") return now.bases.find((row) => row.c === key) || null;
    return now.fleet.find((row) => row.id === key) || now.fleet.find((row) => row.aircraftId === key || row.r === key) || null;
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
    if (typeof value === "object") return "changed";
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
      if (["ms", "statusSince", "statusUntil", "updatedAt", "updatedBy", "onboard", "crewEntered", "nextCrew", "q", "role", "loose", "leadShow", "leadRole", "leadTrainee", "leadOrg", "leadWhy", "withPilot", "leadDays"].includes(key)) continue;
      if ((left && typeof left === "object" && !Array.isArray(left)) || (right && typeof right === "object" && !Array.isArray(right))) continue;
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

  function statusLogText(write) {
    if (!write || !write.status) return "Automatic";
    const words = write.status === "tvl" ? "Travel" : (STATUS[write.status] && STATUS[write.status].words) || write.status;
    return write.until ? `${words} until ${monthDay(write.until)}` : words;
  }

  function daySig(fleet) {
    const text = (fleet || []).map((row) => [row.id, row.ms || "", row.statusUntil || "", row.crewEntered || "", JSON.stringify(row.onboard || null), JSON.stringify(row.nextCrew || null)].join(",")).join(";");
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16);
  }

  function summary(kind, before, after) {
    const label = kind === "base" ? (after?.c || before?.c || "") : (after?.id || before?.id || "");
    if (!before && after) return `${label} · added`;
    if (before && !after) return `${label} · removed`;
    if (kind === "fleet" && before && after && before.id !== after.id) return `${before.id} · renamed to ${after.id}`;
    if (kind === "base" && before && after && before.c !== after.c) return `${before.c} · code changed to ${after.c}`;
    const fields = changedFields(before, after).filter((field) => !/^(off|offWhy|offSince|offUntil|latitude|longitude|jettison area) · /.test(field));
    return `${label} · ${fields.join("; ") || "changed"}`;
  }

  function moveSummary(kind, before, after) {
    if (kind !== "base" || !before || !after) return "";
    const bits = [];
    if (Number.isFinite(before.la) && Number.isFinite(after.la)) {
      const moved = distNM(before.la, before.lo, after.la, after.lo);
      if (moved >= 0.05) bits.push(`moved ${moved.toFixed(1)} NM`);
    }
    const oldJa = before.ja || [];
    const newJa = after.ja || [];
    const n = Math.max(oldJa.length, newJa.length);
    for (let i = 0; i < n; i++) {
      const a = oldJa[i];
      const b = newJa[i];
      if (a && b) {
        const moved = distNM(a.la, a.lo, b.la, b.lo);
        if (moved >= 0.05) bits.push(`jettison area ${i + 1} moved ${moved.toFixed(1)} NM`);
      } else if (!a && b) bits.push(`jettison area ${i + 1} added`);
      else if (a && !b) bits.push(`jettison area ${i + 1} removed`);
    }
    return bits.length ? `${after.c || before.c} · ${bits.join("; ")}` : "";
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

  async function commit(mutator, extra) {
    if (!saving) return { status: 503, body: { ok: false, error: warning || "Saving is off." } };
    const before = resolved(extra);
    const nextOverlay = clone(overlay);
    const nextLog = clone(log);
    const result = mutator(nextOverlay, nextLog, before);
    if (result.error) return result.error;
    syncCrewSpans(nextOverlay);
    let keptLog;
    try {
      keptLog = persist(nextOverlay, nextLog);
    } catch {
      return { status: 500, body: { ok: false, error: "Not saved. The disk did not accept the change." } };
    }
    overlay = nextOverlay;
    log = keptLog;
    const after = resolved(extra);
    return {
      status: 200,
      body: { ok: true, rev: overlay.rev, fleet: after.fleet, bases: after.bases, versions: after.versions, assigns: after.assigns, pilots: after.pilots, ships: after.ships, pilotsPlanesMoved: after.pilotsPlanesMoved, daySig: daySig(after.fleet) },
      history: basesChangedForHistory(before.bases, after.bases),
      tracking: true,
    };
  }

  load();
  ensureSplit(overlay);
  migrateLeadDays();
  migrateEditorLook();
  migratePilotsPlanes();

  return {
    snapshot(extra) {
      const snap = resolved(extra);
      return { ...snap, daySig: daySig(snap.fleet), warning, saving };
    },
    callSignOn(hex, day, fallback, whenMs) {
      return callSignOnDay(overlay.assigns || [], hex, day, fallback, whenMs);
    },
    previewCrews(input) {
      const parsed = parseCrewImport(typeof input.file === "string" ? input.file : JSON.stringify(input.file || input));
      if (parsed.error) return { status: 400, body: { ok: false, error: parsed.error } };
      const now = resolved();
      const current = {};
      for (const row of now.fleet) current[row.id] = row;
      const plan = planCrewImport(parsed.file, current);
      if (plan.error) return { status: 400, body: { ok: false, error: plan.error } };
      return { status: 200, body: { ok: true, plan } };
    },
    importCrews(input) {
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        const named = cleanName(input.name);
        if (named.error) return refuse(400, named.error);
        const parsed = parseCrewImport(typeof input.file === "string" ? input.file : JSON.stringify(input.file || {}));
        if (parsed.error) return refuse(400, parsed.error);
        const current = {};
        for (const row of before.fleet) current[row.id] = row;
        const plan = planCrewImport(parsed.file, current);
        if (plan.error) return refuse(400, plan.error);
        const picks = Array.isArray(input.picks) ? input.picks : plan.added.concat(plan.changed).map((row) => row.index);
        const asOf = parsed.file.asOf || denverDay(nowMs());
        ensureSplit(nextOverlay);
        const beforeSnap = {
          crews: clone(nextOverlay.crews),
          ships: clone(nextOverlay.ships),
          assigns: clone(nextOverlay.assigns),
          onboard: clone(nextOverlay.onboard),
          morning: clone(nextOverlay.morning || {}),
          status: clone(nextOverlay.status || {}),
          fleet: clone(nextOverlay.fleet),
        };
        const group = [];
        for (const index of picks) {
          const raw = parsed.file.crews[index];
          const checked = plan.added.concat(plan.changed).find((row) => row.index === index);
          if (!checked) continue;
          const rec = checked.record;
          let live = before.fleet.find((row) => row.id === rec.cs);
          if (!live) {
            live = { id: rec.cs, r: rec.tail || "", h: rec.hex || "", t: rec.kind === "lead" ? "Leadplane" : rec.kind === "aa" ? "Air Attack" : "", o: "", g: 0, v: rec.kind === "vlat", k: rec.kind === "maffs" ? "lat" : rec.kind };
            nextOverlay.fleet[rec.cs] = { v: (nextOverlay.rev || 0) + 1, record: live };
          }
          if (splitsTail(live.k) || rec.kind === "lead" || rec.kind === "aa") {
            const crew = nextOverlay.crews[rec.cs] || { cs: rec.cs, kind: rec.kind === "aa" ? "aa" : "lead", q: emptyQuals() };
            crew.q = migrateLeadQuals(rec.q, rec.trainFor);
            if (rec.q && rec.q.contractAtp) {
              const profile = (nextOverlay.leads[rec.cs] && nextOverlay.leads[rec.cs].record) || { org: defaultOrg(rec.cs), days: {}, dayRev: {} };
              const chosen = profile.org && profile.org !== defaultOrg(rec.cs) ? profile.org : "";
              if (!chosen) {
                profile.org = "contract";
                profile.flyingFor = defaultOrg(rec.cs);
                nextOverlay.leads[rec.cs] = { v: (nextOverlay.leads[rec.cs] && nextOverlay.leads[rec.cs].v) || 1, record: profile };
              }
            }
            crew.kind = rec.kind === "aa" ? "aa" : crew.kind || "lead";
            nextOverlay.crews[rec.cs] = crew;
            if (rec.tail) {
              const hex = rec.hex || hexForNNumber(rec.tail);
              const key = hex || rec.tail;
              if (!nextOverlay.ships[key]) nextOverlay.ships[key] = { h: hex, r: rec.tail, t: live.t || "", o: live.o || "", g: 0, k: live.k };
              const blocked = (plan.problems || []).some((row) => String(row.reason || "").includes(rec.tail) && /Neither tail moves/.test(row.reason));
              if (!blocked) {
                const holder = hex ? tailHolder(nextOverlay.assigns, hex, rec.cs) : null;
                if (holder) {
                  const other = currentAssign(nextOverlay.assigns, holder);
                  if (other) other.to = asOf;
                }
                const open = currentAssign(nextOverlay.assigns, rec.cs);
                if (!open || open.h !== hex) {
                  if (open) open.to = asOf;
                  nextOverlay.assigns.push({ cs: rec.cs, h: hex, r: rec.tail, from: asOf, to: null });
                }
              }
            }
          }
          const positions = {};
          if (rec.names.pilot) positions.pic = rec.names.pilot;
          if (rec.names.instructor) positions.instructor = rec.names.instructor;
          if (rec.names.aits) positions.aits = rec.names.aits;
          if (rec.names.aitsTrainee) positions.aitsTrainee = rec.names.aitsTrainee;
          if (rec.names.manager) positions.manager = rec.names.manager;
          if (rec.names.managerTrainee) positions.managerTrainee = rec.names.managerTrainee;
          if (Object.keys(positions).length) {
            const prev = nextOverlay.onboard[rec.cs] || { history: [] };
            const history = clone(prev.history || []);
            history.push({ starts: asOf, entered: nowMs(), enteredDay: asOf, positions });
            nextOverlay.onboard[rec.cs] = { v: (nextOverlay.rev || 0) + 1, history };
          }
          group.push({ key: rec.cs, text: `${rec.cs} · imported` });
        }
        if (!group.length) return refuse(400, "Those crews already match.");
        nextOverlay.rev += 1;
        nextLog.push({
          id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "crew", key: "", action: "import",
          before: beforeSnap, after: null, group, summary: `Imported ${group.length} crew${group.length === 1 ? "" : "s"}`, version: nextOverlay.rev,
        });
        return {};
      }));
    },
    autoStatus,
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
      const day = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : "";
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        const kind = input.kind === "base" ? "base" : "fleet";
        if (kind !== "base" && input.record && input.record.q && !input.q) input.q = input.record.q;
        if (input.q) {
          const quals = cleanQuals(input.q);
          if (quals.error) return { error: { status: 400, body: { ok: false, error: quals.error } } };
          input.q = quals.q;
        }
        const cleaned = kind === "base" ? cleanBase(input.record) : cleanTail(input.record);
        if (cleaned.error) return { error: { status: 400, body: { ok: false, error: cleaned.error } } };
        const record = kind === "base" ? cleaned.base : cleaned.tail;
        const key = String(input.key || (kind === "base" ? record.c : record.id));
        const version = Number(input.version || 0);
        const liveVersion = currentVersion(kind, key);
        if (version !== liveVersion) {
          return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind } } };
        }
        let othersFleet = before.fleet.filter((row) => row.id !== key);
        if (kind === "fleet" && splitsTail(record.k) && record.h) {
          const holder = tailHolder((overlay.assigns || []), record.h, record.id);
          if (holder) othersFleet = othersFleet.filter((row) => row.id !== holder && String(row.h || "").toLowerCase() !== String(record.h).toLowerCase());
        }
        const othersBases = before.bases.filter((row) => row.c !== key);
        const problem = kind === "base" ? baseError(record, othersBases) : tailError(record, othersFleet);
        if (problem) return { error: { status: 400, body: { ok: false, error: problem } } };
        const day = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : denverDay(nowMs());
        if (kind === "base") {
          const far = jettisonFarError(record, input.jaFar);
          if (far) return refuse(400, far);
          const prevBase = before.bases.find((row) => row.c === key);
          if (prevBase && Number.isFinite(prevBase.la) && Number.isFinite(record.la)) {
            const moved = distNM(prevBase.la, prevBase.lo, record.la, record.lo);
            if (moved > 1 && input.confirmMove !== true) {
              return refuse(409, `This moves ${record.c} ${moved.toFixed(1)} NM. Tanker ETAs and distances to every fire will change. Save it?`, { confirmMove: true, moved });
            }
            if (moved > 0.0005) {
              record.bf = false;
            }
          }
          if (record.off) {
            record.offSince = record.offSince || (prevBase && prevBase.offSince) || day;
          }
        }
        const nextCount = kind === "fleet" ? othersFleet.length + 1 : before.fleet.length;
        if (nextCount > 400) return { error: { status: 400, body: { ok: false, error: "The roster can have at most 400 aircraft." } } };
        const bag = kind === "base" ? nextOverlay.bases : nextOverlay.fleet;
        const beforeRecord = recordOf(kind, key);
        if (kind === "fleet" && splitsTail(record.k)) {
          ensureSplit(nextOverlay);
          const hex = String(record.h || "").toLowerCase();
          const holder = hex ? tailHolder(nextOverlay.assigns, hex, record.id) : null;
          if (holder && input.moveTail !== true) {
            const tailName = record.r || record.h;
            return { error: { status: 409, body: { ok: false, moveTail: true, from: holder, to: record.id, tail: tailName, error: `Move ${tailName} from ${holder} to ${record.id}? ${holder} will have no aircraft.` } } };
          }
        }
        if (kind === "fleet" && record.off) record.offSince = record.offSince || (beforeRecord && beforeRecord.offSince) || day;
        let crewWrite = null;
        let crewRemove = "";
        if (kind === "fleet" && input.crewRemove) {
          const starts = String(input.crewRemove || "");
          if (!/^\d{4}-\d{2}-\d{2}$/.test(starts) || starts <= day) return refuse(400, "Starts on: that crew is not a later crew.");
          const crewVersion = Number(input.crewVersion || 0);
          if (crewVersion !== currentVersion("onboard", key)) {
            return refuse(409, "Someone else changed this crew first.", { conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind });
          }
          const history = nextOverlay.onboard[key]?.history || [];
          if (!history.some((row) => row && row.starts === starts)) return refuse(400, "Starts on: that later crew is not saved.");
          crewRemove = starts;
        }
        if (kind === "fleet" && input.crew) {
          const crewVersion = Number(input.crewVersion || 0);
          if (crewVersion !== currentVersion("onboard", key)) {
            return refuse(409, "Someone else changed this crew first.", { conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind });
          }
          const cleaned = cleanOnboard(record.k === "vlat" ? "vlat" : record.k, input.crew.positions || {});
          if (cleaned.error) return refuse(400, cleaned.error);
          const starts = input.crew.starts && /^\d{4}-\d{2}-\d{2}$/.test(input.crew.starts) ? input.crew.starts : day;
          const liveCrew = crewOnDay(nextOverlay.onboard[key]?.history, day);
          if (!liveCrew || !samePositions(liveCrew.positions, cleaned.positions) || (liveCrew.starts !== starts && !samePositions(liveCrew.positions, cleaned.positions))) {
            if (!liveCrew || !samePositions(liveCrew.positions, cleaned.positions)) crewWrite = { starts, positions: cleaned.positions };
          }
        }
        let statusWrite = null;
        if (kind === "fleet" && input.status) {
          const code = String(input.status.status || "");
          const until = String(input.status.until || "");
          if (code && !["av", "a", "do", "tvl", "mech", "ana", "c", "ua", "nr"].includes(code)) return refuse(400, "Status: pick a status.");
          if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return refuse(400, "Until: use a real date.");
          const prev = nextOverlay.status[key]?.record || { status: "", until: "" };
          if ((prev.status || "") !== code || (prev.until || "") !== until) statusWrite = { status: code, until, since: code && code !== prev.status ? day : prev.since || day };
        }
        const qualsChanged = kind === "fleet" && input.q && JSON.stringify(beforeRecord?.q || {}) !== JSON.stringify(input.q);
        const trainChanged = kind === "fleet" && (input.trainFor === "lead" || input.trainFor === "asm" || input.trainFor === "") && String(beforeRecord?.trainFor || "") !== String(input.trainFor);
        const fleetChanged = !(beforeRecord && changedFields(beforeRecord, record).length === 0 && (kind === "base" ? beforeRecord.c === record.c : beforeRecord.id === record.id) && !qualsChanged && !trainChanged);
        if (!fleetChanged && !crewWrite && !statusWrite && !crewRemove) {
          return { error: { status: 200, body: { ok: true, rev: overlay.rev, fleet: before.fleet, bases: before.bases, versions: before.versions, assigns: before.assigns, daySig: daySig(before.fleet) }, history: false } };
        }
        const newKey = kind === "base" ? record.c : record.id;
        const beforeBundle = {
          fleet: clone(nextOverlay.fleet[key] || null),
          onboard: clone(nextOverlay.onboard[key] || null),
          status: clone(nextOverlay.status[key] || null),
          assigns: clone(nextOverlay.assigns || []),
          ships: clone(nextOverlay.ships || {}),
          crews: clone(nextOverlay.crews || {}),
        };
        nextOverlay.rev += 1;
        if (fleetChanged) {
          if (newKey !== key) bag[key] = { v: nextOverlay.rev, record: null };
          bag[newKey] = { v: nextOverlay.rev, record };
          if (kind === "fleet" && splitsTail(record.k)) applyCrewSave(nextOverlay, record, input, day);
        } else if (kind === "fleet" && beforeRecord) {
          const existing = nextOverlay.fleet[newKey];
          bag[newKey] = { v: nextOverlay.rev, record: existing && existing.record ? existing.record : rosterFields(beforeRecord) };
        }
        if (crewWrite) {
          const prev = nextOverlay.onboard[key] || { v: 0, history: [] };
          const history = clone(prev.history || []);
          history.push({ starts: crewWrite.starts, entered: nowMs(), enteredDay: day, positions: crewWrite.positions });
          nextOverlay.onboard[key] = { v: nextOverlay.rev, history };
        }
        if (crewRemove) {
          const prev = nextOverlay.onboard[key] || { v: 0, history: [] };
          nextOverlay.onboard[key] = { v: nextOverlay.rev, history: (prev.history || []).filter((row) => !row || row.starts !== crewRemove) };
        }
        if (statusWrite) nextOverlay.status[key] = { v: nextOverlay.rev, record: statusWrite };
        const bits = [];
        const otherFields = beforeRecord && record ? changedFields(beforeRecord, record).filter((field) => !/^(off|offWhy|offSince|offUntil|latitude|longitude|jettison area) · /.test(field)) : [];
        const onlyOff = beforeRecord && record && (!!beforeRecord.off !== !!record.off || String(beforeRecord.offWhy || "") !== String(record.offWhy || "")) && otherFields.length === 0;
        if (fleetChanged && !onlyOff) {
          const moved = moveSummary(kind, beforeRecord, record);
          if (moved && otherFields.length === 0) bits.push(moved);
          else bits.push(moved ? summary(kind, beforeRecord, record) + "; " + moved.replace(/^[^·]+ · /, "") : summary(kind, beforeRecord, record));
        }
        if (beforeRecord && record && !!beforeRecord.off !== !!record.off) bits.push(record.off ? `${kind === "base" ? record.c : record.id} · Unavailable${record.offWhy ? ": " + record.offWhy : ""}` : `${kind === "base" ? record.c : record.id} · Unavailable removed`);
        else if (record && record.off && beforeRecord && String(beforeRecord.offWhy || "") !== String(record.offWhy || "")) bits.push(`${kind === "base" ? record.c : record.id} · Unavailable${record.offWhy ? ": " + record.offWhy : ""}`);
        if (crewWrite || crewRemove) bits.push(`${newKey} · crew changed`);
        if (statusWrite) bits.push(`${newKey} · ${statusLogText(statusWrite)}`);
        if (!bits.length) bits.push(`${newKey} · changed`);
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind,
          key: newKey,
          action: "save",
          before: beforeRecord,
          after: record,
          bundle: kind === "fleet" && (crewWrite || statusWrite || crewRemove) ? beforeBundle : undefined,
          savedVersions: kind === "fleet" && (crewWrite || statusWrite || crewRemove) ? { fleet: nextOverlay.fleet[newKey]?.v || 0, onboard: nextOverlay.onboard[newKey]?.v || 0, status: nextOverlay.status[newKey]?.v || 0 } : undefined,
          afterAssigns: kind === "fleet" && (crewWrite || statusWrite || crewRemove) ? clone(nextOverlay.assigns || []) : undefined,
          summary: bits.join("; "),
          version: nextOverlay.rev,
        });
        return {};
      }, day ? { day } : undefined));
    },
    remove(input) {
      return enqueue(() => commit((nextOverlay, nextLog) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        const kind = input.kind === "base" ? "base" : "fleet";
        const key = String(input.key || "");
        const version = Number(input.version || 0);
        const liveVersion = currentVersion(kind, key);
        if (kind !== "fleet" && version !== liveVersion) {
          return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind } } };
        }
        const before = resolved();
        const plane = kind === "fleet" ? before.fleet.find((row) => row.k === "lead" && row.role !== "hlco" && (row.aircraftId === key || row.r === key || (row.loose && row.id === key))) : null;
        const pilot = kind === "fleet" ? (before.pilots || []).find((row) => row.id === key) : null;
        const beforeRecord = recordOf(kind, key) || (pilot ? { id: key, k: "lead", r: pilot.r, h: pilot.h } : null);
        if (!beforeRecord && !plane) return { error: { status: 404, body: { ok: false, error: "That record is not on the roster." } } };
        const bag = kind === "base" ? nextOverlay.bases : nextOverlay.fleet;
        const touch = kind === "fleet" ? leadTouch(pilot ? [key] : [], Object.keys(nextOverlay.leadCrews || {}).filter((id) => (nextOverlay.leadCrews[id].members || []).includes(key))) : null;
        const beforeBundle = kind === "fleet" ? { fleet: clone(nextOverlay.fleet[key] || null), onboard: clone(nextOverlay.onboard[key] || null), status: clone(nextOverlay.status[key] || null), assigns: clone(nextOverlay.assigns || []), ships: clone(nextOverlay.ships || {}), crews: clone(nextOverlay.crews || {}), leads: clone(nextOverlay.leads || {}), leadCrews: clone(nextOverlay.leadCrews || {}) } : undefined;
        nextOverlay.rev += 1;
        if (plane && !pilot) {
          const hex = String(plane.h || "").toLowerCase();
          const shipName = shipKey(plane);
          if (shipName) delete nextOverlay.ships[shipName];
          if (hex) delete nextOverlay.ships[hex];
          const day = denverDay(nowMs());
          for (const row of nextOverlay.assigns || []) {
            if (!row.to && ((hex && String(row.h || "").toLowerCase() === hex) || String(row.r || "").toUpperCase() === String(plane.r || key).toUpperCase())) {
              row.to = day;
              row.toAt = nowMs();
            }
          }
        } else {
          if (kind === "fleet" && version !== liveVersion && liveVersion) {
            return { error: { status: 409, body: { ok: false, conflict: true, current: recordOf(kind, key), version: liveVersion, key, kind } } };
          }
          bag[key] = { v: nextOverlay.rev, record: null };
          if (pilot) {
            assignOnly(nextOverlay, key, "", "", denverDay(nowMs()));
            delete nextOverlay.crews[key];
          }
        }
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind,
          key,
          action: "remove",
          before: beforeRecord,
          after: null,
          summary: `${key} · removed`,
          version: (bag[key] && bag[key].v) || nextOverlay.rev,
          touch: touch || undefined,
          saved: touch && pilot ? { leads: { [key]: (nextOverlay.leads[key] && nextOverlay.leads[key].v) || 0 }, crews: {}, fleet: { [key]: (bag[key] && bag[key].v) || nextOverlay.rev }, pilotCrews: { [key]: nextOverlay.crews[key] ? clone(nextOverlay.crews[key]) : null }, assignsFor: assignsFor(nextOverlay.assigns, [key]) } : undefined,
          bundle: beforeBundle,
        });
        return {};
      }));
    },
    undo(input) {
      return enqueue(() => commit((nextOverlay, nextLog) => {
        const named = cleanName(input.name);
        if (named.error) return { error: { status: 400, body: { ok: false, error: named.error } } };
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        const entry = nextLog.find((row) => row.id === String(input.id));
        if (!entry) return { error: { status: 404, body: { ok: false, error: "That change is not in the log." } } };
        if (entry.action === "undo" && (entry.kind === "plane" || entry.kind === "lead" || entry.kind === "lead-days" || entry.kind === "fleet" || entry.kind === "leg-pilot")) {
          return refuse(400, "An undo can't be undone.");
        }
        if (entry.kind === "leg-pilot" && entry.bundle) {
          const hex = String(entry.legHex || entry.key || "").toLowerCase();
          const start = Number(entry.legStart);
          const sameLeg = (note) => note && String(note.hex || "").toLowerCase() === hex && Math.abs(Number(note.start) - start) < 1;
          const saved = (entry.afterNotes || []).find(sameLeg) || null;
          const current = (overlay.legNotes || []).find(sameLeg) || null;
          if (!Number.isFinite(start) || JSON.stringify(current) !== JSON.stringify(saved)) return refuse(409, "Someone else changed who was flying since that save. Undo was not applied.");
          const previous = (entry.bundle.legNotes || []).find(sameLeg) || null;
          nextOverlay.legNotes = (overlay.legNotes || []).filter((note) => !sameLeg(note)).map((note) => clone(note));
          if (previous) nextOverlay.legNotes.push(clone(previous));
          nextOverlay.rev += 1;
          nextLog.push({ id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "leg-pilot", key: entry.key, action: "undo", before: entry.after, after: entry.before, summary: "Undo · " + entry.summary, version: nextOverlay.rev });
          return {};
        }
        if (entry.kind === "plane" && entry.bundle) {
          const shipName = shipKey(entry.after || {}) || String(entry.key || "");
          const liveShip = (overlay.ships && (overlay.ships[shipName] || overlay.ships[String((entry.after && entry.after.h) || "").toLowerCase()] || overlay.ships[String(entry.key || "").toUpperCase()])) || null;
          const sameShip = (left, right) => ["h", "r", "t", "sil", "o", "spd", "color", "off", "offWhy"].every((field) => String((left && left[field]) ?? "") === String((right && right[field]) ?? ""));
          if (!sameShip(liveShip, entry.after)) return refuse(409, "Someone else changed this leadplane since that save. Undo was not applied.");
          const hex = String((entry.after && entry.after.h) || (liveShip && liveShip.h) || "").toLowerCase();
          const nowHeld = (overlay.assigns || []).filter((row) => row && !row.to && hex && String(row.h || "").toLowerCase() === hex).map((row) => row.cs).sort().join(",");
          const thenHeld = (entry.afterAssigns || overlay.assigns || []).filter((row) => row && !row.to && hex && String(row.h || "").toLowerCase() === hex).map((row) => row.cs).sort().join(",");
          if (entry.afterAssigns && JSON.stringify(overlay.assigns || []) !== JSON.stringify(entry.afterAssigns)) return refuse(409, "Someone else changed who has this leadplane since that save. Undo was not applied.");
          if (entry.afterAssigns && nowHeld !== thenHeld) return refuse(409, "Someone else changed who has this leadplane since that save. Undo was not applied.");
          const beforeShip = entry.bundle.ships && (entry.bundle.ships[shipName] || entry.bundle.ships[String(entry.key || "")] || Object.values(entry.bundle.ships)[0]);
          if (beforeShip) nextOverlay.ships[shipName] = clone(beforeShip);
          else if (shipName) delete nextOverlay.ships[shipName];
          if (entry.bundle.assigns) nextOverlay.assigns = clone(entry.bundle.assigns);
          nextOverlay.rev += 1;
          nextLog.push({ id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "plane", key: entry.key, action: "undo", before: entry.after, after: entry.before, summary: "Undo · " + entry.summary, version: nextOverlay.rev });
          return {};
        }
        if ((entry.kind === "lead" || entry.kind === "lead-days") && entry.touch) {
          if (touchChanged(entry)) return refuse(409, "Someone else changed this Lead since that save. Undo was not applied.");
          restoreTouch(nextOverlay, entry.touch);
          nextOverlay.rev += 1;
          nextLog.push({ id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: entry.kind, key: entry.key, action: "undo", before: entry.after, after: entry.before, summary: "Undo · " + entry.summary, version: nextOverlay.rev });
          return {};
        }
        if (entry.kind === "lead" || entry.kind === "lead-days") return refuse(409, "That Lead change cannot be undone safely.");
        if (entry.action === "remove" && entry.bundle && entry.kind === "fleet") {
          if (entry.bundle.onboard) nextOverlay.onboard[entry.key] = clone(entry.bundle.onboard);
          if (entry.bundle.status) nextOverlay.status[entry.key] = clone(entry.bundle.status);
          if (entry.bundle.crews) nextOverlay.crews = clone(entry.bundle.crews);
          if (entry.bundle.leads) nextOverlay.leads = clone(entry.bundle.leads);
          if (entry.bundle.leadCrews) nextOverlay.leadCrews = clone(entry.bundle.leadCrews);
          if (entry.bundle.assigns) nextOverlay.assigns = clone(entry.bundle.assigns);
          if (entry.bundle.ships) nextOverlay.ships = clone(entry.bundle.ships);
          nextOverlay.rev += 1;
          nextOverlay.fleet[entry.key] = { v: nextOverlay.rev, record: entry.before };
          nextLog.push({ id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "fleet", key: entry.key, action: "undo", before: null, after: entry.before, summary: "Undo · " + entry.summary, version: nextOverlay.rev });
          return {};
        }
        if (entry.bundle) {
          const saved = entry.savedVersions || {};
          const assignsChanged = JSON.stringify(overlay.assigns || []) !== JSON.stringify(entry.afterAssigns || []);
          if (currentVersion("fleet", entry.key) !== saved.fleet || currentVersion("onboard", entry.key) !== saved.onboard || currentVersion("status", entry.key) !== saved.status || assignsChanged) {
            return refuse(409, "Someone else changed this. Choose Keep theirs or Undo anyway.", { conflict: true, current: recordOf("fleet", entry.key), version: currentVersion("fleet", entry.key), key: entry.key, kind: "fleet" });
          }
          if (entry.bundle.fleet) nextOverlay.fleet[entry.key] = clone(entry.bundle.fleet);
          else delete nextOverlay.fleet[entry.key];
          if (entry.bundle.onboard) nextOverlay.onboard[entry.key] = clone(entry.bundle.onboard);
          else delete nextOverlay.onboard[entry.key];
          if (entry.bundle.status) nextOverlay.status[entry.key] = clone(entry.bundle.status);
          else delete nextOverlay.status[entry.key];
          nextOverlay.assigns = clone(entry.bundle.assigns || []);
          nextOverlay.ships = clone(entry.bundle.ships || {});
          nextOverlay.crews = clone(entry.bundle.crews || {});
          nextOverlay.rev += 1;
          nextLog.push({
            id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "fleet", key: entry.key, action: "undo",
            before: entry.after, after: entry.before, summary: "Undo · " + entry.summary, version: nextOverlay.rev,
          });
          return {};
        }
        if (entry.kind === "crew" && entry.before && entry.before.assigns) {
          if (overlay.rev !== entry.version) return refuse(409, "The roster changed since this import, so it cannot be undone.");
          nextOverlay.crews = clone(entry.before.crews || {});
          nextOverlay.ships = clone(entry.before.ships || {});
          nextOverlay.assigns = clone(entry.before.assigns || []);
          nextOverlay.onboard = clone(entry.before.onboard || {});
          nextOverlay.morning = clone(entry.before.morning || {});
          nextOverlay.status = clone(entry.before.status || nextOverlay.status || {});
          nextOverlay.fleet = clone(entry.before.fleet || nextOverlay.fleet);
          nextOverlay.rev += 1;
          nextLog.push({
            id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "crew", key: "", action: "undo",
            before: null, after: null, summary: "Undo · " + entry.summary, version: nextOverlay.rev,
          });
          return {};
        }
        if (entry.kind === "morning") return refuse(400, "That change is no longer available.");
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
        if (entry.kind === "onboard") {
          const bag = nextOverlay.onboard;
          nextOverlay.rev += 1;
          bag[entry.key] = { v: nextOverlay.rev, history: entry.before?.history || [] };
          nextLog.push({
            id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: entry.kind, key: entry.key, action: "undo",
            before: entry.after, after: entry.before, summary: "Undo · " + entry.summary, version: nextOverlay.rev,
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
        if (kind === "fleet" && entry.before && splitsTail(entry.before.k) && !entry.bundle) {
          applyCrewSave(nextOverlay, entry.before, { day: denverDay(nowMs()), moveTail: true, pilotOnly: entry.before.k === "lead" }, denverDay(nowMs()));
        } else if (kind === "fleet" && !entry.before && entry.after && splitsTail(entry.after.k) && !entry.bundle) {
          assignOnly(nextOverlay, entry.after.id, "", "", denverDay(nowMs()));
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
    leadPage(id, extra) {
      const snap = resolved(extra);
      const row = findPilot(snap, id);
      if (!row || row.k !== "lead" || row.role === "hlco") return null;
      const saved = (overlay.leads[id] && overlay.leads[id].record) || { org: defaultOrg(id), days: {}, dayRev: {} };
      const profile = { ...saved };
      if (!profile.first && !profile.last) {
        const pic = String((row.onboard && row.onboard.pic) || "").trim().toUpperCase();
        const parts = pic.split(/\s+/).filter(Boolean);
        if (parts.length === 2 && parts[0].length === 1 && parts[1].length === 1) {
          profile.first = parts[0];
          profile.last = parts[1];
        } else if (parts.length === 1 && parts[0].length === 1) profile.first = parts[0];
      }
      const place = extra && extra.place ? String(extra.place) : "";
      if (profile.locMode === "set" && ((profile.locHex && row.h && profile.locHex !== String(row.h).toLowerCase()) || (profile.locSeen && place && profile.locSeen !== place))) {
        profile.locMode = "auto";
      }
      const crew = crewFor(id);
      let oldCrew = null;
      let suggested = null;
      if (!crew) {
        const day = dayText(extra && extra.day) || denverDay(nowMs());
        const hist = overlay.onboard && overlay.onboard[id] && overlay.onboard[id].history;
        const current = crewOnDay(hist, day);
        const converted = convertOldCrew(current && current.positions, id);
        if (converted.certain) suggested = { setup: converted.setup, seats: converted.seats, enteredDay: current && current.enteredDay };
        else if (current && current.positions) oldCrew = converted.onboard;
      }
      return {
        id,
        version: (overlay.leads[id] && overlay.leads[id].v) || 0,
        fleetVersion: (overlay.fleet[id] && overlay.fleet[id].v) || 0,
        profile,
        crew,
        suggested,
        oldCrew,
        aits: knownAits(),
        fleet: (snap.pilots || []).map((item) => {
          const saved = (overlay.leads[item.id] && overlay.leads[item.id].record) || {};
          return { id: item.id, r: item.r, h: item.h, q: item.q, trainFor: item.trainFor, leadShow: item.leadShow, withPilot: item.withPilot, leadTrainee: item.leadTrainee, org: saved.org || defaultOrg(item.id), flyingFor: saved.flyingFor || "fs", first: saved.first || "", last: saved.last || "" };
        }),
        planes: (snap.fleet || []).filter((item) => item.k === "lead" && item.role !== "hlco" && !item.withPilot && (item.r || item.h)).map((item) => ({
          id: item.aircraftId || item.r || item.id,
          r: item.r,
          h: item.h,
          t: item.t,
          pilotId: item.pilotId || (item.loose ? "" : item.id),
          leadShow: item.loose ? "" : item.leadShow,
          off: !!(item.aircraftOff || (item.loose && item.off)),
          offWhy: item.aircraftOffWhy || (item.loose ? item.offWhy : "") || "",
        })),
        qualsChanged: lastQualDay(id),
        row: { id: row.id, r: row.r, h: row.h, q: row.q, trainFor: row.trainFor, ms: row.ms, leadShow: row.leadShow, leadRole: row.leadRole, leadWhy: row.leadWhy, withPilot: row.withPilot, leadTrainee: row.leadTrainee },
      };
    },
    saveLead(input) {
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        if (input.phone != null || input.email != null) return refuse(400, "Phone and email come with logins.");
        if (input.fullName != null || input.firstName != null || input.lastName != null) return refuse(400, "Use initials only.");
        const named = cleanName(input.name);
        if (named.error) return refuse(400, named.error);
        const id = String(input.key || "");
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        let live = findPilot(before, id);
        if ((!live || live.k !== "lead" || live.role === "hlco") && input.add && /^[A-Z]-\d+$/i.test(id)) {
          nextOverlay.crews[id] = { cs: id, kind: "lead", q: emptyQuals() };
          nextOverlay.fleet[id] = { v: (nextOverlay.rev || 0) + 1, record: { id, k: "lead", r: "", h: "", t: "", o: "", g: 0, v: false } };
          live = { id, k: "lead", r: "", h: "" };
        }
        if (!live || live.k !== "lead" || live.role === "hlco") return refuse(400, "That Lead is not on this page.");
        const version = Number(input.version || 0);
        const liveVersion = (overlay.leads[id] && overlay.leads[id].v) || 0;
        if (version !== liveVersion) return refuse(409, "Someone else changed this Lead first.", { conflict: true, version: liveVersion, key: id });
        const day = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : denverDay(nowMs());
        if (input.notWithThem) {
          const crew = Object.values(nextOverlay.leadCrews || {}).find((row) => row && row.members && row.members.includes(id));
          if (!crew) return refuse(400, "This Lead is not in a shared crew.");
          const members = crew.members || [id];
          const touch = leadTouch(members, [crew.id]);
          const shown = shownId(crew) || qualifiedId(crew.setup, crew.seats) || id;
          const qualified = qualifiedId(crew.setup, crew.seats) || id;
          const shared = heldTail(before.fleet, shown);
          const prior = crew.prior || {};
          for (const member of members) assignOnly(nextOverlay, member, "", "", day);
          if (shared.r || shared.h) assignOnly(nextOverlay, qualified, shared.r, shared.h, day);
          for (const member of members) {
            if (member === qualified) continue;
            const back = prior[member];
            if (!back || (!back.r && !back.h)) continue;
            if (shared.h && back.h && String(back.h).toLowerCase() === String(shared.h).toLowerCase()) continue;
            const taken = back.h ? tailHolder(nextOverlay.assigns, back.h, member) : null;
            if (taken) continue;
            assignOnly(nextOverlay, member, back.r, back.h, day);
          }
          delete nextOverlay.leadCrews[crew.id];
          nextOverlay.rev += 1;
          const saved = { leads: {}, crews: { [crew.id]: null }, fleet: {}, assignsFor: assignsFor(nextOverlay.assigns, members) };
          for (const member of members) saved.fleet[member] = (nextOverlay.fleet[member] && nextOverlay.fleet[member].v) || 0;
          nextLog.push({ id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "lead", key: id, action: "save", before: crew, after: null, summary: spokenLead(id) + " · Not with them", version: nextOverlay.rev, touch, saved });
          return {};
        }
        const first = cleanLetter(input.first);
        const last = cleanLetter(input.last);
        if (first.error || last.error) return refuse(400, "Name: " + (first.error || last.error));
        const org = ["fs", "blm", "cal", "ak", "contract"].includes(input.org) ? input.org : defaultOrg(id);
        const company = cleanCompany(input.company);
        if (company.error) return refuse(400, company.error);
        const flyingFor = ["fs", "blm", "cal", "ak"].includes(input.flyingFor) ? input.flyingFor : "fs";
        const locText = cleanLocText(input.locMode === "set" ? input.locText : "");
        if (locText.error) return refuse(400, locText.error);
        const prev = (nextOverlay.leads[id] && nextOverlay.leads[id].record) || { days: {}, dayRev: {} };
        const changes = Array.isArray(input.days) ? input.days : [];
        if (changes.length > 800) return refuse(400, "My days: send only the days that changed.");
        const touched = new Set([id]);
        const touchedCrews = new Set();
        let crewRecord = null;
        if (input.crew && input.crew.setup) {
          const setup = Number(input.crew.setup);
          const spec = SETUPS.find((row) => row.id === setup);
          if (!spec) return refuse(400, "Who's on board: pick a setup.");
          const seatsIn = input.crew.seats || {};
          const keys = Object.keys(seatsIn);
          const need = seatKeys(setup);
          if (keys.some((key) => !need.includes(key))) return refuse(400, "Who's on board: that setup does not have that seat.");
          if (need.some((key) => !seatsIn[key])) return refuse(400, "Who's on board: fill every seat.");
          const seats = {};
          const members = [];
          const seen = new Set();
          const known = new Set(knownAits());
          for (const seat of spec.seats) {
            const raw = seatsIn[seat.key] || {};
            if (seat.kind === "pilot") {
              if (raw.other) {
                const cleaned = cleanInitials(raw.initials);
                if (cleaned.error || !cleaned.text) return refuse(400, "Who's on board: type initials only.");
                const mark = "i:" + cleaned.text;
                if (seen.has(mark)) return refuse(400, "The same person can't be in two seats.");
                seen.add(mark);
                seats[seat.key] = { other: true, initials: cleaned.text, kind: "pilot" };
              } else {
                const who = String(raw.id || "");
                if (!isLeadId(who, before.fleet) && !/^[A-Z]-\d+$/.test(who)) return refuse(400, "Who's on board: pick a Lead number.");
                if (seen.has(who)) return refuse(400, "The same person can't be in two seats.");
                seen.add(who);
                members.push(who);
                touched.add(who);
                seats[seat.key] = { id: who, kind: "pilot" };
              }
            } else {
              const cleaned = cleanInitials(raw.initials);
              if (cleaned.error || !cleaned.text) return refuse(400, "Who's on board: type AITS initials only.");
              const mark = "a:" + cleaned.text;
              if (seen.has(mark)) return refuse(400, "The same person can't be in two seats.");
              seen.add(mark);
              const isKnown = !raw.other && known.has(cleaned.text);
              seats[seat.key] = { initials: cleaned.text, kind: "aits", known: isKnown, other: !isKnown };
            }
          }
          if (!members.includes(id) && !Object.values(seats).some((seat) => seat.other)) return refuse(400, "This Lead must be in one of the seats.");
          const pilots = pilotIds(setup, seats);
          let shown = "";
          {
            const existing = crewFor(id);
            const rawShown = String(input.crew.shown || (existing && existing.shown) || "");
            const shownPilot = rawShown.includes(":") ? rawShown.split(":")[0] : rawShown;
            const choices = [2, 3, 7].includes(setup) ? pilots : [qualifiedId(setup, seats)].filter(Boolean);
            if (shownPilot && !choices.includes(shownPilot) && !pilots.includes(shownPilot)) return refuse(400, "Number shown: pick one of the pilots on board.");
            shown = rawShown || automaticShown({ setup, seats, shown: "" }, countLead({ setup, seats }, rosterById()).role);
          }
          for (const member of members) {
            const old = Object.values(nextOverlay.leadCrews || {}).find((row) => row && row.members && row.members.includes(member));
            if (old && (!input.crew.id || old.id !== input.crew.id) && input.crew.confirmJoin !== true) return refuse(409, member + " is already in a crew.", { joinCrew: true, other: member });
            if (old) {
              touchedCrews.add(old.id);
              delete nextOverlay.leadCrews[old.id];
            }
          }
          const crewId = input.crew.id && nextOverlay.leadCrews[input.crew.id] ? input.crew.id : ("crew-" + ((overlay.rev || 0) + 1));
          touchedCrews.add(crewId);
          const prior = {};
          const oldCrew = crewFor(id);
          for (const member of members) prior[member] = (oldCrew && oldCrew.prior && oldCrew.prior[member]) || heldTail(before.fleet, member);
          crewRecord = { id: crewId, setup, seats, shown, enteredDay: (oldCrew && oldCrew.id === crewId && oldCrew.enteredDay) || day, members, prior };
        }
        const touchIds = [...touched];
        const touch = leadTouch(touchIds, [...touchedCrews]);
        nextOverlay.rev += 1;
        let days = prev.days || {};
        let dayRev = prev.dayRev || {};
        let hold = prev.hold;
        let dayNote = "";
        if (changes.length) {
          const applied = applyDayChanges(prev, changes, day, nextOverlay.rev);
          if (applied.error) return refuse(applied.conflict ? 409 : 400, applied.error, applied.conflict ? { conflict: true } : {});
          days = applied.days;
          dayRev = applied.dayRev;
          hold = applied.hold;
          dayNote = " · My days · " + dayRuns(changes);
        }
        const aircraft = String(input.aircraft || "auto");
        let locMode = input.locMode === "set" ? "set" : "auto";
        if (aircraft !== "auto" && aircraft !== (prev.aircraft || "auto")) locMode = "auto";
        const record = {
          ...prev,
          first: first.text,
          last: last.text,
          org,
          company: company.text,
          flyingFor,
          aircraft,
          locMode,
          locText: locMode === "set" ? locText.text : "",
          locSeen: locMode === "set" ? String(input.locSeen || prev.locSeen || "") : "",
          locHex: locMode === "set" ? String(live.h || "").toLowerCase() : "",
          gaccMode: input.gaccMode === "set" ? "set" : "auto",
          gacc: String(input.gacc || "").slice(0, 40),
          days,
          dayRev,
        };
        if (hold) record.hold = hold;
        else delete record.hold;
        nextOverlay.leads[id] = { v: nextOverlay.rev, record };
        if (crewRecord) nextOverlay.leadCrews[crewRecord.id] = crewRecord;
        const shownPilot = crewRecord ? shownId(crewRecord) || id : id;
        const crewMembers = crewRecord ? crewRecord.members || [id] : [id];
        if (input.record || input.q || (aircraft && aircraft !== "auto") || crewRecord) {
          const nextTail = { ...live, ...(input.record || {}) };
          nextTail.id = id;
          if (input.q) nextTail.q = migrateLeadQuals(input.q, "");
          if (input.record && input.record.off) {
            nextTail.off = true;
            nextTail.offWhy = String(input.record.offWhy || "");
            nextTail.offSince = live.offSince || day;
            if (live.offUntil) nextTail.offUntil = live.offUntil;
          } else if (input.record && input.record.off === false) {
            delete nextTail.off;
            delete nextTail.offWhy;
            delete nextTail.offSince;
            delete nextTail.offUntil;
          }
          if (input.trainFor === "lead" || input.trainFor === "asm" || input.trainFor === "") nextTail.trainFor = input.trainFor;
          for (const key of ["mp", "do", "wk", "wkAdd", "wkSkip", "staff7", "sc"]) {
            if (nextTail[key] == null && live[key] != null) nextTail[key] = live[key];
          }
          const qualified = crewRecord ? qualifiedId(crewRecord.setup, crewRecord.seats) : id;
          const qualLive = before.fleet.find((row) => row.id === qualified) || live;
          let tailR = (aircraft === "auto" && crewRecord ? qualLive.r : live.r) || "";
          let tailH = (aircraft === "auto" && crewRecord ? qualLive.h : live.h) || "";
          if (aircraft === "auto" && crewRecord && !tailR && !tailH) {
            tailR = live.r || "";
            tailH = live.h || "";
          }
          if (aircraft === "none") {
            tailR = "";
            tailH = "";
          } else if (aircraft !== "auto") {
            tailR = String(aircraft === "other" ? input.otherTail || "" : aircraft).toUpperCase();
            const hex = hexForNNumber(tailR);
            if (!hex) return refuse(400, "Aircraft: type a valid N-number.");
            tailH = hex;
          } else if (shownPilot !== id && !tailR && !tailH) {
            const shownLive = before.fleet.find((row) => row.id === shownPilot);
            tailR = (shownLive && shownLive.r) || "";
            tailH = (shownLive && shownLive.h) || "";
          }
          const holder = tailH ? tailHolder(nextOverlay.assigns, tailH, shownPilot) : null;
          if (holder && !crewMembers.includes(holder) && input.moveTail !== true) return refuse(409, callSignOf(holder) + " has " + tailR + ". Give it to " + callSignOf(shownPilot) + "? " + callSignOf(holder) + " will have no aircraft.", { moveTail: true, from: holder, to: shownPilot, tail: tailR });
          for (const member of crewMembers) {
            if (member !== shownPilot) assignOnly(nextOverlay, member, "", "", day);
          }
          nextTail.r = shownPilot === id ? tailR : "";
          nextTail.h = shownPilot === id ? tailH : "";
          if (tailH || tailR) {
            const key = shipKey({ h: tailH, r: tailR });
            if (key && !nextOverlay.ships[key]) {
              nextOverlay.ships[key] = { h: tailH, r: tailR, t: "", sil: "", o: "", g: 0, k: "lead" };
            }
          }
          applyCrewSave(nextOverlay, nextTail, { ...input, q: nextTail.q, day, moveTail: true, pilotOnly: true }, day);
          nextOverlay.fleet[id] = { v: nextOverlay.rev, record: rosterFields(nextTail) };
          if (shownPilot !== id) assignOnly(nextOverlay, shownPilot, tailR, tailH, day);
        } else if (crewRecord && shownPilot !== id) {
          const qualified = qualifiedId(crewRecord.setup, crewRecord.seats) || id;
          const shared = heldTail(before.fleet, qualified);
          const other = heldTail(before.fleet, id);
          const tail = shared.r || shared.h ? shared : other;
          if (tail.h || tail.r) {
            const holder = tail.h ? tailHolder(nextOverlay.assigns, tail.h, shownPilot) : null;
            if (holder && !crewMembers.includes(holder) && input.moveTail !== true) return refuse(409, "Move " + tail.r + " from " + holder + " to " + shownPilot + "? " + holder + " will have no aircraft.", { moveTail: true, from: holder, to: shownPilot, tail: tail.r });
            for (const member of crewMembers) {
              if (member !== shownPilot) assignOnly(nextOverlay, member, "", "", day);
            }
            assignOnly(nextOverlay, shownPilot, tail.r, tail.h, day);
          }
        }
        const saved = { leads: {}, crews: {}, fleet: {}, pilotCrews: {}, assignsFor: assignsFor(nextOverlay.assigns, touchIds) };
        for (const member of touchIds) {
          saved.leads[member] = (nextOverlay.leads[member] && nextOverlay.leads[member].v) || 0;
          saved.fleet[member] = (nextOverlay.fleet[member] && nextOverlay.fleet[member].v) || 0;
          saved.pilotCrews[member] = nextOverlay.crews[member] ? clone(nextOverlay.crews[member]) : null;
        }
        for (const crewId of touchedCrews) saved.crews[crewId] = nextOverlay.leadCrews[crewId] ? clone(nextOverlay.leadCrews[crewId]) : null;
        nextLog.push({
          id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "lead", key: id, action: "save",
          before: prev, after: record,
          summary: spokenLead(id) + " · Lead page saved" + (aircraft === "none" && (live.r || live.h) ? " · took off " + (live.r || live.h) : (aircraft && aircraft !== "auto" && aircraft !== "none" && String(aircraft === "other" ? input.otherTail || "" : aircraft).toUpperCase() !== String(live.r || "").toUpperCase() ? " · attached " + String(aircraft === "other" ? input.otherTail || "" : aircraft).toUpperCase() : "")) + (input.q && JSON.stringify(migrateLeadQuals(input.q, "")) !== JSON.stringify(migrateLeadQuals(live.q, live.trainFor)) ? " · quals" : "") + dayNote + (input.record && !!live.off !== !!input.record.off ? (input.record.off ? " · Unavailable" + (input.record.offWhy ? ": " + input.record.offWhy : "") : " · Unavailable removed") : ""),
          version: nextOverlay.rev,
          touch,
          saved,
        });
        return {};
      }, input.day ? { day: input.day } : undefined));
    },
    legContext() {
      if (!Array.isArray(overlay.crewSpans) || !overlay.crewSpans.length) syncCrewSpans(overlay);
      const snap = resolved();
      return {
        assigns: clone(overlay.assigns || []),
        crewSpans: clone(overlay.crewSpans || []),
        legNotes: clone(overlay.legNotes || []),
        pilots: snap.pilots || [],
        fleet: snap.fleet || [],
      };
    },
    setLegPilot(input) {
      return enqueue(() => commit((nextOverlay, nextLog) => {
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        const named = cleanName(input.name);
        if (named.error) return refuse(400, named.error);
        const hex = String(input.hex || "").trim().toLowerCase();
        const start = Number(input.start);
        if (!/^[0-9a-f]{6}$/.test(hex) || !Number.isFinite(start)) return refuse(400, "Pick the leg to change.");
        const pilots = (Array.isArray(input.pilots) ? input.pilots.map((id) => String(id || "").trim()).filter(Boolean) : []);
        if (pilots.length === 2 && pilots[0] === pilots[1]) return refuse(400, "Pick two different pilots.");
        if (!pilots.length) return refuse(400, "Pick one Lead pilot, a trainer and trainee, or No pilot.");
        if (pilots.length > 2) return refuse(400, "Pick one Lead pilot, a trainer and trainee, or No pilot.");
        if (pilots.includes("none") && pilots.length !== 1) return refuse(400, "No pilot is saved by itself.");
        if (pilots.some((id) => id !== "none" && !(resolved().pilots || []).some((row) => row.id === id))) return refuse(400, "Pick a Lead pilot who is on the roster.");
        const trainees = pilots.filter((id) => id !== "none" && traineeThen(id, null));
        const beforeNotes = clone(nextOverlay.legNotes || []);
        const nextNotes = beforeNotes.filter((row) => !(row && String(row.hex || "").toLowerCase() === hex && Math.abs(Number(row.start) - start) < 1));
        nextNotes.push({ hex, start, pilots, trainees, name: named.name, at: nowMs(), r: input.r || "" });
        nextOverlay.legNotes = nextNotes;
        nextOverlay.rev += 1;
        const words = pilots[0] === "none" ? "No pilot" : pilots.map((id) => ownCall(id)).join(" with ");
        nextLog.push({
          id: String(nextOverlay.rev),
          at: nowMs(),
          name: named.name,
          kind: "leg-pilot",
          key: hex,
          action: "save",
          before: beforeNotes,
          after: nextNotes,
          summary: (input.r || hex) + " · who was flying · " + words,
          version: nextOverlay.rev,
          bundle: { legNotes: beforeNotes },
          afterNotes: clone(nextNotes),
          legHex: hex,
          legStart: start,
        });
        return {};
      }));
    },
    planePage(id) {
      const snap = resolved();
      const key = String(id || "").toUpperCase();
      const row = snap.fleet.find((item) => item.k === "lead" && item.role !== "hlco" && (String(item.aircraftId || "").toUpperCase() === key || String(item.r || "").toUpperCase() === key || String(item.id || "").toUpperCase() === key || String(item.h || "").toLowerCase() === String(id || "").toLowerCase()));
      if (!row) return null;
      const shipKeyName = shipKey(row);
      const ship = (overlay.ships && (overlay.ships[shipKeyName] || overlay.ships[row.h] || overlay.ships[row.r])) || {};
      const history = (overlay.assigns || []).filter((item) => item && ((row.h && String(item.h || "").toLowerCase() === String(row.h).toLowerCase()) || (row.r && String(item.r || "").toUpperCase() === String(row.r).toUpperCase()))).slice().sort((a, b) => String(b.from || "").localeCompare(String(a.from || "")) || Number(b.at || 0) - Number(a.at || 0));
      return {
        id: row.aircraftId || row.r || row.id,
        row: {
          id: row.aircraftId || row.r || row.id,
          r: row.r || "",
          h: row.h || "",
          t: row.t || "",
          sil: row.sil || "",
          o: row.o || "",
          spd: row.spd,
          color: row.color || ship.color || "",
          off: !!(ship.off || row.aircraftOff),
          offWhy: ship.offWhy || row.aircraftOffWhy || "",
          offSince: ship.offSince || row.aircraftOffSince || "",
          pilotId: row.loose ? "" : (row.pilotId || row.id),
          leadShow: row.loose ? "" : row.leadShow,
        },
        pilots: snap.pilots || [],
        history: history.map((item) => ({ cs: item.cs, from: item.from, to: item.to, at: item.at || null, leadShow: historyLeadShow(item, row.h) })),
        version: (overlay.ships[shipKeyName] && overlay.ships[shipKeyName].v) || 0,
      };
    },
    savePlane(input) {
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        const named = cleanName(input.name);
        if (named.error) return refuse(400, named.error);
        ensureSplit(nextOverlay);
        const keyIn = String(input.key || "");
        const live = before.fleet.find((item) => item.k === "lead" && item.role !== "hlco" && (item.aircraftId === keyIn || item.r === keyIn || item.id === keyIn || item.h === keyIn));
        if (!live && !input.add) return refuse(404, "That leadplane is not on this page.");
        const day = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : denverDay(nowMs());
        const rec = input.record || {};
        const reg = String(rec.r || (live && live.r) || "").trim().toUpperCase();
        const hex = String(rec.h || (live && live.h) || hexForNNumber(reg) || "").trim().toLowerCase();
        const key = shipKey({ h: hex, r: reg });
        if (!key) return refuse(400, "A leadplane needs an N-number.");
        const color = String(rec.color || "").trim();
        if (color.length > 30) return refuse(400, "Color must be 30 characters or less.");
        const prev = nextOverlay.ships[key] || {};
        const beforeShip = clone(prev);
        nextOverlay.ships[key] = {
          ...prev,
          h: hex,
          r: reg,
          t: rec.t != null ? String(rec.t) : (prev.t || ""),
          sil: rec.sil != null ? String(rec.sil) : (prev.sil || ""),
          o: rec.o != null ? String(rec.o) : (prev.o || ""),
          spd: rec.spd != null && rec.spd !== "" ? Number(rec.spd) : prev.spd,
          su: rec.su != null ? rec.su : prev.su,
          delay: rec.delay != null ? rec.delay : prev.delay,
          color,
          k: "lead",
          off: rec.off === true,
          offWhy: rec.off ? String(rec.offWhy || "") : "",
          offSince: rec.off ? (prev.offSince || day) : "",
        };
        if (input.pilotId) {
          const pilotId = String(input.pilotId);
          const current = live && !live.loose ? (live.pilotId || live.id) : "";
          if (pilotId !== current) {
            const held = heldTail(before.fleet, pilotId);
            if ((held.h || held.r) && input.movePilot !== true) {
              return refuse(409, callSignOf(pilotId) + " has " + (held.r || held.h) + " now. Move them to " + reg + "?", { movePilot: true, from: held.r, to: reg, pilot: pilotId });
            }
            const holder = hex ? tailHolder(nextOverlay.assigns, hex, pilotId) : null;
            if (holder && input.moveTail !== true) {
              return refuse(409, callSignOf(holder) + " has " + reg + ". Give it to " + callSignOf(pilotId) + "? " + callSignOf(holder) + " will have no aircraft.", { moveTail: true, from: holder, to: pilotId, tail: reg });
            }
            if (holder) assignOnly(nextOverlay, holder, "", "", day);
            if (current && current !== pilotId) assignOnly(nextOverlay, current, "", "", day);
            assignOnly(nextOverlay, pilotId, reg, hex, day);
          }
        } else if (input.takeOff) {
          const current = live && !live.loose ? (live.pilotId || live.id) : "";
          if (current) assignOnly(nextOverlay, current, "", "", day);
        }
        nextOverlay.rev += 1;
        nextLog.push({
          id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "plane", key: reg || key, action: "save",
          before: beforeShip, after: clone(nextOverlay.ships[key]),
          summary: (reg || key) + " · leadplane saved" + (input.takeOff ? " · took the pilot off" : input.pilotId && String(input.pilotId) !== String((live && live.pilotId) || "") ? " · attached " + callSignOf(String(input.pilotId)) : "") + (beforeShip && rec.o != null && String(rec.o) !== String(beforeShip.o || "") ? " · owner" : "") + (beforeShip && rec.color != null && String(rec.color) !== String(beforeShip.color || "") ? " · color" : ""),
          version: nextOverlay.rev,
          afterAssigns: clone(nextOverlay.assigns || []),
          bundle: { ships: { [key]: beforeShip }, assigns: clone(before.assigns || []) },
        });
        return {};
      }, input.day ? { day: input.day } : undefined));
    },
    saveLeadDays(input) {
      return enqueue(() => commit((nextOverlay, nextLog, before) => {
        const named = cleanName(input.name);
        if (named.error) return refuse(400, named.error);
        const id = String(input.key || "");
        if (staleClient(input)) return refuse(409, "Tanker TV was updated. Refresh the page.");
        const live = findPilot(before, id);
        if (!live || live.k !== "lead" || live.role === "hlco") return refuse(400, "My days is only for a Lead.");
        const today = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : denverDay(nowMs());
        const changes = Array.isArray(input.days) ? input.days : [];
        if (!changes.length || changes.length > 800) return refuse(400, "My days: send only the days that changed.");
        const prev = (nextOverlay.leads[id] && nextOverlay.leads[id].record) || { days: {}, dayRev: {}, org: defaultOrg(id) };
        const touch = leadTouch([id], []);
        nextOverlay.rev += 1;
        const applied = applyDayChanges(prev, changes, today, nextOverlay.rev);
        if (applied.error) return refuse(applied.conflict ? 409 : 400, applied.error, applied.conflict ? { conflict: true } : {});
        const record = { ...prev, days: applied.days, dayRev: applied.dayRev };
        if (applied.hold) record.hold = applied.hold;
        else delete record.hold;
        nextOverlay.leads[id] = { v: nextOverlay.rev, record };
        nextLog.push({
          id: String(nextOverlay.rev), at: nowMs(), name: named.name, kind: "lead-days", key: id, action: "save",
          before: applied.beforeDays, after: changes, summary: spokenLead(id) + " · My days · " + dayRuns(changes),
          version: nextOverlay.rev,
          touch,
          saved: { leads: { [id]: nextOverlay.rev }, crews: {}, fleet: {}, assignsFor: [] },
        });
        return {};
      }));
    },
  };
}

function spokenLead(id) {
  return leadShown({ id, k: "lead", leadRole: "leadplane" });
}
