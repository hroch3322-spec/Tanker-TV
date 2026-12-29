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
 * Official solar times for a given lat/lon and date, via the NOAA solar algorithm.
 * CLOCK/OFFICIAL times only — they do not account for terrain shadowing.
 * `tz` is the IANA zone at the fire/base; civil date and formatted clocks use it,
 * not the browser timezone, so a shared tab in UTC still shows pumpkin at the fire.
 */
export function solarTimes(lat: number, lon: number, when?: Date, tz = "UTC"): SolarTimes {
  const date = when || new Date();
  const civil = civilDate(date, tz);
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;
  const start = Date.UTC(civil.year, 0, 0);
  const thisDay = Date.UTC(civil.year, civil.month - 1, civil.day);
  const doy = Math.round((thisDay - start) / 86400000);
  const y = ((2 * Math.PI) / 365) * (doy - 1 + 0.5);
  const eqt =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(y) -
      0.032077 * Math.sin(y) -
      0.014615 * Math.cos(2 * y) -
      0.040849 * Math.sin(2 * y));
  const decl =
    0.006918 -
    0.399912 * Math.cos(y) +
    0.070257 * Math.sin(y) -
    0.006758 * Math.cos(2 * y) +
    0.000907 * Math.sin(2 * y) -
    0.002697 * Math.cos(3 * y) +
    0.00148 * Math.sin(3 * y);
  const latR = lat * rad;

  function ha(zenithDeg: number): number | null {
    const z = zenithDeg * rad;
    const cosH =
      (Math.cos(z) - Math.sin(latR) * Math.sin(decl)) /
      (Math.cos(latR) * Math.cos(decl));
    if (cosH > 1 || cosH < -1) return null;
    return Math.acos(cosH) * deg;
  }

  function mk(haDeg: number | null, rising: boolean): Date | null {
    if (haDeg == null) return null;
    const minutesUTC = 720 - 4 * (lon + (rising ? haDeg : -haDeg)) - eqt;
    const d = new Date(Date.UTC(civil.year, civil.month - 1, civil.day, 0, 0, 0));
    d.setUTCMinutes(d.getUTCMinutes() + minutesUTC);
    return d;
  }

  const SUNSET_ZEN = 90.833;
  const CIVIL_ZEN = 96;
  const sr = mk(ha(SUNSET_ZEN), true);
  const ss = mk(ha(SUNSET_ZEN), false);
  const civEnd = mk(ha(CIVIL_ZEN), false);
  const off = (d: Date | null, m: number) =>
    d ? new Date(d.getTime() + m * 60000) : null;

  return {
    sunrise: sr,
    sunset: ss,
    dispatchOpen: off(sr, 30),
    arrivalCutoff: off(ss, -30),
    pumpkin: off(ss, 30),
    civilEnd: civEnd,
    civilStart: mk(ha(CIVIL_ZEN), true),
    tz,
  };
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
