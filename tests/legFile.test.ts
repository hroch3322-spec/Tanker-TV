import { afterEach, describe, expect, it, vi } from "vitest";
import { csvText, fileName, kmlColor, loadedBar, makeFile, NOT_OURS, readKml, toCsv, toKml, type SavedFile } from "../src/lib/legFile";
import type { TrackPoint } from "../src/lib/trackView";

const T = Date.parse("2026-12-27T21:28:00Z");
const who = { id: "T-85", reg: "N1TEST", type: "S-2T" };
const pt = (i: number, x: Partial<TrackPoint> = {}): TrackPoint => ({ t: T + i * 10000, lat: 40 + i / 1000, lon: -105.123456, ground: false, gs: 150.5, altFt: 6000, heightFt: 1000, groundFt: 5000, ...x });
const geo = { type: "MultiPolygon", coordinates: [[[[-105, 40], [-104, 40], [-104, 41], [-105, 40]]]] };
const fire = (n: string) => ({ items: [{ kind: "drop", text: n, names: [n], why: "Inside.", low: { lat: 40, lon: -105, t: T, label: "Lowest pass, about 200 ft" }, edges: [{ name: n, at: T, geometry: geo }], tfr: { id: "5/1", at: T, geometry: geo } }] });
const body = (x: Record<string, unknown> = {}) => ({ ok: true, hex: "a00001", open: false, kind: "leg", day: "2026-12-27", start: T, end: T + 60000, minutes: 1, feet: null, from: "COS", to: "DEN", zone: "America/Denver", zoneShort: "MST", startClock: "2:28 PM", endClock: "2:29 PM", startLabel: "COS", endLabel: "DEN", aboutStart: false, aboutEnd: false, gap: false, landingNotSeen: false, takeoffNotSeen: false, heightsUnavailable: false, fire: fire("Bear Creek"), points: [pt(0), pt(1), pt(2)], ...x });
const one = (x: Record<string, unknown> = {}, id = "T-85") => makeFile("leg", "2026-12-27", { ...who, id }, [body(x)]);
const back = (kml: string) => { const r = readKml(kml); if ("error" in r) throw new Error(r.error); return r.file; };
const err = (kml: string) => (readKml(kml) as { error: string }).error;
const wrap = (v: unknown) => `<?xml version="1.0"?><kml><Document><ExtendedData><Data name="tankertv"><value>${JSON.stringify(v)}</value></Data></ExtendedData></Document></kml>`;

/** Minimal strict XML check: balanced tags, quoted attributes, no stray < or &. */
function wellFormed(s: string) {
  const stack: string[] = [];
  const re = /<\?xml[^>]*\?>|<(\/?)([A-Za-z:]+)((?:\s+[A-Za-z:]+="[^"<&]*")*)>|([^<]+)/gy;
  let m: RegExpExecArray | null, at = 0;
  while ((m = re.exec(s))) {
    at = re.lastIndex;
    if (m[4] != null) { if (/&(?!(amp|lt|gt|quot);)|]]>/.test(m[4])) return false; continue; }
    if (!m[2]) continue;
    if (m[1]) { if (stack.pop() !== m[2]) return false; } else stack.push(m[2]);
  }
  return at === s.length && !stack.length;
}

afterEach(() => vi.unstubAllGlobals());

describe("round trip", () => {
  it("brings back every field of a leg", () => {
    const f = one();
    const { ok, hex, open, ...expected } = body();
    expect(back(toKml(f)).legs[0]).toEqual(expected);
    expect(loadedBar(f)).toBe("Loaded from a file: T-85, Sun Dec 27, 2026. Not live.");
  });

  it("brings back a day with three legs, two moves, and a gap", () => {
    const move = (k: number) => body({ kind: "ground", minutes: null, feet: 400, fire: undefined, points: [pt(k, { ground: true, altFt: null, heightFt: null }), pt(k + 1, { ground: true, altFt: null, heightFt: null })] });
    const f = makeFile("day", "2026-12-27", who, [move(0), body(), body({ gap: true, points: [pt(0), pt(1), pt(9), pt(10)] }), move(20), body({ fire: undefined })]);
    expect(back(toKml(f))).toEqual(f);
    const small = toKml(makeFile("day", "2026-12-27", who, [body({ points: Array.from({ length: 500 }, (_, i) => pt(i)) })]), 1000);
    expect(back(small).legs[0].points).toHaveLength(500);
  });

  it("stays valid XML with awkward names", () => {
    for (const n of ["<img src=x onerror=alert(1)>", "A & B", "]]>"]) {
      const f = one({ fire: fire(n) });
      const kml = toKml(f);
      expect(wellFormed(kml)).toBe(true);
      expect(kml).not.toMatch(/<img|<script|gx:Track|href/);
      expect(back(kml)).toEqual(f);
    }
  });
});

