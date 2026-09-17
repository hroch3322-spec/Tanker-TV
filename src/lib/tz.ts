/** IANA timezone for each ATBD base. Used so pumpkin / ETE clocks follow the fire, not the phone. */
export const BASE_TZ: Record<string, string> = {
  ABI: "America/Chicago",
  ALM: "America/Denver",
  ABQ: "America/Denver",
  AMA: "America/Chicago",
  AUS: "America/Chicago",
  BAM: "America/Los_Angeles",
  BJI: "America/Chicago",
  BIL: "America/Denver",
  BIH: "America/Los_Angeles",
  BOI: "America/Boise",
  BRD: "America/Chicago",
  CPR: "America/Denver",
  CDC: "America/Denver",
  NTD: "America/Los_Angeles",
  CHA: "America/New_York",
  O05: "America/Los_Angeles",
  CIC: "America/Los_Angeles",
  COE: "America/Los_Angeles",
  COS: "America/Denver",
  BIG: "America/Anchorage",
  DRO: "America/Denver",
  ELO: "America/Chicago",
  FAI: "America/Anchorage",
  FHU: "America/Phoenix",
  WJF: "America/Los_Angeles",
  FAT: "America/Los_Angeles",
  IWA: "America/Phoenix",
  GJT: "America/Denver",
  HLN: "America/Denver",
  HIB: "America/Chicago",
  HIF: "America/Denver",
  ENA: "America/Anchorage",
  ISO: "America/New_York",
  LMT: "America/Los_Angeles",
  LGD: "America/Los_Angeles",
  FBK: "America/Anchorage",
  LCQ: "America/New_York",
  MYL: "America/Boise",
  MCC: "America/Los_Angeles",
  MCG: "America/Anchorage",
  MFR: "America/Los_Angeles",
  MSO: "America/Denver",
  MHV: "America/Los_Angeles",
  MWH: "America/Los_Angeles",
  OCF: "America/New_York",
  PAQ: "America/Anchorage",
  PRB: "America/Los_Angeles",
  PIH: "America/Boise",
  PTV: "America/Los_Angeles",
  PRC: "America/Phoenix",
  PGD: "America/New_York",
  RNM: "America/Los_Angeles",
  RAP: "America/Denver",
  RDD: "America/Los_Angeles",
  RDM: "America/Los_Angeles",
  FOT: "America/Los_Angeles",
  ROW: "America/Denver",
  SBD: "America/Los_Angeles",
  SMX: "America/Los_Angeles",
  SVC: "America/Denver",
  SIY: "America/Los_Angeles",
  STS: "America/Los_Angeles",
  RTS: "America/Los_Angeles",
  TSG: "America/Anchorage",
  TWF: "America/Boise",
  UKI: "America/Los_Angeles",
  INW: "America/Phoenix",
};

export function tzFallback(lat: number, lon: number): string {
  if (lat >= 51 && lon <= -130) {
    if (lon < -169.5) return "America/Adak";
    return lon <= -141 ? "America/Anchorage" : "America/Juneau";
  }
  if (lat >= 31.33 && lat <= 37 && lon <= -109.05 && lon >= -114.82) {
    const navajo = lat >= 35.5 && lon >= -111.35;
    if (!navajo) return "America/Phoenix";
  }
  if (lon <= -114) return "America/Los_Angeles";
  if (lon <= -102) return "America/Denver";
  if (lon <= -87) return "America/Chicago";
  return "America/New_York";
}

export function tzFor(
  lat: number,
  lon: number,
  nearestCode: string | null | undefined,
): string {
  if (nearestCode && BASE_TZ[nearestCode]) return BASE_TZ[nearestCode];
  return tzFallback(lat, lon);
}

export function civilDate(when: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(when);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: g("year"), month: g("month"), day: g("day") };
}
