import type { Base, FleetKind, Tail } from "../types";
import { isGacc } from "./tac";

export const ROSTER_KEY = "atv_roster";

const KINDS: FleetKind[] = ["lat", "vlat", "scooper", "lead", "aa"];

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

function iso(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

export function tailError(t: Tail, others: Tail[]): string | null {
  const id = t.id.trim();
  if (!id) return "Tanker number is required.";
  if (others.some((o) => o.id.trim().toUpperCase() === id.toUpperCase())) return `${id} is already on the roster.`;
  if (t.h && !/^[0-9a-f]{6}$/i.test(t.h)) return "ADS-B hex must be 6 hex characters, or blank.";
  if (!KINDS.includes(t.k)) return "Pick a kind.";
  if (!Number.isFinite(t.g) || t.g < 0) return "Gallons must be a number, zero or more.";
  if (t.k === "lead" && t.role !== "leadplane" && t.role !== "asm") return "Pick Leadplane or ASM.";
  if (t.delay != null && (!Number.isFinite(t.delay) || t.delay < 0)) return "Delay before takeoff must be zero or more minutes.";
  if (t.spd != null && (!Number.isFinite(t.spd) || t.spd < 0)) return "Cruise speed must be zero or more knots, or blank.";
  for (const range of t.mp ?? []) {
    if (!iso(range[0]) || !iso(range[1])) return "Each MAP window needs a start and end date.";
    if (range[0] > range[1]) return "A MAP window ends before it starts.";
  }
  for (const day of t.do ?? []) {
    if (!iso(day)) return `Day off ${day} needs YYYY-MM-DD.`;
  }
  return null;
}

export function baseError(b: Base, others: Base[]): string | null {
  if (!b.n.trim()) return "Base name is required.";
  const code = b.c.trim().toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(code)) return "Code is the 3 or 4 letter airport identifier.";
  if (others.some((o) => o.c.trim().toUpperCase() === code)) return `${code} is already on the roster.`;
  if (!isGacc(b.g)) return "Pick a region.";
  if (!Number.isFinite(b.la) || b.la < 18 || b.la > 72) return "Enter a latitude between 18 and 72.";
  if (!Number.isFinite(b.lo) || b.lo < -170 || b.lo > -66) return "Enter a longitude. A west longitude can be typed without a minus sign.";
  if (!Number.isFinite(b.el)) return "Elevation must be a number.";
  for (const range of b.mp ?? []) {
    if (!iso(range[0]) || !iso(range[1])) return "Each MAP window needs a start and end date.";
    if (range[0] > range[1]) return "A MAP window ends before it starts.";
  }
  return null;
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
  return [t.id, t.r, t.h, t.t, t.o, t.k, role].join(" ").toLowerCase().includes(s);
}

export function matchBase(q: string, b: Base): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [b.n, b.c, b.g, b.d, b.rt, b.rf, b.hz].join(" ").toLowerCase().includes(s);
}
