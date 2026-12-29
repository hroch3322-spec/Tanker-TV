import { esc } from "./html";
import { farPlace } from "./place-rules.mjs";

export type LastSeenStatus =
  | "parked"
  | "parked off airport"
  | "likely landed"
  | "lost in the air"
  | "never recorded"
  | "not seen in 30 days";

export type LastSeenRow = {
  id: string;
  hex: string | null;
  t: number | null;
  lat: number | null;
  lon: number | null;
  alt: "ground" | number | null;
  status: LastSeenStatus;
  place: Exclude<LastSeenStatus, "never recorded" | "not seen in 30 days"> | null;
  code: string | null;
  base: boolean;
  zone: string | null;
  region?: string | null;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

export function lastSeenStamp(ms: number, zone: string): string {
  let fmt = formatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    formatters.set(zone, fmt);
  }
  const parts: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ms))) parts[part.type] = part.value;
  return `${parts.month} ${parts.day}, ${parts.hour}:${parts.minute} ${parts.dayPeriod} ${zone === "UTC" ? "UTC" : parts.timeZoneName || zone}`;
}

export function rowStamp(row: LastSeenRow): string | null {
  return row.t == null || !row.zone ? null : lastSeenStamp(row.t, row.zone);
}

export function lastSeenLabel(row: LastSeenRow, baseName?: string | null): string {
  const when = rowStamp(row);
  if (when == null || row.lat == null || row.lon == null) return "Never recorded";
  const stamp = "last seen " + when;
  const place = row.place || row.status;
  const near = row.code || farPlace(row.lat, row.lon);
  const prep = row.code ? "near" : "at";
  const where = row.base && baseName && row.code ? `${baseName} (${row.code})` : near;
  if (place === "parked" && row.code) return `Parked at ${where}, ${stamp}`;
  if (place === "likely landed" && row.code) return `Likely landed at ${where}, landing not seen, ${stamp}`;
  if (place === "parked off airport") return `On the ground ${prep} ${near}, ${stamp}`;
  return `Last seen in the air ${prep} ${near}, ${when}`;
}

/** Text after a ship on a base card. */
export function baseCardSeen(row: LastSeenRow): string {
  const when = rowStamp(row);
  if (!when) return "";
  return "last seen " + when + (row.place === "likely landed" ? " · landing not seen" : "");
}

/** Status chips and the gray line on a Fleet Board card for a last seen ship. */
export function lastSeenCard(atBase: boolean, lat: number, lon: number): { chips: string; detail: string } {
  return {
    chips: atBase ? '<span class="st base">AT BASE</span><span class="st lastseen">LAST SEEN</span>' : '<span class="st lastseen">LAST SEEN</span>',
    detail: esc(`${lat.toFixed(3)}, ${lon.toFixed(3)}`),
  };
}

/** Matching, supervision, and ETE drop a held position after this long. */
export const MATCH_HOLD_MS = 36 * 3600 * 1000;

export function usableForMatching(row: LastSeenRow, now: number): boolean {
  if (row.t == null || row.lat == null || row.lon == null) return false;
  if (row.region === null) return false;
  if (row.place !== "parked" && row.place !== "parked off airport" && row.place !== "likely landed") return false;
  return now - row.t < MATCH_HOLD_MS;
}

export function indexLastSeen(rows: LastSeenRow[] | null | undefined): Map<string, LastSeenRow> {
  const map = new Map<string, LastSeenRow>();
  for (const row of rows || []) {
    if (row.hex) map.set(row.hex, row);
    map.set(row.id, row);
  }
  return map;
}

export const FIRST_DRAW_WAIT_MS = 1000;

type Focused = { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined;

/** True when a background redraw would get in the way of someone typing. */
export function holdRedraw(mode: string, focused: Focused): boolean {
  if (mode === "editor") return true;
  if (!focused) return false;
  if (focused.isContentEditable) return true;
  const tag = (focused.tagName || "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  return !["checkbox", "radio", "button", "submit", "range"].includes((focused.type || "text").toLowerCase());
}

/**
 * Loads the last seen list in the background. Only the first draw waits, and
 * only briefly. A list that lands later is applied and redrawn on arrival.
 */
export function createLastSeenLoader(opts: {
  fetchRows: (signal: AbortSignal) => Promise<LastSeenRow[]>;
  apply: (rows: LastSeenRow[]) => void;
  redraw: () => void;
  busy: () => boolean;
  /** Whether a background refresh may redraw now. */
  mayRedraw?: () => boolean;
  giveUpMs?: number;
}) {
  let inflight: Promise<void> | null = null;
  let loaded = false;
  let drawn = false;
  let pending = false;
  let forced = false;

  let retry: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    clearTimeout(retry);
    if (!pending || !drawn) return;
    if (opts.busy()) {
      retry = setTimeout(flush, 1000);
      return;
    }
    pending = false;
    opts.redraw();
  }

  function load(force = false): Promise<void> {
    if (force) forced = true;
    if (inflight) return inflight;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.giveUpMs ?? 30000);
    inflight = (async () => {
      await null;
      try {
        const rows = await opts.fetchRows(ctrl.signal);
        const first = !loaded;
        loaded = true;
        opts.apply(rows);
        if (drawn && (first || forced || !opts.mayRedraw || opts.mayRedraw())) {
          pending = true;
          flush();
        }
      } catch {
        /* Live positions still draw if this list is missing. */
      } finally {
        clearTimeout(timer);
        forced = false;
        inflight = null;
      }
    })();
    return inflight;
  }

  async function firstLoad(waitMs = FIRST_DRAW_WAIT_MS) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([load(), new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
    clearTimeout(timer);
  }

  /** Call once the first draw is done. Later lists redraw on arrival. */
  function start() {
    drawn = true;
  }

  return { load, firstLoad, start, flush, isLoaded: () => loaded };
}
