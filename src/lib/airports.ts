import airportsJson from "../data/airports.json";
import { distNM } from "./geo";

export type Airport = { c: string; la: number; lo: number };

export const AIRPORTS = airportsJson as Airport[];

/** Nearest airport, skipping rows whose latitude alone puts them too far. */
export function nearestAirport(lat: number, lon: number, airports: Airport[] = AIRPORTS, limitNm = Infinity): { item: Airport; d: number } | null {
  let item: Airport | null = null;
  let best = limitNm;
  for (const a of airports) {
    if (Math.abs(a.la - lat) * 59 > best) continue;
    const d = distNM(lat, lon, a.la, a.lo);
    if (d < best || (d === best && !item)) {
      best = d;
      item = a;
    }
  }
  return item ? { item, d: best } : null;
}

/** FAA identifier of the airport the aircraft is sitting on, when one is within `limitNm`. */
export function airportAt(lat: number, lon: number, limitNm: number, airports: Airport[] = AIRPORTS): string | null {
  return nearestAirport(lat, lon, airports, limitNm)?.item.c ?? null;
}
