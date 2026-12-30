import type { Tail } from "../types";
import { kindOf } from "./fleetFilter";
import { distNM } from "./geo";
import { cruiseTas, typicalCruiseKt } from "./cruise";
import { dutyStatus, isDayOff, mapStatus, onMap } from "./mapdates";
import { fmtAge } from "./parse";
import { keyFor } from "./silhouettes";
import { canBeGreen, todayRole } from "./crews.mjs";

/** Why a tanker needs a Leadplane or ASM on scene first. VLAT outranks MAFFS, which outranks Non-IA. */
export type LeadNeed = "vlat" | "maffs" | "nia";

export type LeadRole = "leadplane" | "asm";

export const LEAD_LABEL: Record<LeadNeed, string> = {
  vlat: "VLAT — LEAD/ASM REQUIRED",
  maffs: "MAFFS — LEAD/ASM REQUIRED",
  nia: "NON-IA RATED AIRTANKER — LEAD/ASM REQUIRED",
};

export const LEAD_TIP: Record<LeadNeed, string> = {
  vlat: "Leadplane or ASM required for all VLAT retardant drops (except on a jettison area). Lead/ASM must be on scene before the VLAT arrives over the fire.",
  maffs: "Leadplane or ASM required for all MAFFS drops (except on a jettison area).",
  nia: "PIC is not IA rated. A Leadplane or ASM must be on scene before this airtanker arrives over the fire.",
};

export const HOLD_TEXT: Record<LeadNeed, string> = {
  vlat: "HOLD — Lead/ASM ETA later than VLAT. VLAT cannot arrive over the fire before Lead/ASM.",
  maffs: "HOLD — Lead/ASM ETA later than MAFFS. Plan Lead/ASM arrival before MAFFS reaches the fire.",
  nia: "HOLD — Lead/ASM ETA later than airtanker. Airtanker cannot arrive over the fire before Lead/ASM.",
};

export const CANNOT_DROP: Record<LeadNeed, string> = {
  vlat: "VLAT",
  maffs: "MAFFS",
  nia: "NON-IA RATED AIRTANKER",
};

export function isVlat(fl: Pick<Tail, "k" | "v">): boolean {
  return kindOf(fl as Tail) === "vlat";
}

export function isMaffsShip(fl: Pick<Tail, "mf">): boolean {
  return !!fl.mf;
}

/** Automatic for VLAT and MAFFS. Non-IA only when the toggle is on and an AKTP is not in the right seat. */
export function leadNeed(fl: Tail): LeadNeed | null {
  if (fl.k === "recon") return null;
  if (isVlat(fl)) return "vlat";
  if (isMaffsShip(fl)) return "maffs";
  if (fl.nia && !fl.aktp) return "nia";
  return null;
}

/** AKTP clears the requirement for a Non-IA airtanker only. */
export function aktpClears(fl: Tail): boolean {
  return fl.k !== "recon" && !!fl.nia && !!fl.aktp && !isVlat(fl) && !isMaffsShip(fl);
}

export function leadRole(fl: Pick<Tail, "k" | "role" | "q" | "onboard">): LeadRole | null {
  if (fl.k !== "lead") return null;
  if (fl.role === "hlco") return null;
  const role = todayRole(fl);
  if (role === "asm") return "asm";
  if (role === "leadplane") return "leadplane";
  return null;
}

