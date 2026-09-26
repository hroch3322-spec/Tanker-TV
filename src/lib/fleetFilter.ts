import type { FleetFilter, FleetKind, Tail } from "../types";

export const FLEET_FILTERS: { id: FleetFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "lat", label: "LAT" },
  { id: "vlat", label: "VLAT" },
  { id: "scooper", label: "Scooper" },
  { id: "lead", label: "Leads/ASMs" },
  { id: "aa", label: "Air Attacks" },
  { id: "custom", label: "Custom" },
];

export const KIND_ORDER: FleetKind[] = ["lat", "vlat", "scooper", "lead", "aa"];

export const KIND_LABEL: Record<FleetKind, string> = {
  lat: "LAT",
  vlat: "VLAT",
  scooper: "Scooper",
  lead: "Lead/ASM",
  aa: "Air Attack",
};

export const KIND_GROUP: Record<FleetKind, string> = {
  lat: "Large airtankers",
  vlat: "Very large airtankers",
  scooper: "Scoopers",
  lead: "Leads / ASMs",
  aa: "Air Attacks",
};

export const WATCH_KEY = "atv_watch";
export const FF_KEY = "atv_ff";

export function kindOf(fl: Tail): FleetKind {
  return fl.k || (fl.v ? "vlat" : "lat");
}

export function isTanker(fl: Tail): boolean {
  const k = kindOf(fl);
  return k === "lat" || k === "vlat";
}

export function hasHex(fl: Tail): boolean {
  return /^[0-9a-f]{6}$/.test(fl.h || "");
}

export function filterFleet(F: Tail[], ff: FleetFilter, customIds: Iterable<string>): Tail[] {
  if (ff === "all") return F;
  if (ff === "custom") {
    const want = customIds instanceof Set ? customIds : new Set(customIds);
    return F.filter((f) => want.has(f.id));
  }
  return F.filter((f) => kindOf(f) === ff);
}

export function parseFilter(raw: string | null): FleetFilter {
  const v = (raw || "").toLowerCase();
  if (v === "lat" || v === "vlat" || v === "scooper" || v === "lead" || v === "aa" || v === "custom")
    return v;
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
  if (k === "lat" || k === "vlat" || k === "scooper") {
    return KIND_LABEL[k] + (fl.mf ? " · MAFFS" : "") + (fl.g ? " · " + fl.g.toLocaleString() : "");
  }
  if (k === "lead") return fl.role === "asm" ? "ASM" : "Leadplane";
  return KIND_LABEL[k];
}