describe("formats", () => {
  it("colors lines like the screen", () => {
    const pts = [pt(0, { ground: true, altFt: null }), pt(1, { heightFt: 200 }), pt(2), pt(3, { heightFt: 3000 }), pt(4, { heightFt: null }), pt(5, { heightFt: null }), pt(20, { heightFt: 3000 })];
    const kml = toKml(one({ points: pts }));
    const lines = [...kml.matchAll(/<color>(\w+)<\/color><width>(\d)<\/width><\/LineStyle><\/Style><LineString><altitudeMode>(\w+)/g)].map((m) => m.slice(1).join(" "));
    expect(lines).toEqual(["ff000000 4 clampToGround", "ff7a00e6 4 absolute", "ff009fe6 4 absolute", "ffb27200 4 absolute", "ff888888 4 absolute", "ff888888 2 absolute"]);
    expect(kml).toContain("-105.123456,40.001,1829");
    expect(kmlColor("#0072B2")).toBe("ffb27200");
  });

  it("writes safe CSV", () => {
    const csv = toCsv(one({ fire: fire('=HYPERLINK("x")'), from: 'A, "B"', points: [pt(0, { gs: null, altFt: null }), pt(1)] }));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"A, ""B"""');
    expect(csv).toContain(",No,,,1000,5000,,");
    expect(csv).toContain(",-105.123456,");
    for (const c of "=+-@") expect(csvText(c + "1")).toBe("'" + c + "1");
  });

  it("handles UTC, the clock change, and midnight", () => {
    const rows = (zone: string, a: string, b: string, far?: string) => toCsv(one({ zone, points: [pt(0, { t: Date.parse(a), ...(far ? { far } : {}) }), pt(1, { t: Date.parse(b), ...(far ? { far } : {}) })] })).split("\r\n").slice(1, 3).map((r) => r.split(",").slice(5, 8).join(" "));
    expect(rows("UTC", "2026-12-28T01:00:00Z", "2026-12-28T01:01:00Z", "33.60 S, 150.78 E")).toEqual(["2026-12-28 01:00:00 UTC", "2026-12-28 01:01:00 UTC"]);
    expect(rows("America/Denver", "2026-11-01T07:59:00Z", "2026-11-01T08:01:00Z")).toEqual(["2026-11-01 01:59:00 MDT", "2026-11-01 01:01:00 MST"]);
    expect(rows("America/Denver", "2026-12-28T06:59:00Z", "2026-12-28T07:01:00Z")).toEqual(["2026-12-27 23:59:00 MST", "2026-12-28 00:01:00 MST"]);
  });

  it("names files", () => {
    expect(fileName(one(), "kml")).toBe("T-85_2026-12-27_1428_leg.kml");
    expect(fileName(one({}, "KS T-803"), "kml")).toBe("KS-T-803_2026-12-27_1428_leg.kml");
    expect(fileName(makeFile("day", "2026-12-27", { ...who, id: "AA-53M" }, [body()]), "csv")).toBe("AA-53M_2026-12-27_day.csv");
  });
});

describe("bad files", () => {
  it("refuses each with one message and requests nothing", () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    const edit = (fn: (f: SavedFile) => void) => { const f = structuredClone(one()); fn(f); return wrap(f); };
    expect(err("hello")).toBe(NOT_OURS);
    expect(err("<kml><Document/></kml>")).toBe(NOT_OURS);
    expect(err('<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY x SYSTEM "http://example.invalid/x">]><kml>&x;</kml>')).toBe(NOT_OURS);
    expect(err(edit((f) => (f.version = 2)))).toMatch(/newer/);
    expect(err(edit((f) => (f.legs[0].points[0].lat = 95)))).toMatch(/damaged/);
    expect(err(edit((f) => (f.legs[0].points[2].t = T)))).toMatch(/damaged/);
    expect(err(edit((f) => (f.legs[0].zone = "Mars/Base")))).toMatch(/damaged/);
    expect(err(edit((f) => (f.legs[0].points = Array.from({ length: 60000 }, (_, i) => pt(i)))))).toMatch(/damaged/);
    expect(err("x".repeat(11 * 1024 * 1024))).toMatch(/10 MB/);
    expect(spy).not.toHaveBeenCalled();
  });
});
