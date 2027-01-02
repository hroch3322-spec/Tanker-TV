/** Writes a leg or a day to KML and CSV, and reads the KML back. No network, no storage. */
import { fireShapes, type FireAnswer } from "./fireWorkView";
import { histItemLine } from "./historyView";
import { joinTrackLines, type TrackPoint } from "./trackView";

export const FILE_VERSION = 1;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const KML_TARGET_BYTES = 5 * 1024 * 1024;
export const MAX_POINTS = 50000;
const MAX_LEGS = 200;
const MAX_TEXT = 2000;
const MAX_CORNERS = 100000;
const MAX_ANSWERS = 10;
export const DISCLAIMER = "ADS-B estimate. Not for navigation, pay or investigation.";
export const NOT_OURS = "This file wasn't made by Tanker TV.";
const DAMAGED = "This Tanker TV file is damaged or incomplete, so it wasn't opened.";

export type SavedLeg = {
  kind: "leg" | "ground";
  day: string;
  start: number;
  end: number;
  minutes: number | null;
  feet: number | null;
  from: string;
  to: string;
  zone: string;
  zoneShort: string;
  startClock: string;
  endClock: string;
  startLabel: string;
  endLabel: string;
  aboutStart: boolean;
  aboutEnd: boolean;
  gap: boolean;
  landingNotSeen: boolean;
  takeoffNotSeen: boolean;
  heightsUnavailable: boolean;
  fire: { items: FireAnswer[] } | null;
  points: TrackPoint[];
};
export type SavedFile = {
  version: number;
  scope: "leg" | "day";
  day: string;
  aircraft: { id: string; reg: string; type: string; fileLabel?: string };
  legs: SavedLeg[];
};

/* ---------- Checking ---------- */

class Bad extends Error {}
type Obj = Record<string, unknown>;
const need = (ok: unknown): void => { if (!ok) throw new Bad(DAMAGED); };
const obj = (v: unknown): Obj => { need(v && typeof v === "object" && !Array.isArray(v)); return v as Obj; };
const list = (v: unknown, max: number): unknown[] => { need(Array.isArray(v) && v.length <= max); return v as unknown[]; };
const num = (v: unknown, lo: number, hi: number): number => { need(typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi); return v as number; };
const maybe = (v: unknown, lo: number, hi: number) => (v == null ? null : num(v, lo, hi));
const bool = (v: unknown): boolean => { need(typeof v === "boolean"); return v as boolean; };
const text = (v: unknown): string => { need(typeof v === "string" && v.length <= MAX_TEXT); return v as string; };
const time = (v: unknown) => num(v, 0, 4102444800000);
const lat = (v: unknown) => num(v, -90, 90);
const lon = (v: unknown) => num(v, -180, 180);
const feet = (v: unknown) => maybe(v, -5000, 200000);
const day = (v: unknown): string => { const s = text(v); need(/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))); return s; };

function zone(v: unknown): string {
  const s = text(v);
  need(/^[A-Za-z0-9_+\-/]{1,64}$/.test(s));
  try { new Intl.DateTimeFormat("en-US", { timeZone: s }); } catch { throw new Bad(DAMAGED); }
  return s;
}

type Budget = { points: number; corners: number };
type Geometry = { type: "MultiPolygon"; coordinates: number[][][][] };

function geometry(v: unknown, b: Budget): Geometry {
  const g = obj(v);
  need(g.type === "MultiPolygon");
  const coordinates = list(g.coordinates, 1000).map((poly) => {
    const rings = list(poly, 1000);
    need(rings.length > 0);
    return rings.map((ring) => {
      const cs = list(ring, MAX_CORNERS);
      need(cs.length >= 3);
      b.corners -= cs.length;
      need(b.corners >= 0);
      return cs.map((c) => { const p = list(c, 3); need(p.length >= 2); return [lon(p[0]), lat(p[1])]; });
    });
  });
  return { type: "MultiPolygon", coordinates };
}

