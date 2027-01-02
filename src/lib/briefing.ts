import { finderClassLabel, parseFinderClass, type FinderClass } from "./baseTypes";
import { baseTypes } from "./place-rules.mjs";
import type { FleetFilter, RankedBase } from "../types";
import { parseFilter, parseIds } from "./fleetFilter";
import { mapClosedNote, mapDatesLabel, mapStatus } from "./mapdates";
import { tzFor } from "./tz";
import { isGacc } from "./tac";

export type ShareMode = "finder" | "fleet" | "tac" | "editor";

export function rankingBriefing(opts: {
  fire: [number, number];
  fireName: string | null;
  cls: FinderClass;
  reqHL: boolean;
  reqFL: boolean;
  reqM: boolean;
  results: RankedBase[];
  generatedAt?: Date;
  lowLight?: string[];
}): string {
  const filters = [
    finderClassLabel(opts.cls),
    opts.reqHL ? "hot loading req’d" : "",
    opts.reqFL ? "fuel & load req’d" : "",
    opts.reqM ? "MAFFS req’d" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const lines = [
    "TANKER TV BASE RANKING — DTF from fire",
    opts.fireName ? `${opts.fireName} fire` : "Selected point",
    `${opts.fire[0].toFixed(4)}, ${opts.fire[1].toFixed(4)}`,
    filters,
    `Generated ${new Intl.DateTimeFormat("en-US", { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }).format(opts.generatedAt || new Date())}`,
    "",
  ];

  const n = Math.min(10, opts.results.length);
  for (let i = 0; i < n; i++) {
    const r = opts.results[i];
    const when = opts.generatedAt || new Date();
    const tz = tzFor(r.b.la, r.b.lo, r.b.c);
    const status = mapStatus(r.b, when, tz);
    const tags = [
      r.b.v ? "VLAT" : r.b.l ? "LAT" : baseTypes(r.b).filter((t) => t !== "MAFFS").join(" "),
      r.b.hl ? "hot-load" : "",
      r.b.fl ? "fuel+load" : "",
      r.b.m ? "MAFFS" : "",
      status === "missing" ? mapClosedNote(r.b, when, tz) || "" : mapClosedNote(r.b, when, tz) ? "CLOSED" : "",
      r.b.g,
    ]
      .filter(Boolean)
      .join(" ");
    const map = mapDatesLabel(r.b, when, tz);
    lines.push(
      `${String(i + 1).padStart(2, " ")}. ${r.b.c.padEnd(4, " ")} ${r.b.n}  ${String(Math.round(r.d)).padStart(4, " ")} NM  ${String(Math.round(r.br)).padStart(3, "0")}°T  ${tags}${map ? `  MAP ${map}` : ""}`,
    );
  }

  if (opts.results.length > n) {
    lines.push(`… ${opts.results.length - n} more bases match filters`);
  }

  if (opts.lowLight?.length) lines.push("", "LOW LIGHT", ...opts.lowLight);
  lines.push("");
  lines.push(
    "Situational awareness only. Not for navigation or operational dispatch. Confirm with IROC / ATBD / the base.",
  );
  return lines.join("\n");
}

export function shareQuery(opts: {
  mode: ShareMode;
  fire: [number, number] | null;
  fireName: string | null;
  cls: FinderClass;
  reqHL: boolean;
  reqFL: boolean;
  reqM: boolean;
  fleetFilter?: FleetFilter;
  customIds?: Iterable<string>;
  gacc?: string | null;
}): string {
  const q = new URLSearchParams();
  q.set("mode", opts.mode);
  if (opts.mode === "tac" && opts.gacc && opts.gacc !== "national") q.set("gacc", opts.gacc);
  if (opts.fire) {
    q.set("lat", opts.fire[0].toFixed(4));
    q.set("lon", opts.fire[1].toFixed(4));
    if (opts.fireName) q.set("fire", opts.fireName);
  }
  if (opts.cls !== "L") q.set("cls", opts.cls);
  if (opts.reqHL) q.set("hl", "1");
  if (opts.reqFL) q.set("fl", "1");
  if (opts.reqM) q.set("maffs", "1");
  if (opts.fleetFilter && opts.fleetFilter !== "all") q.set("ff", opts.fleetFilter);
  if (opts.fleetFilter === "custom" && opts.customIds) {
    const ids = [...opts.customIds];
    if (ids.length) q.set("ids", ids.join(","));
  }
  return q.toString();
}

export function parseShareQuery(search: string): {
  mode: ShareMode;
  fire: [number, number] | null;
  fireName: string | null;
  cls: FinderClass;
  reqHL: boolean;
  reqFL: boolean;
  reqM: boolean;
  fleetFilter: FleetFilter;
  customIds: string[] | null;
  hasFleetFilter: boolean;
  gacc: string | null;
} {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const lat = parseFloat(q.get("lat") || "");
  const lon = parseFloat(q.get("lon") || "");
  const fire =
    isFinite(lat) && isFinite(lon) && lat >= 15 && lat <= 75 && lon <= -60 && lon >= -180
      ? ([lat, lon] as [number, number])
      : null;
  const hasFleetFilter = q.has("ff") || q.has("ids");
  const ids = parseIds(q.get("ids"));
  const rawMode = q.get("mode");
  const mode: ShareMode = rawMode === "fleet" || rawMode === "tac" || rawMode === "editor" ? rawMode : "finder";
  const rawGacc = (q.get("gacc") || "").toUpperCase();
  return {
    mode,
    fire,
    fireName: q.get("fire"),
    cls: parseFinderClass(q.get("cls")),
    reqHL: q.get("hl") === "1",
    reqFL: q.get("fl") === "1",
    reqM: q.get("maffs") === "1",
    fleetFilter: q.has("ids") && !q.get("ff") ? "custom" : parseFilter(q.get("ff")),
    customIds: q.has("ids") ? ids : null,
    hasFleetFilter,
    gacc: mode === "tac" && isGacc(rawGacc) ? rawGacc : null,
  };
}
