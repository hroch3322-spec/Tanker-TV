/**
 * Paste decimal degrees (lat, lon). West longitude works without the minus sign.
 * Accepts N/S E/W suffixes, commas, slashes, or whitespace.
 */
export function parsePos(t: string): [number, number] | null {
  const m = t.match(
    /(-?\d{1,2}(?:\.\d+)?)\s*[NnSs]?\s*[,\/\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*[WwEe]?/,
  );
  if (!m) return null;
  let la = parseFloat(m[1]);
  let lo = parseFloat(m[2]);
  if (/[Ss]/.test(t)) la = -Math.abs(la);
  if (lo > 0 && !/[Ee]/.test(t)) lo = -lo;
  if (la < 15 || la > 75 || lo < -180 || lo > -60) return null;
  return [la, lo];
}

export function fmtAge(s: number): string {
  if (s < 90) return Math.round(s) + " s";
  if (s < 5400) return Math.round(s / 60) + " min";
  return (s / 3600).toFixed(1) + " h";
}

/** Seconds since the position, from age-at-receipt plus time since that sample. */
export function positionAgeSec(sample: { age: number; ts: number }, now = Date.now()): number {
  return sample.age + (now - sample.ts) / 1000;
}

export function fmtFireDate(v: number | string | null | undefined): string {
  const t = typeof v === "number" ? v : Date.parse(String(v));
  if (!t || isNaN(t)) return "";
  return new Date(t).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function shortIrwin(id: unknown): string {
  const s = String(id).replace(/[{}]/g, "");
  return s.length > 13 ? s.slice(0, 8) + "…" + s.slice(-4) : s;
}

export function fmtETE(min: number): string {
  const m = Math.max(1, Math.round(min));
  return m < 60
    ? `${m} min`
    : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} m`;
}