export function fmtHM(min: number): string {
  const m = Math.max(0, Math.round(min));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

export type LeadFix = {
  id: string;
  base: string;
  lat: number;
  lon: number;
  spd: number | null;
  launchMin: number | null;
  airborne: boolean;
  canGreen?: boolean;
  speedTypical?: boolean;
  notes?: string[];
  reasons?: string[];
};

/** Typical cruise only when the roster type or silhouette is a known shape. */
export function typicalLeadSpeed(fl: Pick<Tail, "spd" | "sil" | "t">): { spd: number; typical: boolean } | null {
  if (fl.spd != null && fl.spd > 0) return { spd: fl.spd, typical: false };
  const byModel = typicalCruiseKt(fl.t);
  if (byModel != null) return { spd: byModel, typical: true };
  const shape = fl.sil && cruiseTas(fl.sil) != null ? fl.sil : keyFor(fl.t);
  if (!shape || shape === "GENERIC") return null;
  const typical = cruiseTas(shape);
  if (typical == null) return null;
  return { spd: typical, typical: true };
}

/** Airborne position older than this is not used. */
export const LEAD_AIRBORNE_MAX_AGE_S = 600;
/** A lead held on a ramp and last seen longer ago than this cannot produce green. */
export const LEAD_RAMP_GREEN_MAX_AGE_S = 3600;

export type LeadDuty = "on" | "off" | "unknown";

/** Duty uses the lead's own time zone. Missing MAP, missing days off, or a missing time zone stay unknown. */
export function leadDuty(
  fl: Pick<Tail, "sc" | "mp" | "do" | "wk" | "wkAdd" | "wkSkip" | "staff7" | "ms">,
  when: Date,
  tz: string | null | undefined,
): LeadDuty {
  if (fl.ms === "mech" || fl.ms === "ua" || fl.ms === "do" || fl.ms === "c") return "off";
  if (!tz) return "unknown";
  if (fl.sc?.length) {
    const d = dutyStatus(fl, when, tz);
    if (d.contractOnly) return d.dayOff ? "off" : "unknown";
  }
  if (fl.mp == null) return "unknown";
  if (mapStatus(fl, when, tz) === "missing") return "unknown";
  if (!fl.staff7 && fl.do == null && fl.wk == null) return "unknown";
  if (isDayOff(fl, when, tz)) return "off";
  if (onMap(fl, when, tz) === false) return "off";
  return "on";
}

export function leadLeftOutOfMatching(fl: Pick<Tail, "leadMatch">): boolean {
  return fl.leadMatch === false;
}

const DUTY_ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
];

/**
 * True only when the tanker is not known to be on a day off or off MAP.
 * With no time zone, hide the tanker if any US zone used by this tool would call it off.
 */
export function tankerAvailableForEte(
  fl: Pick<Tail, "sc" | "mp" | "do" | "wk" | "wkAdd" | "wkSkip" | "staff7" | "ms">,
  when: Date,
  tz: string | null | undefined,
): boolean {
  if (fl.ms === "mech" || fl.ms === "ua" || fl.ms === "do" || fl.ms === "c") return false;
  if (tz) return leadDuty(fl, when, tz) !== "off";
  return !DUTY_ZONES.some((zone) => leadDuty(fl, when, zone) === "off");
}

/** "TX contract, check availability", or "" when the aircraft isn't on a state contract alone. */
export function contractCheck(fl: Pick<Tail, "sc" | "mp">, when: Date, tz: string | null | undefined): string {
  return fl.sc?.length ? dutyStatus({ mp: fl.mp, sc: fl.sc }, when, tz || undefined).check : "";
}

export function isDayOffAt(fl: Pick<Tail, "sc" | "mp" | "do" | "wk" | "wkAdd" | "wkSkip" | "staff7">, when: Date, tz: string | null | undefined): boolean {
  return !!tz && isDayOff(fl, when, tz);
}

export function leadCanBeTracked(fl: Pick<Tail, "r" | "h">): boolean {
  return !!(fl.r || "").trim() && /^[0-9a-f]{6}$/i.test(fl.h || "");
}

export type LeadSight = {
  id: string;
  leadMatch?: boolean;
  r: string;
  h: string;
  mp?: [string, string][];
  sc?: Tail["sc"];
  do?: string[];
  wk?: { days: number[]; from?: string }[];
  wkAdd?: string[];
  wkSkip?: string[];
  staff7?: boolean;
  lat: number | null;
  lon: number | null;
  ageSec: number | null;
  airborne: boolean;
  onRamp: boolean;
  tz: string | null;
  workingFire: FirePlace | null;
};

