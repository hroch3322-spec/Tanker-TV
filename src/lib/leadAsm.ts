import type { Tail } from "../types";
import { kindOf } from "./fleetFilter";
import { distNM } from "./geo";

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
  if (isVlat(fl)) return "vlat";
  if (isMaffsShip(fl)) return "maffs";
  if (fl.nia && !fl.aktp) return "nia";
  return null;
}

/** AKTP clears the requirement for a Non-IA airtanker only. */
export function aktpClears(fl: Tail): boolean {
  return !!fl.nia && !!fl.aktp && !isVlat(fl) && !isMaffsShip(fl);
}

export function leadRole(fl: Pick<Tail, "k" | "role">): LeadRole | null {
  if (fl.k !== "lead") return null;
  return fl.role === "asm" ? "asm" : "leadplane";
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
  launchMin: number;
  airborne: boolean;
};

export function leadEtaMin(distanceNm: number, fix: LeadFix): number | null {
  if (fix.spd == null || !(fix.spd > 0) || !(distanceNm >= 0)) return null;
  const launch = fix.airborne ? 0 : Math.max(0, fix.launchMin || 0);
  return (distanceNm / fix.spd) * 60 + launch;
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
    .sort((a, b) => a.eta - b.eta || a.dist - b.dist)
    .slice(0, 2);
  const noSpeed = scored
    .filter((s) => leadEtaMin(s.dist, s.fix) == null)
    .sort((a, b) => a.dist - b.dist);
  return { ranked, noSpeed };
}
