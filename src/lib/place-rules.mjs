/** Rules shared by the page and the server: far places and which bases take which aircraft. */

export const NEAR_NM = 100;
export const REGION_NM = 500;

export function inAustralia(lat, lon) {
  return lat <= -11 && lat >= -44 && lon >= 113 && lon <= 154;
}

/** "33.60 S, 150.78 E, Australia" */
export function farPlace(lat, lon) {
  const text = `${Math.abs(lat).toFixed(2)} ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(2)} ${lon < 0 ? "W" : "E"}`;
  return inAustralia(lat, lon) ? text + ", Australia" : text;
}

export function isFarPlace(text) {
  return /\d\.\d\d [NS], \d{1,3}\.\d\d [EW]/.test(String(text || ""));
}

/** True when no U.S. airport or base is within 100 NM. */
export function isFar(baseNm, airportNm) {
  return !(baseNm != null && baseNm <= NEAR_NM) && !(airportNm != null && airportNm <= NEAR_NM);
}

export function inRegion(baseNm) {
  return baseNm != null && baseNm <= REGION_NM;
}

export function inHawaii(lat, lon) {
  return lat >= 17 && lat <= 30 && lon >= -179 && lon <= -152;
}

const S2T = /S-?2(?:[A-Z0-9]+)?|TRACKER/i;
const SEAT = /AT-?[4-8]0\d|AIR\s*TRACTOR|THRUSH|DROMADER|M-?18|\bSEAT\b/i;

export function hasBaseType(b) {
  return !!(b && (b.v || b.l || b.m || b.s2 || b.s));
}

export function seatOnly(b) {
  return !!(b && b.s && !b.v && !b.l && !b.m && !b.s2);
}

export function baseTypes(b) {
  if (!hasBaseType(b)) return ["Type not set"];
  if (seatOnly(b)) return ["SEAT only"];
  const out = [];
  if (b.v) out.push("VLAT");
  if (b.l) out.push("LAT");
  if (b.m) out.push("MAFFS");
  if (b.s2) out.push("S-2T");
  if (b.s) out.push("SEAT");
  return out;
}

/** Which kind of base this aircraft needs. Null for aircraft that are not tankers. */
export function tankerClass(fl) {
  if (!fl) return null;
  const kind = fl.k || (fl.v ? "vlat" : "lat");
  if (kind !== "lat" && kind !== "vlat") return null;
  const type = String(fl.t || "");
  if (fl.mf || /MAFFS/i.test(type)) return "maffs";
  if (fl.v || kind === "vlat") return "vlat";
  if (fl.sil === "S2T" || S2T.test(type)) return "s2t";
  if (SEAT.test(type)) return "seat";
  return "lat";
}

/** Whether a base can be offered to this aircraft. */
export function baseTakes(b, fl) {
  if (!hasBaseType(b)) return false;
  switch (tankerClass(fl)) {
    case "maffs":
      return !!b.m;
    case "vlat":
      return !!b.v;
    case "s2t":
      return !!(b.s2 || b.l);
    case "seat":
      return !!b.s;
    case "lat":
      return !!b.l;
    default:
      return true;
  }
}
