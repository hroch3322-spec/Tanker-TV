import type { Base, FleetKind } from "../types";
import { esc } from "./html";
import { compareIds } from "./fleetFilter";
import { baseCardSeen, lastSeenLabel, rowStamp, type LastSeenRow } from "./lastSeen";

/** Geographic area codes stored on each base (`g` in the ATBD roster). */
export const GACCS: { code: string; name: string; short: string }[] = [
  { code: "AKCC", name: "Alaska", short: "Alaska" },
  { code: "NWCC", name: "Northwest", short: "Northwest" },
  { code: "NOCC", name: "Northern California", short: "NorCal" },
  { code: "SOCC", name: "Southern California", short: "SoCal" },
  { code: "NRCC", name: "Northern Rockies", short: "N. Rockies" },
  { code: "GBCC", name: "Great Basin", short: "Great Basin" },
  { code: "SWCC", name: "Southwest", short: "Southwest" },
  { code: "RMCC", name: "Rocky Mountain", short: "Rockies" },
  { code: "EACC", name: "Eastern", short: "Eastern" },
  { code: "SACC", name: "Southern", short: "Southern" },
];

export const NATIONAL = "national";

export function isGacc(code: string): boolean {
  return GACCS.some((g) => g.code === code);
}

export function gaccName(code: string): string {
  return GACCS.find((g) => g.code === code)?.name ?? code;
}

export type BaseStatus = "open" | "closed" | "missing";
export type TacKind = "base" | "air" | "fire" | "gndoff" | "nosig";

export type TacShip = {
  id: string;
  label?: string;
  reg: string;
  type: string;
  daysOff: boolean;
  /** Read from the aircraft MAP: Day off, Off MAP, On MAP, or an em dash when no calendar exists. */
  duty: string;
  where: string;
  atBase: string | null;
  /** Airport code: the ramp when parked, otherwise the nearest base. */
  near: string | null;
  area: string | null;
  kind: TacKind;
  fleet: FleetKind;
  /** Not seen in 30 days, or never recorded. Shown in the closed list. */
  quiet?: boolean;
  /** Place-local last seen stamp, when this ship is not live. */
  seen?: string | null;
  live?: boolean;
  landingNotSeen?: boolean;
  /** Has a position more than 500 NM from every base. */
  outside?: boolean;
  /** Show `where` in full even when live. */
  worded?: boolean;
  onMap?: boolean;
  onContract?: boolean;
};

export type TacBaseRow = {
  code: string;
  name: string;
  gacc: string;
  /** From the base MAP window. Null means the daily report lists no MAP for this base. */
  status: BaseStatus | null;
  map: string | null;
  statusText?: string | null;
  seatOnly?: boolean;
};

export type TacGroup = {
  gacc: string;
  name: string;
  /** Ships on a ramp in this region plus ships in the region that are not at a base. */
  aircraft: number;
  bases: { base: TacBaseRow; ships: TacShip[] }[];
  /** SEAT only bases, listed after the others. */
  seats: { base: TacBaseRow; ships: TacShip[] }[];
  seatsOpen: boolean;
  /** In this region, not parked at a base. */
  loose: TacShip[];
};

export type TacBuilt = {
  scope: string;
  scopeLabel: string;
  openCount: number;
  closedCount: number;
  unmarkedCount: number;
  notLoadedCount: number;
  daysOffCount: number;
  onMapCount: number;
  contractCount: number;
  shipCount: number;
  liveCount: number;
  lastSeenCount: number;
  groups: TacGroup[];
  offRamp: TacShip[];
  /** Off-ramp ships with no region. */
  unassigned: TacShip[];
  /** Not seen in 30 days, or never recorded. */
  quiet: TacShip[];
  outside: TacShip[];
};

const KIND_RANK: Record<TacKind, number> = { fire: 0, air: 1, gndoff: 2, base: 3, nosig: 4 };

function shipSort(a: TacShip, b: TacShip): number {
  if (a.daysOff !== b.daysOff) return a.daysOff ? 1 : -1;
  const k = KIND_RANK[a.kind] - KIND_RANK[b.kind];
  if (k) return k;
  return compareIds(a.id, b.id);
}

const EMPTY_COUNTS: Record<FleetKind, number> = { vlat: 0, lat: 0, seat: 0, scooper: 0, aa: 0, lead: 0, recon: 0 };
const COUNT_WORDS: [FleetKind, string][] = [["vlat", "VLAT"], ["lat", "LAT"], ["seat", "SEAT"], ["scooper", "Scooper"], ["aa", "Air Attack"], ["lead", "Lead/ASM"], ["recon", "Recon"]];

