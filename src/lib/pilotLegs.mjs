/**
 * A leg is saved once, with the aircraft. A pilot's history is a view of those same legs.
 */
import { assignCovers } from "./crews.mjs";
import { defaultOrg, leadShown, traineeSeat } from "./leadPage.mjs";

export const LEG_SHIFT_MS = 20 * 60 * 1000;

function hexOf(value) {
  return String(value || "").toLowerCase();
}

function dayOf(ms) {
  if (!Number.isFinite(ms)) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

export function spanCovers(span, hex, day, whenMs) {
  if (!span || hexOf(span.hex || span.h) !== hexOf(hex)) return false;
  const ymd = String(day || "").slice(0, 10);
  if (whenMs != null && Number.isFinite(whenMs)) {
    if (span.at != null && Number.isFinite(Number(span.at))) {
      if (whenMs < Number(span.at)) return false;
    } else if (span.from && ymd && ymd < span.from) return false;
    if (span.toAt != null && Number.isFinite(Number(span.toAt))) {
      if (whenMs >= Number(span.toAt)) return false;
    } else if (span.to && ymd && ymd >= span.to) return false;
    return true;
  }
  if (span.from && ymd && ymd < span.from) return false;
  if (span.to && ymd && ymd >= span.to) return false;
  return true;
}

export function pilotsAt({ hex, startMs, day, assigns, spans }) {
  const h = hexOf(hex);
  const ymd = String(day || dayOf(startMs) || "").slice(0, 10);
  const when = startMs == null || startMs === "" ? null : Number(startMs);
  const ids = new Set();
  let training = false;
  for (const row of assigns || []) {
    if (!row || !row.cs) continue;
    if (!assignCovers(row, h, ymd, Number.isFinite(when) ? when : null)) continue;
    ids.add(row.cs);
  }
  for (const span of spans || []) {
    if (!spanCovers(span, h, ymd, Number.isFinite(when) ? when : null)) continue;
    for (const id of span.members || []) ids.add(id);
    if ((span.trainees || []).length) training = true;
  }
  return { ids: [...ids], training };
}

function legSpan(leg) {
  if (leg && typeof leg === "object") return { start: Number(leg.start), end: Number(leg.end ?? leg.start) };
  const start = Number(leg);
  return { start, end: start };
}

function noteInLeg(note, leg) {
  const span = legSpan(leg);
  const at = Number(note && note.start);
  return Number.isFinite(at) && Number.isFinite(span.start) && Number.isFinite(span.end) && at >= span.start && at <= span.end;
}

export function notesOnLeg(notes, hex, leg) {
  const h = hexOf(hex);
  return (notes || []).filter((note) => note && hexOf(note.hex) === h && noteInLeg(note, leg));
}

export function noteForLeg(notes, hex, startMs, legStarts) {
  const h = hexOf(hex);
  const legs = (legStarts || []).map(legSpan);
  const here = legs.find((leg) => Number(startMs) >= leg.start && Number(startMs) <= leg.end) || { start: Number(startMs), end: Number(startMs) };
  const hits = notesOnLeg(notes, h, here);
  if (hits.length) {
    return hits.slice().sort((a, b) => Number(b.at || 0) - Number(a.at || 0) || Number(b.start) - Number(a.start))[0];
  }
  const start = Number(startMs);
  const starts = legs.map((leg) => leg.start).filter((value) => Number.isFinite(value));
  let best = null;
  let bestDelta = Infinity;
  for (const note of notes || []) {
    if (!note || hexOf(note.hex) !== h) continue;
    const delta = Math.abs(Number(note.start) - start);
    if (delta < bestDelta) {
      best = note;
      bestDelta = delta;
    }
  }
  if (!best || bestDelta > LEG_SHIFT_MS) return null;
  for (const other of starts) {
    if (other === start) continue;
    const otherDelta = Math.abs(Number(best.start) - other);
    if (otherDelta <= bestDelta) return null;
  }
  return best;
}

export function noteConflict(notes, hex, leg) {
  const hits = notesOnLeg(notes, hex, leg);
  if (hits.length < 2) return false;
  const words = hits.map((note) => JSON.stringify(note.pilots || []));
  return words.some((word) => word !== words[0]);
}

export function unmatchedNotes(notes, hex, legs) {
  const h = hexOf(hex);
  return (notes || []).filter((note) => {
    if (!note || hexOf(note.hex) !== h) return false;
    return !(legs || []).some((leg) => noteInLeg(note, leg));
  });
}

export function whoWords(people) {
  const rows = (people || []).filter((row) => row && row.name);
  if (!rows.length) return "No pilot entered";
  const ordered = rows.slice().sort((a, b) => Number(!!b.trainee) - Number(!!a.trainee) || String(a.name).localeCompare(String(b.name)));
  if (ordered.length === 1) return ordered[0].name;
  return ordered[0].name + " with " + ordered.slice(1).map((row) => row.name).join(" and ");
}

export function spanAt(spans, hex, day, startMs) {
  return (spans || []).find((span) => spanCovers(span, hex, day, startMs)) || null;
}

export function pilotCall(id, { trainee = false, asm = false, pilot = null, profile = null } = {}) {
  const org = profile || { org: (pilot && pilot.org) || defaultOrg(id), flyingFor: pilot && pilot.flyingFor };
  return leadShown({ id, k: "lead", leadRole: asm ? "asm" : trainee ? "training" : "leadplane", leadTrainee: !!trainee, leadOrg: org });
}

export function traineeOnLeg(id, { hex, startMs, day, spans, note }) {
  if (note && Array.isArray(note.trainees)) return note.trainees.includes(id);
  const span = spanAt(spans, hex, day, startMs);
  return !!(span && (span.trainees || []).includes(id));
}

export function whoOnLeg({ hex, startMs, endMs, day, assigns, spans, notes, legStarts, pilots, profiles }) {
  const legSpanNow = { start: Number(startMs), end: Number(endMs ?? startMs) };
  const note = noteForLeg(notes, hex, startMs, (legStarts || []).map((leg) => (leg && typeof leg === "object" ? leg : { start: Number(leg), end: Number(leg) === Number(startMs) ? legSpanNow.end : Number(leg) })));
  const conflict = noteConflict(notes, hex, legSpanNow);
  const found = note
    ? { ids: (note.pilots || []).filter((id) => id && id !== "none"), training: false, note: true }
    : pilotsAt({ hex, startMs, day, assigns, spans });
  if (note && (note.pilots || []).includes("none")) found.ids = [];
  const span = spanAt(spans, hex, day, startMs);
  const asm = !!(span && Number(span.setup) >= 4);
  if (note) {
    const trainees = Array.isArray(note.trainees) ? note.trainees : [];
    found.training = found.ids.length > 1 && found.ids.some((id) => trainees.includes(id) || traineeOnLeg(id, { hex, startMs, day, spans, note }));
  } else if (found.ids.length > 1) {
    found.training = true;
  }
  const people = found.ids.map((id) => {
    const pilot = (pilots || []).find((row) => row.id === id) || null;
    const trainee = traineeOnLeg(id, { hex, startMs, day, spans, note });
    const profile = (profiles && profiles[id]) || (pilot && (pilot.org || pilot.flyingFor) ? { org: pilot.org, flyingFor: pilot.flyingFor } : null);
    return { id, name: pilotCall(id, { trainee, asm, pilot, profile }), trainee };
  });
  return {
    ids: found.ids,
    training: !!found.training && found.ids.length > 1,
    words: whoWords(people),
    people,
    note: !!note,
    noteConflict: conflict,
    noteWords: conflict ? "Two Change pilot notes landed on this leg. The newest one is used." : "",
  };
}

export function pilotWindows(id, assigns, spans) {
  const windows = [];
  for (const row of assigns || []) {
    if (!row || row.cs !== id || !row.h) continue;
    windows.push({ hex: hexOf(row.h), r: row.r || "", from: row.from || "", to: row.to || null, at: row.at ?? null, toAt: row.toAt ?? null });
  }
  for (const span of spans || []) {
    if (!span || !(span.members || []).includes(id) || !span.hex) continue;
    windows.push({ hex: hexOf(span.hex), r: span.r || "", from: span.from || "", to: span.to || null, at: span.at ?? null, toAt: span.toAt ?? null });
  }
  return windows;
}

export function windowCoversDay(window, day) {
  if (!window || !day) return false;
  if (window.from && day < window.from) return false;
  if (window.to && day > window.to) return false;
  if (window.to && day === window.to && window.toAt == null) return false;
  return true;
}

function noteNearDay(note, day) {
  const start = Number(note && note.start);
  if (!Number.isFinite(start) || !day) return false;
  if (dayOf(start) === day) return true;
  const from = Date.parse(day + "T00:00:00-07:00");
  const to = from + 86400000;
  return start >= from - LEG_SHIFT_MS && start < to + LEG_SHIFT_MS;
}

export function hexesForPilotDay(id, day, assigns, spans, notes) {
  const seen = new Map();
  for (const window of pilotWindows(id, assigns, spans)) {
    if (!windowCoversDay(window, day)) continue;
    if (!seen.has(window.hex)) seen.set(window.hex, window.r || "");
  }
  for (const note of notes || []) {
    if (!note || !(note.pilots || []).includes(id) || !note.hex) continue;
    if (!noteNearDay(note, day)) continue;
    const hex = hexOf(note.hex);
    if (!seen.has(hex)) seen.set(hex, note.r || "");
  }
  return [...seen.entries()].map(([hex, r]) => ({ hex, r }));
}

export function crewTrainees(crew) {
  if (!crew) return [];
  return (crew.members || []).filter((id) => traineeSeat(crew.setup, crew.seats, id));
}
