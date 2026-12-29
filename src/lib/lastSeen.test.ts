import { afterEach, describe, expect, it, vi } from "vitest";
import { baseCardSeen, createLastSeenLoader, holdRedraw, lastSeenCard, lastSeenLabel, lastSeenStamp, usableForMatching, type LastSeenRow } from "./lastSeen";
import { buildTacReport, formatTacReport, tacLastSeenPlace, tacShipHTML, type TacBaseRow, type TacShip } from "./tac";

const row = (partial: Partial<LastSeenRow>): LastSeenRow => ({
  id: "T-85",
  hex: "a54127",
  t: Date.parse("2026-12-28T00:31:00Z"),
  lat: 33.039167,
  lon: -116.915167,
  alt: "ground",
  status: "parked",
  place: "parked",
  code: "RNM",
  base: true,
  zone: "America/Los_Angeles",
  ...partial,
});

const COS = { c: "COS", n: "Colorado Springs", g: "RMCC" };
const SBD = { c: "SBD", n: "San Bernardino", g: "SOCC" };
const bases: TacBaseRow[] = [COS, SBD].map((b) => ({ code: b.c, name: b.n, gacc: b.g, status: "open", map: null }));
const atCos = row({ id: "T-16", code: "COS", zone: "America/Denver", t: Date.parse("2026-12-27T18:58:00Z") });
const atHmt = row({ code: "HMT", base: false, t: Date.parse("2026-12-27T18:58:00Z") });
const lostCos = row({ id: "T-01", code: "COS", base: false, status: "lost in the air", place: "lost in the air", alt: 12000, zone: "America/Denver", t: Date.parse("2026-12-29T13:58:00Z") });