export function countTypes(ships: TacShip[]): Record<FleetKind, number> {
  const n = { ...EMPTY_COUNTS };
  for (const s of ships) n[s.fleet]++;
  return n;
}

/** VLAT, LAT, scooper, air attack, lead/ASM — zeros included. */
export function typeCountText(ships: TacShip[]): string {
  const n = countTypes(ships);
  return COUNT_WORDS.map(([k, w]) => `${n[k]} ${w}`).join(" · ");
}

/** Only the kinds present, for the page. */
export function presentCountText(ships: TacShip[]): string {
  const n = countTypes(ships);
  return COUNT_WORDS.filter(([k]) => n[k]).map(([k, w]) => `${n[k]} ${w}`).join(" · ") || "No aircraft";
}

export function buildTacReport(scope: string, bases: TacBaseRow[], ships: TacShip[]): TacBuilt {
  const national = scope === NATIONAL || !isGacc(scope);
  const scopeCode = national ? NATIONAL : scope;
  const inBases = national ? bases : bases.filter((b) => b.gacc === scopeCode);
  const baseByCode = new Map(inBases.map((b) => [b.code, b]));
  const quiet = ships.filter((s) => s.quiet && (national || !s.area || s.area === scopeCode));
  const inShips = ships.filter((s) => !s.quiet && (national || (!s.outside && s.area === scopeCode)));

  const at = new Map<string, TacShip[]>();
  const off: TacShip[] = [];
  for (const s of inShips) {
    if (s.atBase && baseByCode.has(s.atBase)) {
      const list = at.get(s.atBase) ?? [];
      list.push(s);
      at.set(s.atBase, list);
    } else {
      off.push(s);
    }
  }
  for (const list of at.values()) list.sort(shipSort);
  off.sort(shipSort);

  const grouped = new Map<string, TacBaseRow[]>();
  for (const b of inBases) {
    const list = grouped.get(b.gacc) ?? [];
    list.push(b);
    grouped.set(b.gacc, list);
  }
  const groups: TacGroup[] = [...grouped.entries()]
    .map(([gacc, rows]) => {
      const loose = off.filter((s) => !s.outside && s.area === gacc);
      const all = [...rows]
        .map((base) => ({ base, ships: at.get(base.code) ?? [] }))
        .sort((a, b) => b.ships.length - a.ships.length || a.base.name.localeCompare(b.base.name));
      const onBase = all.reduce((n, row) => n + row.ships.length, 0);
      const seats = all.filter((row) => row.base.seatOnly);
      return { gacc, name: gaccName(gacc), aircraft: onBase + loose.length, bases: all.filter((row) => !row.base.seatOnly), seats, seatsOpen: seats.some((row) => row.ships.length > 0), loose };
    })
    .sort((a, b) => b.aircraft - a.aircraft || a.name.localeCompare(b.name));
  const unassigned = off.filter((s) => !s.outside && (!s.area || !grouped.has(s.area)));
  const outside = off.filter((s) => s.outside);

  return {
    scope: scopeCode,
    scopeLabel: national ? "National" : `${gaccName(scopeCode)} (${scopeCode})`,
    openCount: inBases.filter((b) => b.status === "open").length,
    closedCount: inBases.filter((b) => b.status === "closed").length,
    unmarkedCount: inBases.filter((b) => b.status == null).length,
    notLoadedCount: inBases.filter((b) => b.status === "missing").length,
    daysOffCount: inShips.filter((s) => s.daysOff).length,
    onMapCount: inShips.filter((s) => s.onMap).length,
    contractCount: inShips.filter((s) => s.onContract).length,
    shipCount: inShips.length,
    liveCount: inShips.filter((s) => s.live).length,
    lastSeenCount: inShips.filter((s) => !s.live && s.seen).length,
    groups,
    offRamp: off,
    unassigned,
    quiet,
    outside,
  };
}

function statusWord(status: BaseStatus | null, statusText?: string | null): string {
  if (statusText) return statusText;
  if (status === "open") return "OPEN";
  if (status === "closed") return "CLOSED";
  if (status === "missing") return "DATES NOT LOADED";
  return "NO MAP";
}

function sheetLine(cells: string[]): string {
  return cells.join("\t");
}

