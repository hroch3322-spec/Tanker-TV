import { CIVIL_ALT, solarNoon, sunEvent, SUNSET_ALT } from "./sun";
import { civilDate } from "./tz";

export type SolarTimes = {
  sunrise: Date | null;
  sunset: Date | null;
  dispatchOpen: Date | null;
  arrivalCutoff: Date | null;
  pumpkin: Date | null;
  civilEnd: Date | null;
  civilStart: Date | null;
  tz: string;
};

/**
 * Official solar times for the civil day at `when`, rounded to the nearest minute.
 * Clock times only: terrain is not counted.
 */
export function solarTimes(lat: number, lon: number, when?: Date, tz = "UTC"): SolarTimes {
  const civil = civilDate(when || new Date(), tz);
  const noon = solarNoon(lon, Date.UTC(civil.year, civil.month - 1, civil.day, 12) - lon * 240000);
  const ev = (alt: number, rising: boolean) => {
    const t = sunEvent(lat, lon, noon, alt, rising);
    return t == null ? null : new Date(Math.round(t / 60000) * 60000);
  };
  const sr = ev(SUNSET_ALT, true), ss = ev(SUNSET_ALT, false);
  const off = (d: Date | null, m: number) => (d ? new Date(d.getTime() + m * 60000) : null);
  return { sunrise: sr, sunset: ss, dispatchOpen: off(sr, 30), arrivalCutoff: off(ss, -30), pumpkin: off(ss, 30), civilEnd: ev(CIVIL_ALT, false), civilStart: ev(CIVIL_ALT, true), tz };
}

/** When drops end: civil twilight in Alaska, sunset + 30 elsewhere. */
export function dropCutoff(sun: SolarTimes, alaska: boolean): Date | null {
  return alaska ? sun.civilEnd : sun.pumpkin;
}

export function fmtClock(d: Date | null | undefined, tz?: string, withZone = false): string {
  if (!d) return "—";
  const key = (tz || "") + (withZone ? "|z" : "");
  let fmt = clockFormats.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz, timeZoneName: withZone ? "short" : undefined });
    clockFormats.set(key, fmt);
  }
  return fmt.format(d);
}
const clockFormats = new Map<string, Intl.DateTimeFormat>();

export function untilStr(d: Date | null | undefined): string {
  if (!d) return "";
  const ms = d.getTime() - Date.now();
  if (ms < 0) return "passed";
  const m = Math.round(ms / 60000);
  if (m < 60) return "in " + m + " min";
  return "in " + Math.floor(m / 60) + "h " + (m % 60) + "m";
}
