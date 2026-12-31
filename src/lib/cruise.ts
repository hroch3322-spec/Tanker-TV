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
  { re: /king\s*air\s*c?90a|\bc90a\b/i, kt: 234 },
  { re: /king\s*air\s*b?300|\bb300\b|\b350\b/i, kt: 310 },
  { re: /commander\s*690c|\b690c\b/i, kt: 287 },
  { re: /commander\s*695b|\b695b\b/i, kt: 302 },
  { re: /kodiak\s*100|quest\s*kodiak\s*100/i, kt: 174 },
  { re: /208b\s*grand\s*caravan|grand\s*caravan/i, kt: 184 },
  { re: /cessna\s*172m|cessna\s*172p|\b172m\b|\b172p\b/i, kt: 120 },
  { re: /cessna\s*r172e|\br172e\b/i, kt: 125 },
  { re: /cessna\s*180a|\b180a\b/i, kt: 140 },
  { re: /cessna\s*182t|\b182t\b/i, kt: 145 },
  { re: /cessna\s*182s|\b182s\b/i, kt: 140 },
  { re: /cessna\s*182q|\b182q\b/i, kt: 144 },
  { re: /cessna\s*182n|cessna\s*182p|\b182n\b|\b182p\b/i, kt: 139 },
  { re: /american\s*champion\s*8gcbc|\b8gcbc\b/i, kt: 113 },
  { re: /cessna\s*185a|\b185a\b/i, kt: 140 },
  { re: /cessna\s*a185f|\ba185f\b/i, kt: 147 },
  { re: /cessna\s*t206h|\bt206h\b/i, kt: 150 },
  { re: /cessna\s*206h|\b206h\b/i, kt: 142 },
  { re: /cessna\s*u206g|\bu206g\b/i, kt: 145 },
  { re: /cessna\s*u206f|\bu206f\b/i, kt: 142 },
  { re: /cessna\s*(?:u)?206[bc]|\b206b\b|\b206c\b|\bu206b\b|\bu206c\b/i, kt: 142 },
  { re: /cessna\s*210c|\b210c\b/i, kt: 160 },
  { re: /piper\s*pa-?31-?310|pa-?31-?325|\bpa-31\b/i, kt: 180 },
  { re: /partenavia\s*p68|\bp68\b/i, kt: 165 },
  { re: /tecnam\s*p2006t|\bp2006t\b/i, kt: 139 },
  { re: /dhc-?2\s*beaver|\bbeaver\b/i, kt: 110 },
  { re: /dhc-?6-?300|twin\s*otter/i, kt: 182 },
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
const MODEL_KT_LONG = [...MODEL_KT].sort((a, b) => b.re.source.length - a.re.source.length);

export function typicalCruiseKt(model: string | null | undefined): number | null {
  const text = String(model || "").trim();
  if (!text) return null;
  if (/kodiak\s*200/i.test(text)) return null;
  for (const row of MODEL_KT_LONG) {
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