export type FirePlace = {
  id: string | null;
  name: string | null;
  lat: number | null;
  lon: number | null;
};

export type SelectedPoint = {
  lat: number;
  lon: number;
  fire: FirePlace | null;
};

const SAME_FIRE_NM = 1;
const OTHER_FIRE_NM = 10;

/**
 * Whether a lead working a fire is on the selected fire.
 * different: labeled and cannot produce green.
 * unknown: cannot tell, so no green.
 */
export function fireConflict(working: FirePlace | null, selected: SelectedPoint): "none" | "same" | "different" | "unknown" {
  if (!working) return "none";
  const workLat = working.lat;
  const workLon = working.lon;
  const hasWorkPlace = workLat != null && workLon != null && Number.isFinite(workLat) && Number.isFinite(workLon);
  if (selected.fire) {
    const sel = selected.fire;
    if (working.id && sel.id) return working.id === sel.id ? "same" : "different";
    const selLat = sel.lat ?? selected.lat;
    const selLon = sel.lon ?? selected.lon;
    if (!hasWorkPlace || !Number.isFinite(selLat) || !Number.isFinite(selLon)) return "unknown";
    const gap = distNM(workLat!, workLon!, selLat, selLon);
    if (gap <= SAME_FIRE_NM) return "same";
    if (gap > OTHER_FIRE_NM) return "different";
    return "unknown";
  }
  if (!hasWorkPlace) return "unknown";
  if (distNM(workLat!, workLon!, selected.lat, selected.lon) > OTHER_FIRE_NM) return "different";
  return "unknown";
}

export type LeadMatch = {
  id: string;
  kept: boolean;
  listed: boolean;
  usePosition: boolean;
  canGreen: boolean;
  reasons: string[];
  notes: string[];
};

/**
 * Who can be matched. Day off and off MAP are left out.
 * Unknown duty, a stale feed, another fire, an old ramp sighting, and a missing track stay listed and cannot produce green.
 */
export function assessLeadMatch(
  sight: LeadSight,
  when: Date,
  opts: { feedStale: boolean; selected: SelectedPoint },
): LeadMatch {
  const reasons: string[] = [];
  const notes: string[] = [];
  if (leadLeftOutOfMatching(sight)) {
    return { id: sight.id, kept: false, listed: false, usePosition: false, canGreen: false, reasons: ["left out of matching"], notes };
  }
  const duty = leadDuty(sight, when, sight.tz);
  if (duty === "off") {
    return { id: sight.id, kept: false, listed: false, usePosition: false, canGreen: false, reasons: ["day off or off MAP"], notes };
  }
  if (!leadCanBeTracked(sight)) {
    reasons.push("can't be tracked");
    return { id: sight.id, kept: true, listed: true, usePosition: false, canGreen: false, reasons, notes };
  }
  const check = sight.sc?.length && sight.tz ? dutyStatus(sight, when, sight.tz).check : "";
  if (check) {
    notes.push(check);
    reasons.push(check);
  } else if (duty === "unknown") {
    notes.push("duty status unknown");
    reasons.push("duty status unknown");
  }
  const age = sight.ageSec;
  if (sight.airborne && (age == null || age > LEAD_AIRBORNE_MAX_AGE_S)) {
    reasons.push("airborne position over 10 minutes old");
    return { id: sight.id, kept: true, listed: true, usePosition: false, canGreen: false, reasons, notes };
  }
  if (sight.onRamp) {
    if (age == null) {
      reasons.push("last seen time unknown");
    } else {
      notes.push("last seen " + fmtAge(age) + " ago");
      if (age > LEAD_RAMP_GREEN_MAX_AGE_S) reasons.push("last seen over 60 minutes ago");
    }
  }
  if (sight.lat == null || sight.lon == null || !Number.isFinite(sight.lat) || !Number.isFinite(sight.lon)) {
    reasons.push("no position");
  }
  const conflict = fireConflict(sight.workingFire, opts.selected);
  if (conflict === "different") {
    notes.push("working a different fire");
    reasons.push("working a different fire");
  } else if (conflict === "unknown") {
    notes.push("fire assignment unknown");
    reasons.push("fire assignment unknown");
  }
  if (opts.feedStale) reasons.push("feed is stale");
  const usePosition = sight.lat != null && sight.lon != null && Number.isFinite(sight.lat) && Number.isFinite(sight.lon) && !(sight.airborne && (age == null || age > LEAD_AIRBORNE_MAX_AGE_S));
  const canGreen = reasons.length === 0 && usePosition;
  return { id: sight.id, kept: true, listed: true, usePosition, canGreen, reasons, notes };
}