export function formatTacReport(report: TacBuilt, generatedAt = new Date(), adsbAsOf: string | null = null): string {
  const lines = [
    `TANKER TV TACTICAL REPORT — ${report.scopeLabel.toUpperCase()}`,
    `Generated ${new Intl.DateTimeFormat("en-US", { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }).format(generatedAt)}`,
    adsbAsOf ? `Aircraft positions as of ${adsbAsOf}` : "Aircraft positions: no ADS-B snapshot yet",
    `Bases open ${report.openCount} · closed ${report.closedCount} · not loaded ${report.notLoadedCount} · no MAP ${report.unmarkedCount}`,
    `Aircraft in report ${report.shipCount} · days off ${report.daysOffCount} · ${report.onMapCount} on MAP · ${report.contractCount} state contract`,
    "",
  ];
  for (const g of report.groups) {
    lines.push(`${g.name} — ${g.aircraft} aircraft`);
    for (const row of [...g.bases, ...g.seats]) {
      if (row === g.seats[0]) lines.push(`SEAT bases (${g.seats.length})`);
      lines.push(sheetLine([row.base.name, row.base.code, row.base.map ?? "", statusWord(row.base.status, row.base.statusText), typeCountText(row.ships)]));
      for (const s of row.ships) {
        const cells = ["", s.id, s.duty];
        if (s.seen) cells.push("last seen " + s.seen);
        if (s.seen && s.landingNotSeen) cells.push("landing not seen");
        lines.push(sheetLine(cells));
      }
    }
    if (g.loose.length) {
      lines.push("Not at a base");
      for (const s of g.loose) {
        lines.push(sheetLine(["", s.id, s.seen || s.worded ? s.where : s.near ?? ""]));
      }
    }
    lines.push("");
  }
  if (report.outside.length) {
    lines.push(`Outside our regions — ${report.outside.length} aircraft`);
    for (const s of report.outside) lines.push(sheetLine(["", s.id, s.where]));
    lines.push("");
  }
  if (report.unassigned.length) {
    lines.push("Not in a region");
    for (const s of report.unassigned) lines.push(sheetLine(["", s.id, s.seen ? s.where : s.near ?? "", s.duty]));
    lines.push("");
  }
  if (report.quiet.length) {
    lines.push(`Not seen in 30 days or never recorded (${report.quiet.length})`);
    for (const s of report.quiet) lines.push(sheetLine(["", s.id, s.where]));
    lines.push("");
  }
  lines.push("");
  lines.push(
    "Situational awareness only. Base open/closed is the MAP on the base. Aircraft duty is that ship's MAP. Not an IROC order.",
  );
  return lines.join("\n");
}

/** Every roster base belongs to a known geographic area. */
export function unknownGaccs(bases: Pick<Base, "c" | "g">[]): string[] {
  return bases.filter((b) => !isGacc(b.g)).map((b) => `${b.c}:${b.g}`);
}

export type TacPlace = Pick<TacShip, "where" | "atBase" | "area" | "near" | "quiet" | "seen" | "landingNotSeen" | "outside" | "worded">;

/** Where a ship that is not live goes in the Tac Report. */
export function tacLastSeenPlace(row: LastSeenRow, atBase: Pick<Base, "c" | "n" | "g"> | null, nearestBase: Pick<Base, "c" | "g"> | null): TacPlace {
  const seen = rowStamp(row);
  if (!seen) return { where: "Never recorded", atBase: null, area: null, near: null, quiet: true, seen: null };
  const label = lastSeenLabel(row, atBase?.n);
  if (row.status === "not seen in 30 days") {
    return { where: "Not seen in 30 days · " + label, atBase: null, area: null, near: row.code, quiet: true, seen };
  }
  if (atBase) {
    return { where: baseCardSeen(row), atBase: atBase.c, area: atBase.g, near: atBase.c, quiet: false, seen, landingNotSeen: row.place === "likely landed" };
  }
  const area = row.region !== undefined ? row.region : nearestBase?.g ?? null;
  return { where: label, atBase: null, area, near: row.code, quiet: false, seen, outside: !area };
}

/** One ship line on the Tac Report page. */
export function tacShipHTML(s: TacShip, loose: boolean, extraHTML = ""): string {
  const shown = s.label || s.id;
  const id = `<span class="mono tacid">${esc(shown)}</span>`;
  if (loose && s.outside) return `<li><button type="button" class="mono tacid tacfind" data-tacfind="${esc(s.id)}" title="Show on the map">${esc(shown)}</button><span class="tacwhere">${esc(s.where)}</span>${extraHTML}</li>`;
  if (loose && (s.seen || s.worded)) return `<li>${id}<span class="tacwhere">${esc(s.where)}</span>${extraHTML}</li>`;
  const dutyCls = s.daysOff ? "off" : s.duty === "Off MAP" ? "shut" : s.onContract ? "contract" : "";
  const extra = loose ? `<span class="mono">${s.near ? esc(s.near) : "—"}</span>` : `<span class="${dutyCls}">${esc(s.duty)}</span>`;
  const seen = s.seen ? `<span class="muted tacseen">last seen ${esc(s.seen)}${s.landingNotSeen ? " · landing not seen" : ""}</span>` : "";
  return `<li>${id}${extra}${seen}${extraHTML}</li>`;
}