function answer(v: unknown, b: Budget): FireAnswer {
  const a = obj(v);
  need(["drop", "worked", "unclear", "unknown"].includes(a.kind as string));
  const out: FireAnswer = { kind: a.kind as FireAnswer["kind"], text: text(a.text), names: list(a.names, 10).map(text), why: text(a.why ?? "") };
  if ("low" in a) {
    const l = a.low == null ? null : obj(a.low);
    out.low = l && { lat: lat(l.lat), lon: lon(l.lon), t: time(l.t), label: text(l.label) };
  }
  if ("edges" in a) out.edges = list(a.edges, 10).map((e) => { const x = obj(e); return { name: text(x.name), at: x.at == null ? null : time(x.at), geometry: geometry(x.geometry, b) }; });
  if ("tfr" in a) {
    const z = a.tfr == null ? null : obj(a.tfr);
    out.tfr = z && { id: text(z.id), at: z.at == null ? null : time(z.at), geometry: geometry(z.geometry, b) };
  }
  return out;
}

function point(v: unknown): TrackPoint {
  const p = obj(v);
  const out: TrackPoint = { t: time(p.t), lat: lat(p.lat), lon: lon(p.lon), ground: bool(p.ground), gs: maybe(p.gs, 0, 5000), altFt: feet(p.altFt), heightFt: feet(p.heightFt), groundFt: feet(p.groundFt) };
  if (p.far != null) out.far = text(p.far);
  return out;
}

/** Copies only known fields, checked. Used both when saving and when loading. */
function leg(v: unknown, b: Budget): SavedLeg {
  const l = obj(v);
  need(l.kind === "leg" || l.kind === "ground");
  const raw = list(l.points, MAX_POINTS);
  need(raw.length > 0);
  b.points -= raw.length;
  need(b.points >= 0);
  const points = raw.map(point);
  for (let i = 1; i < points.length; i++) need(points[i].t >= points[i - 1].t);
  const start = time(l.start), end = time(l.end);
  need(end >= start);
  const flag = (k: string) => (l[k] == null ? false : bool(l[k]));
  const str = (k: string) => (l[k] == null ? "" : text(l[k]));
  return {
    kind: l.kind as SavedLeg["kind"], day: day(l.day), start, end,
    minutes: maybe(l.minutes, 0, 100000), feet: maybe(l.feet, 0, 1e9),
    from: str("from"), to: str("to"), zone: zone(l.zone || "America/Denver"), zoneShort: str("zoneShort"),
    startClock: str("startClock"), endClock: str("endClock"), startLabel: str("startLabel"), endLabel: str("endLabel"),
    aboutStart: flag("aboutStart"), aboutEnd: flag("aboutEnd"), gap: flag("gap"),
    landingNotSeen: flag("landingNotSeen"), takeoffNotSeen: flag("takeoffNotSeen"), heightsUnavailable: flag("heightsUnavailable"),
    fire: l.fire && l.fire !== "checking" ? { items: list(obj(l.fire).items, MAX_ANSWERS).map((a) => answer(a, b)) } : null,
    points,
  };
}

function check(v: unknown): SavedFile {
  const f = obj(v);
  if (f.version !== FILE_VERSION) throw new Bad(typeof f.version === "number" && f.version > FILE_VERSION ? "This file was made by a newer Tanker TV and can't be opened here." : DAMAGED);
  need(f.scope === "leg" || f.scope === "day");
  const a = obj(f.aircraft);
  const legs = list(f.legs, MAX_LEGS);
  need(legs.length > 0 && (f.scope === "day" || legs.length === 1));
  const b = { points: MAX_POINTS, corners: MAX_CORNERS };
  return { version: FILE_VERSION, scope: f.scope as SavedFile["scope"], day: day(f.day), aircraft: { id: text(a.id), reg: text(a.reg), type: text(a.type), fileLabel: a.fileLabel == null || a.fileLabel === "" ? undefined : text(a.fileLabel) }, legs: legs.map((l) => leg(l, b)) };
}

