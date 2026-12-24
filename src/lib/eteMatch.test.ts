import { describe, expect, it } from "vitest";
import fleet from "../data/fleet.json";
import type { Tail } from "../types";
import { ETE_MODELS, eteModelFor } from "./ete";
import { isTanker } from "./fleetFilter";
import { registryFill } from "./registry";
import { keyFor } from "./silhouettes";

const F = fleet as Tail[];

/** Real lookup labels from adsbdb, which the editor asks first, and from the FAA page. */
const LOOKUP_NAMES: { id: string; names: string[]; row: string }[] = [
  { id: "T-101", names: ["MD-87", "McDonnell Douglas DC-9 87", "MCDONNELL DOUGLAS DC-9-87", "DC-9 87", "DC-9-87"], row: "md87" },
  { id: "T-01", names: ["BAe 146-200", "BAe 146 200", "BRITISH AEROSPACE BAE 146 SERIES 200A"], row: "bae" },
  { id: "T-160", names: ["Avro RJ85", "AVRO 146 RJ85", "BAE SYSTEMS PLC AVRO 146-RJ85A"], row: "rj85" },
  { id: "T-132", names: ["C-130H", "Lockheed C-130H Hercules", "LOCKHEED C-130H"], row: "c130" },
  { id: "T-131", names: ["C-130Q", "Lockheed EC-130Q Hercules", "LOCKHEED EC130Q"], row: "c130" },
  { id: "T-121", names: ["Lockheed C-130H", "LOCKHEED C-130H"], row: "c130" },
  { id: "T-116", names: ["Lockheed HC-130H"], row: "c130" },
  { id: "T-137", names: ["B737-300", "Boeing 737 3H4/W", "BOEING 737-3H4"], row: "b737" },
  { id: "T-180", names: ["DHC-8-400", "Bombardier DHC-8 402", "BOMBARDIER INC DHC-8-402"], row: "q400" },
  { id: "T-910", names: ["DC-10-30", "Douglas DC-10 30ER", "Douglas DC-10 30", "MCDONNELL-DOUGLAS DC-10-30"], row: "dc10" },
  { id: "T-70", names: ["Grumman S-2T", "Grumman S-2F 3AT Tracker", "MARSH AVIATION S-2F3AT"], row: "s2t" },
  { id: "T-74", names: ["Grumman S-2E Tracker", "MARSH AVIATION S-2F3AT"], row: "s2t" },
  { id: "T-79", names: ["Grumman S-2G Tracker", "GRUMMAN S-2G"], row: "s2t" },
  { id: "T-85", names: ["Grumman S-2A Tracker", "MARSH AVIATION S-2F3AT"], row: "s2t" },
];

describe("ETE model matching", () => {
  it("treats FAA DC-9 87 and DC-9-87 as MD-87", () => {
    for (const name of ["DC-9 87", "DC-9-87", "McDonnell Douglas DC-9 87", "MCDONNELL DOUGLAS DC-9-87"]) {
      expect(eteModelFor(name)?.k, name).toBe("md87");
      expect(eteModelFor(name)?.fire, name).toBe(370);
      expect(eteModelFor(name)?.repo, name).toBe(420);
    }
  });

  it("keeps a saved roster that already stored the FAA MD-87 name on the MD-87 row", () => {
    const saved = { ...F.find((f) => f.id === "T-101")!, t: "McDonnell Douglas DC-9 87" };
    expect(eteModelFor(saved.t)?.k).toBe("md87");
    expect(eteModelFor("MCDONNELL DOUGLAS DC-9-87")?.n).toBe("MD-87");
  });

  it("maps every bundled LAT/VLAT type, and every checked lookup name, to one ETE row", () => {
    for (const f of F.filter((t) => isTanker(t))) {
      expect(eteModelFor(f.t)?.k, f.id + " " + f.t).toBeTruthy();
    }
    for (const row of LOOKUP_NAMES) {
      for (const name of row.names) {
        expect(eteModelFor(name)?.k, row.id + " " + name).toBe(row.row);
      }
    }
  });

  it("does not put an RJ85 on the BAe-146 row", () => {
    expect(eteModelFor("AVRO 146 RJ85")?.k).toBe("rj85");
    expect(eteModelFor("BAE SYSTEMS PLC AVRO 146-RJ85A")?.k).toBe("rj85");
    expect(eteModelFor("BAe 146 200")?.k).toBe("bae");
  });

  it("matches names like BAE 146-RJ85A only to the RJ85 row", () => {
    for (const name of ["BAE 146-RJ85A", "BAe 146-RJ85A", "BAE 146-RJ85", "BAE 146 RJ85A"]) {
      expect(eteModelFor(name)?.k, name).toBe("rj85");
      expect(ETE_MODELS.filter((m) => m.match && m.match.test(name)).map((m) => m.k), name).toEqual(["rj85"]);
    }
    expect(eteModelFor("BAe 146-200")?.k).toBe("bae");
    expect(eteModelFor("BAE 146 SERIES 200")?.k).toBe("bae");
  });

  it("keeps T-101 on the MD-87 row after a registry lookup fill", () => {
    const fill = registryFill({
      manufacturer: "McDonnell Douglas",
      model: "DC-9 87",
      icao: "MD87",
      hex: "A2F996",
    });
    expect(fill.label).toBe("McDonnell Douglas DC-9 87");
    expect(eteModelFor(fill.label)?.k).toBe("md87");
    const faa = registryFill({ manufacturer: "MCDONNELL DOUGLAS", model: "DC-9-87", hex: "A2F996" });
    expect(eteModelFor(faa.label)?.k).toBe("md87");
    expect(keyFor(fill.label)).toBe("MD87");
    expect(keyFor(faa.label)).toBe("MD87");
  });
});
