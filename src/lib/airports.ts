import airportsJson from "../data/airports.json";
import { nearest } from "./geo";

export type Airport = { c: string; la: number; lo: number };

export const AIRPORTS = airportsJson as Airport[];

/** FAA identifier of the airport the aircraft is sitting on, when one is within `limitNm`. */
export function airportAt(lat: number, lon: number, limitNm: number, airports: Airport[] = AIRPORTS): string | null {
  const hit = nearest(lat, lon, airports, (a) => a.la, (a) => a.lo);
  if (!hit || hit.d > limitNm) return null;
  return hit.item.c;
}
