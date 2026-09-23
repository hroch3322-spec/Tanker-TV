import type { RankedBase } from "../types";
import { isGacc } from "./tac";

export type ShareMode = "finder" | "fleet" | "tac";

export function rankingBriefing(opts: {
  fire: [number, number];
  fireName: string | null;
  cls: "L" | "V";
  reqHL: boolean;
  reqFL: boolean;
  reqM: boolean;
  results: RankedBase[];
  generatedAt?: Date;
}): string {
  const filters = [
    opts.cls === "V" ? "VLAT capable" : "LAT capable",
    opts.reqHL ? "hot loading req’d" : "",
    opts.reqFL ? "fuel & load req’d" : "",
    opts.reqM ? "MAFFS req’d" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const lines = [
    "ATV BASE RANKING — DTF from fire",
    opts.fireName ? `${opts.fireName} fire` : "Selected point",
    `${opts.fire[0].toFixed(4)}, ${opts.fire[1].toFixed(4)}`,
    filters,
    `Generated ${ (opts.generatedAt || new Date()).toLocaleString() }`,
    "",
  ];

  const n = Math.min(10, opts.results.length);
  for (let i = 0; i < n; i++) {
    const r = opts.results[i];
    const tags = [
      r.b.v ? "VLAT" : "LAT",
      r.b.hl ? "hot-load" : "",
      r.b.fl ? "fuel+load" : "",
      r.b.m ? "MAFFS" : "",
      r.b.g,
    ]
      .filter(Boolean)
      .join(" ");
    lines.push(
      `${String(i + 1).padStart(2, " ")}. ${r.b.c.padEnd(4, " ")} ${r.b.n}  ${String(Math.round(r.d)).padStart(4, " ")} NM  ${String(Math.round(r.br)).padStart(3, "0")}°T  ${tags}`,
    );
  }

  if (opts.results.length > n) {
    lines.push(`… ${opts.results.length - n} more bases match filters`);
  }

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
  cls: "L" | "V";
  reqHL: boolean;
  reqFL: boolean;
  reqM: boolean;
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
  if (opts.cls === "V") q.set("cls", "V");
  if (opts.reqHL) q.set("hl", "1");
  if (opts.reqFL) q.set("fl", "1");
  if (opts.reqM) q.set("maffs", "1");
  return q.toString();
}

export function parseShareQuery(search: string): {
  mode: ShareMode;
  fire: [number, number] | null;
  fireName: string | null;
  cls: "L" | "V";
  reqHL: boolean;
  reqFL: boolean;
  reqM: boolean;
  gacc: string | null;
} {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const lat = parseFloat(q.get("lat") || "");
  const lon = parseFloat(q.get("lon") || "");
  const fire =
    isFinite(lat) && isFinite(lon) && lat >= 15 && lat <= 75 && lon <= -60 && lon >= -180
      ? ([lat, lon] as [number, number])
      : null;
  const mode: ShareMode = q.get("mode") === "fleet" ? "fleet" : q.get("mode") === "tac" ? "tac" : "finder";
  const rawGacc = (q.get("gacc") || "").toUpperCase();
  return {
    mode,
    fire,
    fireName: q.get("fire"),
    cls: q.get("cls") === "V" ? "V" : "L",
    reqHL: q.get("hl") === "1",
    reqFL: q.get("fl") === "1",
    reqM: q.get("maffs") === "1",
    gacc: mode === "tac" && isGacc(rawGacc) ? rawGacc : null,
  };
}