export function leadEtaMin(distanceNm: number, fix: LeadFix): number | null {
  if (fix.spd == null || !(fix.spd > 0) || !(distanceNm >= 0)) return null;
  if (!fix.airborne && (fix.launchMin == null || !Number.isFinite(fix.launchMin))) return null;
  const launch = fix.airborne ? 0 : Math.max(0, fix.launchMin || 0);
  return (distanceNm / fix.spd) * 60 + launch;
}

export const LEAD_GREEN_TEXT = "Lead/ASM estimated to arrive first, confirm with dispatch";
export const LEAD_AMBER_TEXT = "Timing is close, confirm with dispatch";
export const LEAD_UNKNOWN_TEXT = "Lead/ASM timing unknown, confirm with dispatch";
export const VLAT_FS_LINE = "FS Standards 2026: Lead/ASM on scene before the VLAT arrives over the fire";
export const VLAT_PMS_LINE = "PMS 505 Dec 2026: Lead/ASM on scene before the VLAT is dispatched";
export const LEAD_ON_SCENE_NM = 10;

/** Ahead means the lead ETA is strictly earlier. A tie is not ahead. */
export function leadTimingTone(leadEta: number, tankerMin: number): "hold" | "amber" | "ahead" {
  const ahead = tankerMin - leadEta;
  if (!(ahead > 0)) return "hold";
  if (ahead < 5) return "amber";
  return "ahead";
}

export function leadOnSceneNow(
  lead: { lat: number; lon: number; airborne: boolean; ageSec: number | null },
  fireLa: number,
  fireLo: number,
  feedStale: boolean,
): boolean {
  if (feedStale || !lead.airborne) return false;
  if (lead.ageSec == null || lead.ageSec > LEAD_AIRBORNE_MAX_AGE_S) return false;
  if (!Number.isFinite(lead.lat) || !Number.isFinite(lead.lon)) return false;
  return distNM(fireLa, fireLo, lead.lat, lead.lon) <= LEAD_ON_SCENE_NM;
}

/** Earliest lead that can support a timing result. Unqualified leads do not hide it. */
export function earliestQualifiedLead<T extends { fix: { canGreen?: boolean }; eta: number }>(ranked: T[]): T | null {
  return ranked.find((row) => row.fix.canGreen !== false) ?? null;
}

export function rankLeadAsm(
  fixes: LeadFix[],
  fireLa: number,
  fireLo: number,
): { ranked: { fix: LeadFix; eta: number; dist: number }[]; noSpeed: { fix: LeadFix; dist: number }[] } {
  const scored = fixes
    .filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lon))
    .map((fix) => ({ fix, dist: distNM(fireLa, fireLo, fix.lat, fix.lon) }));
  const ranked = scored
    .map((s) => ({ ...s, eta: leadEtaMin(s.dist, s.fix) }))
    .filter((s): s is { fix: LeadFix; dist: number; eta: number } => s.eta != null)
    .sort((a, b) => a.eta - b.eta || a.dist - b.dist);
  const noSpeed = scored
    .filter((s) => leadEtaMin(s.dist, s.fix) == null)
    .sort((a, b) => a.dist - b.dist);
  return { ranked, noSpeed };
}
