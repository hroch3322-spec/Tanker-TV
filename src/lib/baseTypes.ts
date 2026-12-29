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
    .sort((a, c) => a.d - c.d);
}

/** Bases that may be guessed as this aircraft's destination. */
export function destinationBases(bases: Base[], fl: Tail): Base[] {
  return bases.filter((b) => baseTakes(b, fl));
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
