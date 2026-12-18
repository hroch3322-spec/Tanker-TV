import type { EteModel } from "../types";

export const ETE_MODELS: EteModel[] = [
  {
    k: "md87",
    n: "MD-87",
    match: /MD-87/,
    fire: 370,
    repo: 420,
    sym: "‡",
    note: "Loaded speed set to 370 kt by the user; the 2026 Standards list around 320 kt.",
  },
  { k: "bae", n: "BAe-146", match: /BAe ?146/, fire: 340, repo: 380 },
  { k: "rj85", n: "RJ85", match: /RJ85/, fire: 340, repo: 380 },
  { k: "c130", n: "C-130", match: /C-130/, fire: 300, repo: 360 },
  {
    k: "s2t",
    n: "S-2T",
    match: /S-2T/,
    fire: 210,
    repo: 240,
    note: "CAL FIRE Tracker speeds; not listed in the FS 2026 Standards table used for the jet tankers.",
  },
  {
    k: "b737",
    n: "B-737",
    match: /737/,
    fire: 430,
    repo: null,
    sym: "†",
    note: "2026 Standards list 430 kt (single value); the 2023 edition listed 330 kt loaded.",
  },
  {
    k: "q400",
    n: "Q-400AT",
    match: /DHC-8-400/,
    fire: 300,
    repo: 340,
    sym: "§",
    note: "Loaded 300 kt and unloaded 340 kt set by the user; the 2026 Standards list around 365 kt (single value).",
  },
  { k: "dc10", n: "DC-10", match: /DC-10/, fire: 380, repo: 480, needs: "v" },
  {
    k: "maffs",
    n: "C-130 MAFFS",
    match: null,
    fire: 300,
    repo: 360,
    needs: "m",
    gal: 3000,
    mil: true,
  },
];

export const ETE_SRC = "FS Standards for Airtanker Operations, 2026";
export const ETE_ALLOW_MIN = 10;

export function eteMinutes(
  distanceNM: number,
  tasKt: number,
  allowMin = ETE_ALLOW_MIN,
): number {
  return (distanceNM / tasKt) * 60 + allowMin;
}
