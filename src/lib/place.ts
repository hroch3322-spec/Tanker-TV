import { nearestAirport } from "./airports";
import { nearest } from "./geo";
import { farPlace, inHawaii, inRegion, isFar, NEAR_NM } from "./place-rules.mjs";
import { tzFor } from "./tz";

type Spot = { c: string; la: number; lo: number; g?: string };

export type AircraftPlace<T extends Spot> = {
  /** Nearest base, only when within 100 NM. */
  near: { item: T; d: number } | null;
  /** Nearest U.S. airport within 100 NM. */
  airport: string | null;
  /** Code to say "near", or null when far. */
  code: string | null;
  far: boolean;
  region: string | null;
  zone: string;
  coords: string;
};

export function aircraftPlace<T extends Spot>(lat: number, lon: number, bases: T[]): AircraftPlace<T> {
  const base = nearest(lat, lon, bases, (b) => b.la, (b) => b.lo);
  const airport = nearestAirport(lat, lon, undefined, NEAR_NM);
  const near = base && base.d <= NEAR_NM ? base : null;
  const far = isFar(base?.d, airport?.d);
  const zone = far ? "UTC" : inHawaii(lat, lon) && !near ? "Pacific/Honolulu" : tzFor(lat, lon, base?.item.c);
  return {
    near,
    airport: airport?.item.c ?? null,
    code: near?.item.c ?? airport?.item.c ?? null,
    far,
    region: base && inRegion(base.d) ? base.item.g ?? null : null,
    zone,
    coords: farPlace(lat, lon),
  };
}

/** Words for a live aircraft that is not at a base. */
export function liveWords(code: string, label: string, stale: boolean, place: AircraftPlace<Spot>): string {
  const where = place.code ? `near ${place.code}` : `at ${place.coords}`;
  if (code === "gndoff") return `On the ground ${where}`;
  if (code === "air") return `Airborne ${where}`;
  if (stale) return `${label} ${where}`;
  return label;
}
