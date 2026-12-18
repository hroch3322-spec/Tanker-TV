/** Typical high-speed cruise TAS in knots, by silhouette. Not a contract speed. */
const CRUISE_TAS: Record<string, number> = {
  C550: 370,
  BE20: 289,
  B350: 312,
  BE9L: 247,
  AC90: 280,
  OV10: 240,
  PC12: 285,
};

/** Published cruise for this shape, or null when none is on file. */
export function cruiseTas(key: string | null | undefined): number | null {
  if (!key) return null;
  const n = CRUISE_TAS[key];
  return n != null ? n : null;
}
