import type { Base } from "../types";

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

export type BaseStatus = "open" | "closed";
export type TacKind = "base" | "air" | "fire" | "gndoff" | "nosig";

export type TacShip = {
  id: string;
  reg: string;
  type: string;
  daysOff: boolean;
  where: string;
  atBase: string | null;
  area: string | null;
  kind: TacKind;
};

export type TacBaseRow = {
  code: string;
  name: string;
  gacc: string;
  status: BaseStatus | null;
};

export type TacGroup = {
  gacc: string;
  name: string;
  bases: { base: TacBaseRow; ships: TacShip[] }[];
};

export type TacBuilt = {
  scope: string;
  scopeLabel: string;
  openCount: number;
  closedCount: number;
  unmarkedCount: number;
  daysOffCount: number;
  shipCount: number;
  groups: TacGroup[];
  offRamp: TacShip[];
};

const KIND_RANK: Record<TacKind, number> = { fire: 0, air: 1, gndoff: 2, base: 3, nosig: 4 };

function shipSort(a: TacShip, b: TacShip): number {
  if (a.daysOff !== b.daysOff) return a.daysOff ? 1 : -1;
  const k = KIND_RANK[a.kind] - KIND_RANK[b.kind];
  if (k) return k;
  return a.id.localeCompare(b.id, undefined, { numeric: true });
}

function statusRank(s: BaseStatus | null): number {
  if (s === "open") return 0;
  if (s === "closed") return 1;
  return 2;
}

export function buildTacReport(scope: string, bases: TacBaseRow[], ships: TacShip[]): TacBuilt {
  const national = scope === NATIONAL || !isGacc(scope);
  const scopeCode = national ? NATIONAL : scope;
  const inBases = national ? bases : bases.filter((b) => b.gacc === scopeCode);
  const baseByCode = new Map(inBases.map((b) => [b.code, b]));
  const inShips = ships.filter((s) => national || s.area === scopeCode);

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

  const order = new Map(GACCS.map((g, i) => [g.code, i]));
  const grouped = new Map<string, TacBaseRow[]>();
  for (const b of inBases) {
    const list = grouped.get(b.gacc) ?? [];
    list.push(b);
    grouped.set(b.gacc, list);
  }
  const groups: TacGroup[] = [...grouped.entries()]
    .sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99))
    .map(([gacc, rows]) => ({
      gacc,
      name: gaccName(gacc),
      bases: [...rows]
        .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name))
        .map((base) => ({ base, ships: at.get(base.code) ?? [] })),
    }));

  return {
    scope: scopeCode,
    scopeLabel: national ? "National" : `${gaccName(scopeCode)} (${scopeCode})`,
    openCount: inBases.filter((b) => b.status === "open").length,
    closedCount: inBases.filter((b) => b.status === "closed").length,
    unmarkedCount: inBases.filter((b) => b.status == null).length,
    daysOffCount: inShips.filter((s) => s.daysOff).length,
    shipCount: inShips.length,
    groups,
    offRamp: off,
  };
}

function dutyWord(daysOff: boolean): string {
  return daysOff ? "DAYS OFF" : "ON DUTY";
}

function statusWord(status: BaseStatus | null): string {
  if (status === "open") return "OPEN";
  if (status === "closed") return "CLOSED";
  return "NOT MARKED";
}

export function formatTacReport(report: TacBuilt, generatedAt = new Date(), adsbAsOf: string | null = null): string {
  const lines = [
    `ATV TACTICAL REPORT — ${report.scopeLabel.toUpperCase()}`,
    `Generated ${generatedAt.toLocaleString("en-US")}`,
    adsbAsOf ? `Aircraft positions as of ${adsbAsOf}` : "Aircraft positions: no ADS-B snapshot yet",
    `Bases open ${report.openCount} · closed ${report.closedCount} · not marked ${report.unmarkedCount}`,
    `Aircraft in report ${report.shipCount} · days off ${report.daysOffCount}`,
    "",
  ];
  for (const g of report.groups) {
    if (report.scope === NATIONAL) lines.push(`${g.name.toUpperCase()} (${g.gacc})`);
    for (const row of g.bases) {
      lines.push(`${statusWord(row.base.status).padEnd(10, " ")} ${row.base.code.padEnd(4, " ")} ${row.base.name}`);
      if (!row.ships.length) lines.push("             (no aircraft on ramp)");
      for (const s of row.ships) {
        lines.push(
          `             ${s.id.padEnd(6, " ")} ${s.reg.padEnd(8, " ")} ${dutyWord(s.daysOff).padEnd(8, " ")} ${s.type} · ${s.where}`,
        );
      }
    }
    lines.push("");
  }
  lines.push("NOT ON A RAMP");
  if (!report.offRamp.length) lines.push("  (none)");
  for (const s of report.offRamp) {
    lines.push(`  ${s.id.padEnd(6, " ")} ${s.reg.padEnd(8, " ")} ${dutyWord(s.daysOff).padEnd(8, " ")} ${s.type} · ${s.where}`);
  }
  lines.push("");
  lines.push(
    "Situational awareness only. Open/closed and days off are crew marks on this device, not an IROC order. Confirm with the base and dispatch.",
  );
  return lines.join("\n");
}

/** Every roster base belongs to a known geographic area. */
export function unknownGaccs(bases: Pick<Base, "c" | "g">[]): string[] {
  return bases.filter((b) => !isGacc(b.g)).map((b) => `${b.c}:${b.g}`);
}