function ship(r: LastSeenRow, atBase: typeof COS | null, near: typeof COS): TacShip {
  return { id: r.id, reg: "", type: "", daysOff: false, duty: "On MAP", kind: atBase ? "base" : "nosig", fleet: "lat", live: false, ...tacLastSeenPlace(r, atBase, near) };
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("last seen labels", () => {
  it("prints the place date and zone, never now", () => {
    const stamp = lastSeenStamp(Date.parse("2026-12-28T00:31:00Z"), "America/Los_Angeles");
    expect(stamp).toBe("Dec 27, 4:31 PM PST");
    expect(stamp).not.toMatch(/now/i);
    expect(lastSeenLabel(row({}), "Ramona")).toBe("Parked at Ramona (RNM), last seen Dec 27, 4:31 PM PST");
  });

  it("names an airport park and a lost-in-air point", () => {
    expect(lastSeenLabel(row({ code: "HMT", base: false, lat: 33.734, lon: -117.023 }))).toContain("Parked at HMT");
    expect(lastSeenLabel(row({ status: "likely landed", place: "likely landed" }), "Ramona")).toContain("landing not seen");
    expect(lastSeenLabel(row({ status: "lost in the air", place: "lost in the air", base: false, alt: 12000 }))).toContain("Last seen in the air near RNM");
  });
});

describe("tac report last seen lines", () => {
  it("shows the date next to the duty under a base", () => {
    expect(text(tacShipHTML(ship(atCos, COS, COS), false))).toBe("T-16 On MAP last seen Dec 27, 11:58 AM MST");
    const likely = ship({ ...atCos, status: "likely landed", place: "likely landed" }, COS, COS);
    expect(text(tacShipHTML(likely, false))).toBe("T-16 On MAP last seen Dec 27, 11:58 AM MST · landing not seen");
    expect(formatTacReport(buildTacReport("national", bases, [likely]))).toContain("\tT-16\tOn MAP\tlast seen Dec 27, 11:58 AM MST\tlanding not seen");
  });

  it("says each place once off base, on the page and in the copy", () => {
    const ships = [ship(atHmt, null, SBD), ship(lostCos, null, COS)];
    expect(text(tacShipHTML(ships[0], true))).toBe("T-85 Parked at HMT, last seen Dec 27, 10:58 AM PST");
    expect(text(tacShipHTML(ships[1], true))).toBe("T-01 Last seen in the air near COS, Dec 29, 6:58 AM MST");
    const copy = formatTacReport(buildTacReport("national", bases, ships));
    expect(copy).toContain("\tT-85\tParked at HMT, last seen Dec 27, 10:58 AM PST\n");
    expect(copy).toContain("\tT-01\tLast seen in the air near COS, Dec 29, 6:58 AM MST\n");
  });

  it("counts live and last seen only for the region shown", () => {
    const live: TacShip = { ...ship(atCos, COS, COS), id: "T-10", seen: null, live: true };
    const ships = [live, ship(atCos, COS, COS), ship(atHmt, null, SBD)];
    expect(buildTacReport("national", bases, ships)).toMatchObject({ liveCount: 1, lastSeenCount: 2 });
    expect(buildTacReport("SOCC", bases, ships)).toMatchObject({ liveCount: 0, lastSeenCount: 1 });
    expect(buildTacReport("RMCC", bases, ships)).toMatchObject({ liveCount: 1, lastSeenCount: 1 });
  });
});

describe("fleet and base card wording", () => {
  it("shows LAST SEEN once and only coordinates underneath", () => {
    for (const atBase of [true, false]) {
      const card = lastSeenCard(atBase, 33.734, -117.023);
      expect(card.chips.match(/LAST SEEN/g)).toHaveLength(1);
      expect(card.detail).toBe("33.734, -117.023");
    }
  });

  it("puts last seen in front of the base card date", () => {
    expect(baseCardSeen(atCos)).toBe("last seen Dec 27, 11:58 AM MST");
  });
});

describe("held positions for matching", () => {
  it("drops a lead last seen 20 days ago at COS and keeps the 36 hour limit", () => {
    const t = atCos.t!;
    expect(usableForMatching(atCos, t + 20 * 86400000)).toBe(false);
    expect(usableForMatching(atCos, t + 35 * 3600000)).toBe(true);
    expect(usableForMatching(atCos, t + 36 * 3600000)).toBe(false);
    expect(usableForMatching(lostCos, lostCos.t! + 3600000)).toBe(false);
  });
});

describe("slow last seen list", () => {
  afterEach(() => vi.useRealTimers());

  function setup() {
    vi.useFakeTimers();
    const state = { rows: [] as LastSeenRow[], redraws: 0, busy: false, calls: 0, land: (_rows: LastSeenRow[]) => {} };
    const loader = createLastSeenLoader({
      fetchRows: () => {
        state.calls++;
        return new Promise((resolve) => (state.land = resolve));
      },
      apply: (rows) => (state.rows = rows),
      redraw: () => state.redraws++,
      busy: () => state.busy,
    });
    return { state, loader };
  }

  it("waits at most 1 second, then fills in when the list arrives", async () => {
    const { state, loader } = setup();
    let ready = false;
    void loader.firstLoad().then(() => (ready = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ready).toBe(true);
    loader.start();
    void loader.load(true);
    expect(state.calls).toBe(1);
    state.land([atCos]);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.rows).toEqual([atCos]);
    expect(state.redraws).toBe(1);
  });

  it("holds the redraw while someone types", async () => {
    expect(holdRedraw("editor", null)).toBe(true);
    expect(holdRedraw("fleet", { tagName: "INPUT", type: "search" })).toBe(true);
    expect(holdRedraw("fleet", { tagName: "BUTTON" })).toBe(false);
    const { state, loader } = setup();
    loader.start();
    state.busy = true;
    void loader.load();
    await vi.advanceTimersByTimeAsync(0);
    state.land([atCos]);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.redraws).toBe(0);
    state.busy = false;
    loader.flush();
    expect(state.redraws).toBe(1);
  });
});