/** Build the saved form from /api/leg-track answers. */
export function makeFile(scope: SavedFile["scope"], dayKey: string, aircraft: SavedFile["aircraft"], bodies: unknown[]): SavedFile {
  try {
    return check({ version: FILE_VERSION, scope, day: dayKey, aircraft, legs: bodies });
  } catch {
    throw new Error("This track can't be saved. It may be too large.");
  }
}

/* ---------- Words ---------- */

const length = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m} min`);
const legLength = (l: SavedLeg) => (l.kind === "leg" ? (l.minutes == null ? "" : length(l.minutes)) : l.feet == null ? "" : `${l.feet} ft`);
const times = (l: SavedLeg) => `${l.aboutStart ? "about " : ""}${l.startClock} to ${l.aboutEnd ? "about " : ""}${l.endClock} ${l.zoneShort}`;

/** Same words as the HIST list. */
export function legName(l: SavedLeg): string {
  return l.kind === "leg" ? histItemLine(l) : `Ground move · ${times(l)} · ${l.from} · ${l.feet} ft`;
}

export function trackTitle(id: string, l: { kind?: unknown; startClock?: unknown; endClock?: unknown; zoneShort?: unknown; zone?: unknown; from?: unknown; to?: unknown }): string {
  if (l.kind === "leg") {
    const first = `${id} · ${l.startClock} to ${l.endClock} ${l.zoneShort} · ${l.from} to ${l.to}`;
    const extra = l as { dayCross?: unknown; altStartClock?: unknown; altEndClock?: unknown; altZoneShort?: unknown };
    if (extra.dayCross && extra.altStartClock && extra.altEndClock && extra.altZoneShort) return `${first}\n${extra.altStartClock} to ${extra.altEndClock} ${extra.altZoneShort}`;
    return first;
  }
  return l.zone === "UTC" ? `${id} · ground move · ${l.startClock} to ${l.endClock} UTC · ${l.from}` : `${id} · ground move`;
}

export function loadedBar(f: SavedFile): string {
  const d = new Date(f.day + "T12:00:00Z");
  const p = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(d);
  return `Loaded from a file: ${f.aircraft.id}, ${p({ weekday: "short" })} ${p({ month: "short", day: "numeric", year: "numeric" })}. Not live.`;
}

export const heightsMissing = (f: SavedFile) => f.legs.some((l) => l.kind === "leg" && l.heightsUnavailable);

/* ---------- Local time ---------- */

const formats = new Map<string, Intl.DateTimeFormat>();
function local(t: number, tz: string) {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "short" });
    formats.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(t))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, clock: `${p.hour}:${p.minute}:${p.second}`, hm: p.hour + p.minute, zone: tz === "UTC" ? "UTC" : p.timeZoneName || tz };
}

export function fileName(f: SavedFile, ext: "kml" | "csv"): string {
  const id = (f.aircraft.fileLabel || f.aircraft.id).trim().replace(/\s+/g, "-").replace(/[^A-Za-z0-9_-]/g, "") || "aircraft";
  if (f.scope === "day") return `${id}_${f.day}_day.${ext}`;
  const l = f.legs[0], at = local(l.start, l.zone);
  return `${id}_${at.date}_${at.hm}_${l.kind === "leg" ? "leg" : "ground-move"}.${ext}`;
}

/* ---------- KML ---------- */

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Map viewers read descriptions as HTML, so markup is escaped once more there. */
const desc = (lines: string[]) => `<description>${xml(lines.filter(Boolean).map((s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")).join("<br>"))}</description>`;
const name = (s: string) => `<name>${xml(s)}</name>`;

export function kmlColor(hex: string): string {
  const h = hex.replace("#", "").toLowerCase();
  return "ff" + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2);
}
const style = (hex: string, width: number, fill = "") => `<Style><LineStyle><color>${kmlColor(hex)}</color><width>${width}</width></LineStyle>${fill ? `<PolyStyle><color>${fill}</color></PolyStyle>` : ""}</Style>`;

function mark(label: string, la: number, lo: number, note: string) {
  return `<Placemark>${name(label)}${desc([note])}<Point><coordinates>${lo},${la}</coordinates></Point></Placemark>`;
}

function ring(cs: number[][]) {
  const closed = cs[0][0] === cs[cs.length - 1][0] && cs[0][1] === cs[cs.length - 1][1] ? cs : [...cs, cs[0]];
  return `<LinearRing><coordinates>${closed.map((c) => c[0] + "," + c[1]).join(" ")}</coordinates></LinearRing>`;
}

function folder(f: SavedFile, l: SavedLeg, step: number): string {
  const a = f.aircraft;
  const info = [[a.id, a.reg, a.type].filter(Boolean).join(" · "), `${l.day}, ${times(l)}`, legLength(l) && "Length: " + legLength(l), l.kind === "leg" ? `${l.from} to ${l.to}` : l.from];
  for (const x of l.fire?.items || []) info.push(x.text, ...(x.kind === "unknown" ? [] : ["Best guess from ADS-B", x.why || ""]));
  if (l.kind === "leg" && l.heightsUnavailable) info.push("Some points: height unknown.");
  info.push(DISCLAIMER);
  const out = [`<Folder>${name(legName(l))}${desc(info)}`];
  for (const line of joinTrackLines(l.points)) {
    const pts = step > 1 ? line.points.filter((_, i) => i % step === 0 || i === line.points.length - 1) : line.points;
    const up = pts.every((p) => p.altFt != null);
    const coords = pts.map((p) => (up ? `${p.lon},${p.lat},${Math.round(p.altFt! * 0.3048)}` : `${p.lon},${p.lat}`)).join(" ");
    const label = line.style.dashed ? "Not seen" : pts[0].ground || pts[1].ground ? "On the ground" : pts[0].heightFt == null ? "height unknown" : "Track";
    out.push(`<Placemark>${name(label)}${style(line.style.color, line.style.weight)}<LineString><altitudeMode>${up ? "absolute" : "clampToGround"}</altitudeMode><coordinates>${coords}</coordinates></LineString></Placemark>`);
  }
  const first = l.points[0], last = l.points[l.points.length - 1];
  out.push(mark("Start " + l.startLabel, first.lat, first.lon, `${l.startClock} ${l.zoneShort}`));
  out.push(mark("End " + l.endLabel, last.lat, last.lon, `${l.endClock} ${l.zoneShort}`));
  for (const x of l.fire?.items || []) if (x.low) out.push(mark(x.low.label, x.low.lat, x.low.lon, "Best guess from ADS-B"));
  for (const s of fireShapes(l.fire, l.zone)) {
    const edge = s.kind === "edge";
    const polys = s.geometry.coordinates.map((p) => `<Polygon><outerBoundaryIs>${ring(p[0])}</outerBoundaryIs>${p.slice(1).map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join("")}</Polygon>`).join("");
    out.push(`<Placemark>${name(s.label)}${style(edge ? "#C2410C" : "#6B2D8B", 2, edge ? "260c41c2" : "0d8b2d6b")}<MultiGeometry>${polys}</MultiGeometry></Placemark>`);
  }
  out.push("</Folder>");
  return out.join("\n");
}

export function toKml(f: SavedFile, limit = KML_TARGET_BYTES): string {
  // Escaping markup inside the JSON keeps it inert in any viewer.
  const data = JSON.stringify(f).replace(/[<>&]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  const title = f.scope === "day" ? `${f.aircraft.id} ${f.day}` : `${f.aircraft.id} · ${legName(f.legs[0])}`;
  const head = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>${name(title)}${desc([DISCLAIMER])}\n<ExtendedData><Data name="tankertv"><value>${data}</value></Data></ExtendedData>\n`;
  let out = "";
  for (let step = 1; step <= 64; step *= 2) {
    out = head + f.legs.map((l) => folder(f, l, step)).join("\n") + "\n</Document>\n</kml>\n";
    if (new TextEncoder().encode(out).length <= limit) break;
  }
  return out;
}

/* ---------- Reading ---------- */

export function readKml(source: string): { file: SavedFile } | { error: string } {
  if (source.length > MAX_FILE_BYTES) return { error: "That file is over 10 MB." };
  const body = source.replace(/^\uFEFF/, "").trim();
  if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[\s\S]*?>\s*)?<kml[\s>]/.test(body.slice(0, 4000))) return { error: NOT_OURS };
  // Tanker TV never writes a DOCTYPE, so refuse any file that declares entities.
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) return { error: NOT_OURS };
  const m = /<ExtendedData>\s*<Data name="tankertv">\s*<value>([^<]*)<\/value>/.exec(body);
  if (!m) return { error: NOT_OURS };
  try {
    const json = m[1].replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[e as string]!);
    return { file: check(JSON.parse(json)) };
  } catch (e) {
    return { error: e instanceof Bad ? e.message : DAMAGED };
  }
}

/* ---------- CSV ---------- */

export function csvText(v: string): string {
  const safe = /^[\s]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/.test(v) ? "'" + v : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const csvNum = (v: number | null | undefined) => (v == null ? "" : String(v));

const COLUMNS = ["Aircraft", "N-number", "Aircraft type", "Leg number", "Leg or ground move", "Local date", "Local time", "Time zone", "UTC time", "Latitude", "Longitude", "On the ground", "Speed (kt)", "Altitude (ft MSL)", "Height above ground (ft AGL)", "Ground elevation (ft)", "Gap since last point (s)", "Leg from", "Leg to", "Leg start", "Leg end", "Leg length", "Fire answer", "Fire answer basis", "Fire reasons", "Note"];

export function toCsv(f: SavedFile): string {
  const a = f.aircraft;
  const who = [a.id, a.reg, a.type].map(csvText).join(",");
  const rows = [COLUMNS.join(",")];
  f.legs.forEach((l, n) => {
    const items = l.fire?.items || [];
    const facts = [l.from, l.kind === "leg" ? l.to : "", `${l.startClock} ${l.zoneShort}`, `${l.endClock} ${l.zoneShort}`, legLength(l), items.map((x) => x.text).join("; "), items.some((x) => x.kind !== "unknown") ? "Best guess from ADS-B" : "", items.map((x) => x.why || "").join(" "), DISCLAIMER].map(csvText).join(",");
    l.points.forEach((p, i) => {
      const at = local(p.t, p.far ? "UTC" : l.zone);
      rows.push([who, n + 1, l.kind === "leg" ? "Leg" : "Ground move", at.date, at.clock, csvText(at.zone), new Date(p.t).toISOString(), p.lat, p.lon, p.ground ? "Yes" : "No", csvNum(p.gs), csvNum(p.altFt), csvNum(p.heightFt), csvNum(p.groundFt), i ? (p.t - l.points[i - 1].t) / 1000 : "", facts].join(","));
    });
  });
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

/* ---------- Handing the file over ---------- */

export function buildBlob(f: SavedFile, ext: "kml" | "csv"): File {
  return ext === "kml" ? new File([toKml(f)], fileName(f, ext), { type: "application/vnd.google-earth.kml+xml" }) : new File([toCsv(f)], fileName(f, ext), { type: "text/csv" });
}

function phoneKind(): "android" | "ios" | null {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return null;
}

export function canShareFile(file: File): boolean {
  const kind = phoneKind();
  // Android browsers refuse to share .kml even when canShare says yes.
  if (!kind || (kind === "android" && /\.kml$/i.test(file.name))) return false;
  try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; }
}

/** Words to show after a normal download on a phone. */
export function savedNote(file: File): string {
  const kind = phoneKind();
  return kind === "ios" ? "Saved to Files" : kind === "android" ? `Saved to your Downloads folder: ${file.name}` : "";
}

export function saveFile(file: File): "saved" {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return "saved";
}

/** Resolves "again" only on the first try, when the browser may want a fresh tap. */
export async function deliver(file: File, retried = false): Promise<"shared" | "saved" | "again"> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (e) {
      const why = (e as Error).name;
      if (why === "AbortError") return "shared";
      if (why === "NotAllowedError" && !retried) return "again";
    }
  }
  return saveFile(file);
}
