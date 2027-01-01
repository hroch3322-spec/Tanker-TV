import type { FleetFilter, FleetKind, Tail } from "../types";
import { todayRole } from "./crews.mjs";

export const FLEET_FILTERS: { id: FleetFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "lat", label: "LAT" },
  { id: "vlat", label: "VLAT" },
  { id: "seat", label: "SEAT" },
  { id: "scooper", label: "Scooper" },
  { id: "lead", label: "Leads/ASMs" },
  { id: "aa", label: "Air Attacks" },
  { id: "recon", label: "Detection / Recon" },
  { id: "custom", label: "Custom" },
];

export const KIND_ORDER: FleetKind[] = ["lat", "vlat", "seat", "scooper", "lead", "aa", "recon"];

export const KIND_LABEL: Record<FleetKind, string> = {
  lat: "LAT",
  vlat: "VLAT",
  seat: "SEAT",
  scooper: "Scooper",
  lead: "Lead/ASM",
  aa: "Air Attack",
  recon: "Detection / Recon",
};

export const KIND_GROUP: Record<FleetKind, string> = {
  lat: "Large airtankers",
  vlat: "Very large airtankers",
  seat: "SEATs",
  scooper: "Scoopers",
  lead: "Leads / ASMs",
  aa: "Air Attacks",
  recon: "Detection / Recon",
};

export const WATCH_KEY = "atv_watch";
export const FF_KEY = "atv_ff";

export function kindOf(fl: Tail): FleetKind {
  return fl.k || (fl.v ? "vlat" : "lat");
}

export function isTanker(fl: Tail): boolean {
  const k = kindOf(fl);
  return k === "lat" || k === "vlat" || k === "seat";
}

export function hasHex(fl: Tail): boolean {
  return /^[0-9a-f]{6}$/.test(fl.h || "");
}

export function filterFleet(F: Tail[], ff: FleetFilter, customIds: Iterable<string>, showRecon = true): Tail[] {
  if (ff === "all") return showRecon ? F : F.filter((f) => kindOf(f) !== "recon");
  if (ff === "custom") {
    const want = customIds instanceof Set ? customIds : new Set(customIds);
    return F.filter((f) => want.has(f.id) || want.has(String((f as Tail & { aircraftId?: string }).aircraftId || f.r || "")));
  }
  return F.filter((f) => kindOf(f) === ff);
}

export function parseFilter(raw: string | null): FleetFilter {
  const v = (raw || "").toLowerCase();
  if (v === "custom" || (KIND_ORDER as string[]).includes(v)) return v as FleetFilter;
  return "all";
}

export function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  const seen: Record<string, number> = {};
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}

export function loadWatch(): string[] {
  try {
    const s = localStorage.getItem(WATCH_KEY);
    const a = s ? JSON.parse(s) : [];
    return Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveWatch(ids: string[]) {
  try {
    localStorage.setItem(WATCH_KEY, JSON.stringify(ids));
  } catch {
    /* ignore quota / private mode */
  }
}

export function loadSavedFilter(): FleetFilter {
  try {
    return parseFilter(localStorage.getItem(FF_KEY));
  } catch {
    return "all";
  }
}

export function saveFilter(ff: FleetFilter) {
  try {
    localStorage.setItem(FF_KEY, ff);
  } catch {
    /* ignore */
  }
}

export function classLine(fl: Tail): string {
  const k = kindOf(fl);
  if (k === "lat" || k === "vlat" || k === "seat" || k === "scooper") {
    return KIND_LABEL[k] + (fl.mf ? " · MAFFS" : "") + (fl.g ? " · " + fl.g.toLocaleString() : "");
  }
  if (k === "lead") {
    if (fl.loose || (!fl.pilotId && !fl.withPilot)) return "Leadplane, no pilot";
    const role = todayRole(fl);
    if (role === "asm") return "ASM";
    if (role === "training") return "In training";
    if (role === "leadplane") return "Leadplane";
    return "Lead or ASM not confirmed";
  }
  return KIND_LABEL[k];
}

export const RECON_KEY = "atv_show_recon";
export const NO_TRACKING = "No tracking code, can't be tracked";

/** "Starts at ..." for one of our base codes, otherwise the text as given. */
export function homeBaseText(fl: Pick<Tail, "hb">, bases: { c: string; n: string }[]): string {
  const hb = (fl.hb || "").trim();
  if (!hb) return "";
  const base = bases.find((b) => b.c === hb.toUpperCase());
  return base ? `Starts at ${base.n} (${base.c})` : `Home base: ${hb}`;
}

const idOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
/** Sorts "KS T-803" right after "T-803". */
export function compareIds(a: string, b: string): number {
  const core = (id: string) => id.replace(/^[A-Za-z]{2}\s+(?=\S)/, "");
  return idOrder.compare(core(a), core(b)) || idOrder.compare(a, b);
}

export function reconButtonText(count: number, shown: boolean): string {
  return `${shown ? "Hide" : "Show"} ${count} detection and recon`;
}

/** Board counts. Aircraft with no tracking code are counted apart from "no signal". */
export function boardCounts(states: { fl: Tail; c: { code: string } }[]) {
  const cts: Record<string, number> = { fire: 0, base: 0, air: 0, gndoff: 0, nosig: 0, lastseen: 0, untracked: 0 };
  for (const s of states) cts[s.c.code === "nosig" && !hasHex(s.fl) ? "untracked" : s.c.code]++;
  return cts;
}
