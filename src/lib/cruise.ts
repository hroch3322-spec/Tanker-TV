/** Typical cruise TAS in knots, by model. Not a contract speed. */
const MODEL_KT: { re: RegExp; kt: number }[] = [
  { re: /cl-?415\s*eaf|cl-?415eaf|cl-?215[\s-]*eaf|cl-?215-6b11|cl-?215[\s-]*v\b/i, kt: 180 },
  { re: /cl-?415/i, kt: 180 },
  { re: /b200\s*gt|200\s*gt|b200gt/i, kt: 284 },
  { re: /king\s*air\s*b?200|\bb200\b|\bc-?12\b|\b200c\b/i, kt: 284 },
  { re: /690\s*b|\b690b\b/i, kt: 283 },
  { re: /690\s*a|\b690a\b|commander\s*690(?!\s*b)|\b690\b/i, kt: 279 },
  { re: /ov-?10\s*[ad]|ov-?10/i, kt: 224 },
  { re: /citation\s*encore|encore/i, kt: 372 },
  { re: /citation\s*(ii|2)\b|citation\s*550|cessna\s*550/i, kt: 370 },
  { re: /pc-?12/i, kt: 285 },
];

/** Silhouette fallback when the model string is not enough. */
const CRUISE_TAS: Record<string, number> = {
  C550: 370,
  BE20: 284,
  AC90: 279,
  OV10: 224,
  PC12: 285,
};

/** Typical cruise for this model name, or null when the model is not recognized. */
export function typicalCruiseKt(model: string | null | undefined): number | null {
  const text = String(model || "").trim();
  if (!text) return null;
  for (const row of MODEL_KT) {
    if (row.re.test(text)) return row.kt;
  }
  return null;
}

/** Published cruise for this shape, or null when none is on file. */
export function cruiseTas(key: string | null | undefined): number | null {
  if (!key) return null;
  const n = CRUISE_TAS[key];
  return n != null ? n : null;
}
