import type { Tail } from "../types";
import { distNM } from "./geo";
import { todayRole } from "./crews.mjs";

/** Air Attack, Lead, ASM, and HLCO. A LAT or VLAT is not one of these. */
export type SupervisionKind = "Air Attack" | "Lead" | "ASM" | "HLCO";

export const SUNSET_SUPERVISION_MSG = "Aerial supervision needs to be on scene when drop is made.";

/** Live groundspeed below this is not used as an enroute speed. */
export const SUPERVISION_GS_MIN = 60;

export function supervisionKind(fl: Pick<Tail, "k" | "role" | "t" | "id">): SupervisionKind | null {
  if (fl.k === "recon" || fl.k === "seat") return null;
  if (fl.role === "hlco" || /hlco/i.test(fl.t || "") || /hlco/i.test(fl.id || "")) return "HLCO";
  if (fl.k === "aa") return "Air Attack";
  if (fl.k === "lead") {
    const role = todayRole(fl);
    if (role === "asm") return "ASM";
    if (role === "leadplane" || role === "training") return "Lead";
    return "Lead";
  }
  return null;
}

export type SupFix = {
  id: string;
  kind: SupervisionKind;
  where: string;
  lat: number;
  lon: number;
  spd: number | null;
  gs: number | null;
  airborne: boolean;
  launchMin: number | null;
};

/**
 * Airborne and moving: distance ÷ live groundspeed. Otherwise distance ÷ cruise TAS,
 * plus startup when still on the ground. No flat 10-minute allowance. No invented speed.
 */
export function supervisionEtaMin(
  distNm: number,
  fix: Pick<SupFix, "spd" | "gs" | "airborne" | "launchMin">,
): number | null {
  if (!(distNm >= 0)) return null;
  if (fix.airborne && fix.gs != null && fix.gs > SUPERVISION_GS_MIN) return (distNm / fix.gs) * 60;
  if (fix.spd != null && fix.spd > 0) {
    if (!fix.airborne && (fix.launchMin == null || !Number.isFinite(fix.launchMin))) return null;
    const launch = fix.airborne ? 0 : Math.max(0, fix.launchMin || 0);
    return (distNm / fix.spd) * 60 + launch;
  }
  return null;
}

/** Platforms that have a position, soonest arrival first. A missing ETA sorts after a known one. */
export function closestSupervision(
  fixes: SupFix[],
  fireLa: number,
  fireLo: number,
  n = 2,
): { fix: SupFix; dist: number; eta: number | null }[] {
  return fixes
    .filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lon))
    .map((fix) => {
      const dist = distNM(fireLa, fireLo, fix.lat, fix.lon);
      return { fix, dist, eta: supervisionEtaMin(dist, fix) };
    })
    .sort((a, b) => (a.eta ?? Number.POSITIVE_INFINITY) - (b.eta ?? Number.POSITIVE_INFINITY) || a.dist - b.dist)
    .slice(0, n);
}

/** Arrival from 30 minutes before sunset through the last legal drop (pumpkin, or civil end in Alaska). */
export function arrivesInSunsetSupervision(arrival: Date, sunset: Date | null, dropEnd: Date | null): boolean {
  if (!sunset || !dropEnd) return false;
  const t = arrival.getTime();
  return t >= sunset.getTime() - 30 * 60_000 && t <= dropEnd.getTime();
}
