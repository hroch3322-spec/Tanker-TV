import type { Base } from "../types";
import { brg, distNM } from "./geo";
import { esc } from "./html";

export type JettisonPoint = { la: number; lo: number; nm: number; bearing: number; leg: string; ddm: string; label: string };

function ddmPart(value: number, pos: string, neg: string, width: number): string {
  const tenths = Math.round(Math.abs(value) * 600);
  const deg = Math.floor(tenths / 600);
  const min = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
  return `${String(deg).padStart(width, "0")}°${min}' ${value < 0 ? neg : pos}`;
}

/** Degrees and decimal minutes. */
export function ddm(la: number, lo: number): string {
  return `${ddmPart(la, "N", "S", 2)} ${ddmPart(lo, "E", "W", 3)}`;
}

export function bearingText(deg: number): string {
  return String(Math.round(deg) % 360).padStart(3, "0") + "°T";
}

export function jettisonPoints(b: Base): JettisonPoint[] {
  return (b.ja || [])
    .filter((p) => p && Number.isFinite(p.la) && Number.isFinite(p.lo))
    .map((p) => {
      const nm = distNM(b.la, b.lo, p.la, p.lo);
      const bearing = brg(b.la, b.lo, p.la, p.lo);
      return { la: p.la, lo: p.lo, nm, bearing, leg: `${nm.toFixed(1)} NM · ${bearingText(bearing)}`, ddm: ddm(p.la, p.lo), label: `Jettison · ${b.c}` };
    });
}

export function jettisonNote(b: Base): string {
  const src = (b.src || "").trim().replace(/\.+$/, "");
  return `${src ? "From " + src : "Source not listed"}. A point only, with no boundary. Confirm with the base before use.`;
}

export function jettisonCopyText(b: Base, p: JettisonPoint): string {
  return `${p.label}: ${p.ddm} (${p.nm.toFixed(1)} NM, ${bearingText(p.bearing)} from ${b.c})`;
}

export function jettisonCardHTML(b: Base, on: boolean): string {
  const points = jettisonPoints(b);
  if (!points.length) return `<div class="jett"><span class="jettnone">No jettison area listed</span></div>`;
  const detail = on
    ? `${points.map((p) => `<div class="jettleg">${esc(p.ddm)} · ${esc(p.leg)} from ${esc(b.c)}</div>`).join("")}<div class="jettnote">${esc(jettisonNote(b))}</div>`
    : "";
  return `<div class="jett"><button type="button" class="etebtn" data-jett="${esc(b.c)}" aria-pressed="${on}">Retardant Jettison Area</button>${detail}</div>`;
}

export function jettisonPopupHTML(b: Base, p: JettisonPoint): string {
  return `<div class="jettpop"><b>${esc(p.label)}</b><div class="jettleg">${esc(p.ddm)}</div><div>${p.nm.toFixed(1)} NM from ${esc(b.c)} · bearing ${bearingText(p.bearing)}</div><button type="button" class="fpbtn" data-jettcopy="${esc(jettisonCopyText(b, p))}">Copy</button><div class="jettnote">${esc(jettisonNote(b))}</div></div>`;
}

type View = { draw: (b: Base, points: JettisonPoint[]) => void; clear: () => void; fit: (bounds: [number, number][]) => void };

/** Keeps one base's jettison points on the map. Redraws only when something changed. */
export function createJettisonView(view: View) {
  let shown: { code: string; sig: string } | null = null;
  const sigOf = (b: Base) => JSON.stringify([b.la, b.lo, b.ja, b.src]);

  function clear() {
    if (!shown) return;
    shown = null;
    view.clear();
  }
  function show(b: Base, fit: boolean) {
    const points = jettisonPoints(b);
    clear();
    if (!points.length) return;
    shown = { code: b.c, sig: sigOf(b) };
    view.draw(b, points);
    if (fit) view.fit([[b.la, b.lo], ...points.map((p): [number, number] => [p.la, p.lo])]);
  }
  return {
    isOn: (code: string | null) => !!shown && shown.code === code,
    toggle(b: Base) {
      if (shown?.code === b.c) clear();
      else show(b, true);
    },
    /** Called on every redraw with the base whose card is open. */
    sync(b: Base | null | undefined) {
      if (!shown) return;
      if (!b || b.c !== shown.code) clear();
      else if (sigOf(b) !== shown.sig) show(b, false);
    },
    clear,
  };
}
