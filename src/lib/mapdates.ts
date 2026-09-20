import type { Base } from "../types";

export type MapRange = [string, string];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ymdParts(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3] };
}

export function ymdInZone(when: Date, tz?: string): string {
  return when.toLocaleDateString("en-CA", tz ? { timeZone: tz } : undefined);
}

export function fmtMapDay(iso: string, withYear = false): string {
  const p = ymdParts(iso);
  if (!p) return iso;
  const s = `${MONTHS[p.m - 1]} ${p.d}`;
  return withYear ? `${s}, ${p.y}` : s;
}

export function mapWindow(b: Base): { open: string; close: string } | null {
  if (!b.mp || !b.mp.length) return null;
  return { open: b.mp[0][0], close: b.mp[b.mp.length - 1][1] };
}

export function onMap(b: Base, when: Date = new Date(), tz?: string): boolean | null {
  if (b.mp == null) return null;
  if (!b.mp.length) return false;
  const day = ymdInZone(when, tz);
  return b.mp.some(([a, c]) => day >= a && day <= c);
}

export function mapDatesLabel(b: Base): string | null {
  if (b.mp && !b.mp.length) return "no MAP days listed";
  const w = mapWindow(b);
  if (!w) return null;
  const sameYear = w.open.slice(0, 4) === w.close.slice(0, 4);
  const open = fmtMapDay(w.open, !sameYear);
  const close = fmtMapDay(w.close, true);
  if (w.open === w.close) return open;
  return `${open} – ${close}`;
}

export function mapClosedNote(b: Base, when: Date = new Date(), tz?: string): string | null {
  const open = onMap(b, when, tz);
  if (open !== false) return null;
  if (b.mp && !b.mp.length) return "Closed — no MAP days on the 2026 daily report.";
  const w = mapWindow(b);
  if (!w) return null;
  const day = ymdInZone(when, tz);
  if (day < w.open) return `Closed — MAP starts ${fmtMapDay(w.open, true)}.`;
  if (day > w.close) return `Closed — MAP ended ${fmtMapDay(w.close, true)}.`;
  return `Closed — off MAP today. 2026 MAP ${fmtMapDay(w.open)} – ${fmtMapDay(w.close, true)} (gaps in the daily report).`;
}
