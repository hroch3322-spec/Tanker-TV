import type { Base, EteModel, RankedBase, Tail } from "../types";
import { brg, distNM } from "./geo";
import { esc } from "./html";
import { baseTakes, baseTypes, hasBaseType, seatOnly } from "./place-rules.mjs";

export type FinderClass = "L" | "V" | "S2" | "S";

export const FINDER_CLASSES: { id: FinderClass; label: string }[] = [
  { id: "L", label: "LAT capable" },
  { id: "V", label: "VLAT capable" },
  { id: "S2", label: "S-2T" },
  { id: "S", label: "SEAT" },
];

export function parseFinderClass(raw: string | null): FinderClass {
  return FINDER_CLASSES.find((c) => c.id === raw)?.id ?? "L";
}

export function finderClassLabel(cls: FinderClass): string {
  return FINDER_CLASSES.find((c) => c.id === cls)?.label ?? "LAT capable";
}

const TAG_CLASS: Record<string, string> = { VLAT: "vlat", LAT: "lat", MAFFS: "maffs", "S-2T": "s2t", SEAT: "seat", "SEAT only": "seat", "Type not set": "notype" };

export function baseTypeTags(b: Base): string {
  return baseTypes(b).map((t) => `<span class="t ${TAG_CLASS[t]}">${esc(t)}</span>`).join("");
}

export function finderTakes(b: Base, cls: FinderClass, maffs = false): boolean {
  if (!hasBaseType(b) || (maffs && !b.m)) return false;
  if (cls === "V") return !!b.v;
  if (cls === "S") return !!b.s;
  if (cls === "S2") return !!(b.s2 || b.l);
  return !!b.l;
}

export function finderBases(bases: Base[], f: { cls: FinderClass; reqHL?: boolean; reqFL?: boolean; reqM?: boolean }): Base[] {
  return bases.filter((b) => finderTakes(b, f.cls, f.reqM) && (!f.reqHL || b.hl) && (!f.reqFL || b.fl));
}

export function rankBases(bases: Base[], fire: [number, number]): RankedBase[] {
  return bases
    .filter(hasBaseType)
    .map((b) => ({ b, d: distNM(fire[0], fire[1], b.la, b.lo), br: brg(b.la, b.lo, fire[0], fire[1]) }))
    .sort((a, c) => Number(!!a.b.off) - Number(!!c.b.off) || a.d - c.d);
}

/** Bases that may be guessed as this aircraft's destination. */
export function destinationBases(bases: Base[], fl: Tail): Base[] {
  const able = bases.filter((b) => baseTakes(b, fl));
  const open = able.filter((b) => !b.off);
  return open.length ? open : able;
}

/** Nearest base that can load, skipping unavailable ones unless none are left. */
export function loadBaseChoice(bases: Base[], lat: number, lon: number, takes: (b: Base) => boolean): { base: Base; d: number; note: string } | null {
  const able = bases.filter((b) => takes(b) && Number.isFinite(b.la) && Number.isFinite(b.lo));
  if (!able.length) return null;
  const open = able.filter((b) => !b.off);
  const pool = open.length ? open : able;
  let best = pool[0];
  let bestD = distNM(lat, lon, best.la, best.lo);
  for (const b of pool.slice(1)) {
    const d = distNM(lat, lon, b.la, b.lo);
    if (d < bestD) { best = b; bestD = d; }
  }
  const closerOff = able.filter((b) => b.off).map((b) => ({ b, d: distNM(lat, lon, b.la, b.lo) })).filter((row) => row.d < bestD).sort((a, c) => a.d - c.d)[0];
  const note = !open.length
    ? `${best.n} (${best.c}) is unavailable and is the only base that can load.`
    : closerOff
      ? `${closerOff.b.n} (${closerOff.b.c}) is closer but unavailable. Next is ${best.n} (${best.c}).`
      : "";
  return { base: best, d: bestD, note };
}

/** Why an ETE row can't be used from this base, or "" when it can. */
export function eteRefusal(m: EteModel, b: Base): string {
  if (m.needs === "s") return b.s ? "" : "Base does not take SEATs";
  if (m.needs === "v") return b.v ? "" : "Base not VLAT-rated";
  if (m.needs === "m") return b.m ? "" : "Not a MAFFS base";
  if (m.k === "s2t") return b.s2 || b.l ? "" : "Base does not take S-2Ts";
  return b.l ? "" : "Base does not take LATs";
}

/** Rows worth listing. Bases without LAT service list only what they take. */
export function eteRowsFor(models: EteModel[], b: Base): EteModel[] {
  if (b.l) return models.filter((m) => m.needs !== "s" || b.s);
  return models.filter((m) => !eteRefusal(m, b));
}

export function baseCountText(bases: Base[]): string {
  const seats = bases.filter(seatOnly).length;
  const total = `${bases.length} ${bases.length === 1 ? "base" : "bases"}`;
  return seats ? `${total} (${seats} SEAT only)` : total;
}
