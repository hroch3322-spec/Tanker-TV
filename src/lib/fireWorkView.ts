import { esc } from "./html";

type Geometry = { type: "MultiPolygon"; coordinates: number[][][][] };
export type FireAnswer = {
  kind: "drop" | "worked" | "unclear" | "unknown";
  text: string;
  names: string[];
  why?: string;
  low?: { lat: number; lon: number; t: number; label: string } | null;
  edges?: { name: string; at: number | null; geometry: Geometry }[];
  tfr?: { id: string; at: number | null; geometry: Geometry } | null;
};
export type LegFire = "checking" | { items: FireAnswer[] } | null | undefined;

const CHECKING = "Checking for fires...";

export function fireLineHTML(fire: LegFire): string {
  if (!fire) return "";
  if (fire === "checking") return `<span class="fireline checking">${CHECKING}</span>`;
  return fire.items.map((a) => `<span class="fireline ${esc(a.kind)}">${esc(a.text)}</span>`).join("");
}

/** Escaped fire names for a day heading. */
export function dayFires(items: { fire?: LegFire }[]): string {
  const names = new Set<string>();
  for (const item of items) if (item.fire && item.fire !== "checking") for (const a of item.fire.items) for (const n of a.names) names.add(n);
  return [...names].map(esc).join(", ");
}

export function shapeDate(at: number | null, zone: string): string {
  if (at == null) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric", year: "numeric" }).format(new Date(at));
}

export type FireShape = { kind: "edge" | "tfr"; label: string; geometry: Geometry };

export function fireShapes(fire: LegFire, zone: string): FireShape[] {
  if (!fire || fire === "checking") return [];
  const dated = (text: string, at: number | null) => (at == null ? text : `${text} · ${shapeDate(at, zone)}`);
  const out: FireShape[] = [];
  for (const a of fire.items) {
    if (a.tfr) out.push({ kind: "tfr", label: dated(`TFR ${a.tfr.id}`, a.tfr.at), geometry: a.tfr.geometry });
    for (const e of a.edges || []) out.push({ kind: "edge", label: dated(`${e.name} edge`, e.at), geometry: e.geometry });
  }
  return out;
}

export function fireBoxHTML(fire: LegFire, zone: string): string {
  if (!fire) return "";
  if (fire === "checking") return `<div class="firebox checking">${CHECKING}</div>`;
  const keys = fireShapes(fire, zone).map((s) => `<span class="firekey ${s.kind}">${esc(s.label)}</span>`).join("");
  return `<div class="firebox">${fire.items.map((a) => `<div class="fireans"><b>${esc(a.text)}</b>${a.kind === "unknown" ? "" : `<div class="fireguess">Best guess from ADS-B</div><div>${esc(a.why || "")}</div>`}</div>`).join("")}${keys ? `<div class="firekeys">${keys}</div>` : ""}</div>`;
}

export function fireLabelHTML(text: string, kind: string): string {
  return `<span class="firelab ${esc(kind)}">${esc(text)}</span>`;
}

/** Northernmost corner of a shape, where its label goes. */
export function shapeTop(g: Geometry): [number, number] | null {
  let best: number[] | null = null;
  for (const poly of g.coordinates) for (const c of poly[0] || []) if (!best || c[1] > best[1]) best = c;
  return best ? [best[1], best[0]] : null;
}
