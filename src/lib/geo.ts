const R = 3440.065;

export function rad(d: number): number {
  return (d * Math.PI) / 180;
}

/** Great-circle distance in nautical miles. */
export function distNM(a1: number, o1: number, a2: number, o2: number): number {
  const p1 = rad(a1);
  const p2 = rad(a2);
  const dp = rad(a2 - a1);
  const dl = rad(o2 - o1);
  const h =
    Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Initial true bearing from point 1 to point 2, 0–360. */
export function brg(a1: number, o1: number, a2: number, o2: number): number {
  const p1 = rad(a1);
  const p2 = rad(a2);
  const dl = rad(o2 - o1);
  const y = Math.sin(dl) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function angDiff(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

export function nearest<T>(
  la: number,
  lo: number,
  arr: T[],
  getLa: (a: T) => number,
  getLo: (a: T) => number,
): { item: T; d: number } | null {
  let best: T | null = null;
  let bd = 1e9;
  for (const a of arr) {
    const d = distNM(la, lo, getLa(a), getLo(a));
    if (d < bd) {
      bd = d;
      best = a;
    }
  }
  return best ? { item: best, d: bd } : null;
}

/**
 * Alaska check for the civil-twilight drop rule.
 * Clear cases by coordinates; panhandle/NW-BC is ambiguous so callers
 * should fall back to the nearest base GACC there.
 */
export function inAlaskaCoords(la: number, lo: number): "yes" | "no" | "maybe" {
  if (la < 51) return "no";
  if (lo <= -141) return "yes";
  if (la >= 60 || lo > -130) return "no";
  if (la < 54.6) return "no";
  return "maybe";
}
