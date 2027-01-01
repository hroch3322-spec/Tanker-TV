import type { Base, Tail } from "../types";
import { baseError as sharedBaseError, tailError as sharedTailError } from "./roster-rules.mjs";
import { leadSearchBits } from "./leadPage.mjs";

export const ROSTER_KEY = "atv_roster";

export function parseRoster(raw: string | null): { bases: Base[]; fleet: Tail[] } | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as { bases?: unknown; fleet?: unknown };
    if (!Array.isArray(j.bases) || !Array.isArray(j.fleet)) return null;
    return { bases: j.bases as Base[], fleet: j.fleet as Tail[] };
  } catch {
    return null;
  }
}

export function replaceAll<T>(target: T[], next: T[]) {
  target.splice(0, target.length, ...next);
}

/** Old wrong hexes. A saved roster is updated only when the N-number still matches and the hex is still the old one. */
const HEX_REPAIRS = [
  { id: "T-40", r: "N470NA", from: "a5c243", to: "a5c247" },
  { id: "T-41", r: "N471NA", from: "a5c5fa", to: "a5c5fe" },
  { id: "T-160", r: "N839AC", from: "ab7165", to: "ab79cc" },
  { id: "T-167", r: "N635AC", from: "a854a2", to: "a85052" },
];

export function repairSavedHexes(saved: Tail[]): { fleet: Tail[]; changed: boolean } {
  let changed = false;
  const fleet = saved.map((tail) => {
    const fix = HEX_REPAIRS.find((row) => row.id === tail.id);
    if (!fix) return tail;
    if ((tail.r || "").toUpperCase() !== fix.r) return tail;
    if ((tail.h || "").toLowerCase() !== fix.from) return tail;
    changed = true;
    return { ...tail, h: fix.to };
  });
  return { fleet, changed };
}

/** Copy a bundled silhouette onto a saved tail of the same N-number when that tail has none. */
export function mergeBundledShapes(saved: Tail[], bundled: Tail[]): Tail[] {
  const byId = new Map(bundled.map((t) => [t.id, t]));
  return saved.map((t) => {
    const b = byId.get(t.id);
    if (!b || (t.r || "") !== (b.r || "")) return t;
    const next = { ...t };
    if (!next.sil && b.sil) next.sil = b.sil;
    if ((next.t === "Leadplane" || next.t === "Air Attack") && b.t && b.t !== next.t) next.t = b.t;
    if (next.leadMatch == null && b.leadMatch === false) next.leadMatch = false;
    return next;
  });
}

export function blankTail(): Tail {
  return { id: "", r: "", h: "", t: "", o: "", g: 0, v: false, k: "lat" };
}

export function blankBase(): Base {
  return {
    n: "",
    c: "",
    g: "NWCC",
    la: Number.NaN,
    lo: Number.NaN,
    el: 0,
    v: false,
    l: true,
    m: false,
    p: "",
    pk: "",
    ls: "",
    oc: "",
    hl: false,
    fl: false,
    hr: false,
    rt: "",
    rf: "",
    d: "",
    hz: "",
    bf: false,
  };
}

export function tailError(t: Tail, others: Tail[]): string | null {
  return sharedTailError(t, others);
}

export function baseError(b: Base, others: Base[]): string | null {
  return sharedBaseError(b, others);
}

/** US bases are west of Greenwich. A positive longitude is treated as west. */
export function westLon(lo: number): number {
  if (Number.isFinite(lo) && lo > 0 && lo <= 180) return -lo;
  return lo;
}

export function matchTail(q: string, t: Tail): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const role = t.role === "asm" ? "asm" : t.k === "lead" ? "leadplane" : "";
  const leadBits = t.k === "lead" ? [...leadSearchBits(t.pilotId || t.id, t.leadShow), ...(t.crewMate ? leadSearchBits(t.crewMate, "") : [])] : [];
  return [t.id, t.pilotId || "", t.crewMate || "", t.aircraftId || "", t.r, t.h, t.t, t.o, t.k, role, t.hb || "", ...leadBits].join(" ").toLowerCase().includes(s);
}

export function matchBase(q: string, b: Base): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [b.n, b.c, b.g, b.d, b.rt, b.rf, b.hz].join(" ").toLowerCase().includes(s);
}
