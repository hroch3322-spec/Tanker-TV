import L from "leaflet";
import basesJson from "./data/bases.json";
import fleetJson from "./data/fleet.json";
import usTimezonesJson from "./data/us-timezones.json";
import type { Base, FleetFilter, RankedBase, Tail } from "./types";
import { rankingBriefing, parseShareQuery, shareQuery } from "./lib/briefing";
import { isAppSignInRequired } from "./lib/appSession";
import { doiPayCodes, fsAssistLabel } from "./lib/paycodes";
import { buildTacReport, formatTacReport, GACCS, tacLastSeenPlace, tacShipHTML, presentCountText, type TacBaseRow, type TacPlace, type TacShip } from "./lib/tac";
import { baseCardSeen, createLastSeenLoader, holdRedraw, indexLastSeen, lastSeenCard, lastSeenLabel, rowStamp, usableForMatching, type LastSeenRow } from "./lib/lastSeen";
import { terminatorCollection } from "./lib/terminator";
import {
  baseError,
  blankBase,
  blankTail,
  matchBase,
  matchTail,
  replaceAll,
  tailError,
  westLon,
} from "./lib/roster";
import { supervisionKind, type SupFix } from "./lib/aerial";
import { arrivalLight, dayLight, LOW_LIGHT_TAG, lowLightBanner, lowLightFor, lowLightText, NO_SUPERVISION, SEAT_NOTE, seatLight, seatRow, supervisionArrivals, type LowLight } from "./lib/lowLight";
import { delayIsStandard, delayMinutes, eteRowFor, SEAT_ETE, ETE_ALLOW_MIN, ETE_MODELS, ETE_SRC } from "./lib/ete";
import {
  HOLD_TEXT,
  LEAD_LABEL,
  LEAD_TIP,
  aktpClears,
  assessLeadMatch,
  earliestQualifiedLead,
  fireConflict,
  leadDuty,
  tankerAvailableForEte,
  contractCheck,
  isDayOffAt,
  typicalLeadSpeed,
  leadOnSceneNow,
  leadTimingTone,
  LEAD_AMBER_TEXT,
  LEAD_GREEN_TEXT,
  LEAD_UNKNOWN_TEXT,
  VLAT_FS_LINE,
  VLAT_PMS_LINE,
  fmtHM,
  leadNeed,
  leadRole,
  rankLeadAsm,
  type LeadFix,
  type LeadNeed,
} from "./lib/leadAsm";
import { canBeGreen, crewAgeText, maffsQualified, monthDay, phoneDay, POSITIONS, QUAL_CODES, QUAL_KEYS, QUAL_WORDS, STATUS, STATUS_ORDER, supervisionLabel, todayRole, TRAINING_NOTE } from "./lib/crews.mjs";
import { callSignOnDay } from "./lib/crews.mjs";
import { DAY_STATUS, ORGS, SETUPS, automaticShown, compareLeadNumbers, countLead, dayWords, defaultOrg, defaultSeats, disambiguateNames, eachDay, isLeadPage, leadSearchBits, leadShown, monthTitle, openShownPick, orgWord, parseTypedNumber, qualifiedId, seatLabel, seatListName, seatWarning, shownCall, shownChoices, tidyCallSign, trainingFlight } from "./lib/leadPage.mjs";
import { baseEditorMapCenter, baseMapMovedByHand, destroyBaseEditorMap, mountBaseEditorMap, noteBaseEditorTyped, syncBaseEditorMapFromTyped, undoBaseEditorMove } from "./lib/editorMap";
import { loadBaseChoice } from "./lib/baseTypes";
import {
  FLEET_FILTERS,
  KIND_GROUP,
  KIND_LABEL,
  KIND_ORDER,
  classLine,
  filterFleet,
  boardCounts,
  compareIds,
  homeBaseText,
  reconButtonText,
  NO_TRACKING,
  RECON_KEY,
  hasHex,
  isTanker,
  kindOf,
  loadSavedFilter,
  loadWatch,
  saveFilter,
  saveWatch,
} from "./lib/fleetFilter";
import { airportAt } from "./lib/airports";
import { baseCountText, baseTypeTags, destinationBases, eteRefusal, eteRowsFor, finderBases, rankBases, type FinderClass } from "./lib/baseTypes";
import { baseTakes, baseTypes, isFarPlace, seatOnly } from "./lib/place-rules.mjs";
import { aircraftPlace, liveWords, type AircraftPlace } from "./lib/place";
import { createJettisonView, jettisonCardHTML, jettisonNote, jettisonPopupHTML } from "./lib/jettison";
import { legName, loadedBar, makeFile, MAX_FILE_BYTES, readKml, trackTitle, type SavedFile } from "./lib/legFile";
import { createDownloader } from "./lib/legDownload";
import { logGroupHTML, mountImport } from "./lib/baseImport";
import { dayFires, fireBoxHTML, fireLabelHTML, fireLineHTML, fireShapes, shapeTop, type LegFire } from "./lib/fireWorkView";
import {
  buildHistoryLegs,
  dayLabel,
  dayTotalMs,
  durationLabel,
  emptyDayMessage,
  shouldReloadDay,
  legLine,
  localDayKey,
  startZone,
  type HistoryLimits,
  type HistoryPoint,
} from "./lib/historyView";
import { angDiff, brg, distNM, inAlaskaCoords, nearest } from "./lib/geo";
import { matchFires, type FireQuery } from "./lib/fireSearch";
import { tfrHover, tfrPopupHtml, type TfrProps } from "./lib/tfrCard";
import { esc } from "./lib/html";
import { fmtAge, fmtETE, fmtFireDate, parsePos, positionAgeSec, shortIrwin } from "./lib/parse";
import { advanceDwell, positionAgeWithSnapshot, positionIsNewer, positionTimeMs } from "./lib/fireDwell";
import { selfTest } from "./lib/selftest";
import { dropCutoff, fmtClock, solarTimes, untilStr } from "./lib/solar";
import { tzFor } from "./lib/tz";
import { daySummary as historyDaySummary, histItemLine } from "./lib/historyView";
import { chartHeightLabels, chartLines, chartViewBox, createTrackSession, feetLabel, joinTrackLines, markerFacts, segmentStyle, shouldRefreshLeg, takeoffIndex, trackColor, type TrackPoint } from "./lib/trackView";
import { HOUSE_CLOSED, HOUSE_MISSING, HOUSE_OPEN, baseHouseColor, datesNotLoaded, daysOffLabel, dutyStatus, isDayOff, mapClosedNote, mapDatesLabel, mapFirstDayNotes, mapStatus, missingThisYear, staleFirstDaySkips, tankerMapNote, weekdayRowsWords, weekdayWords, yearInZone, type WeekRow } from "./lib/mapdates";
import { cleanDaysOff, daysOffOutsideMap, daysOffToSave, patternDaysOff } from "./lib/daysOff";
import { baseValueText, daysOffConflictText, farJettisonNm, hexForNNumber, JA_MAX, jettisonFarError, kindWord, contractLogText, STATES, type StateContract } from "./lib/roster-rules.mjs";
import { cruiseTas, typicalCruiseKt } from "./lib/cruise";
import { registryFill } from "./lib/registry";
import { keyFor, shapeChoices, shapeKey, svg } from "./lib/silhouettes";
import { suggestError, type SuggestKind } from "./lib/suggest";

const BUNDLED_B = structuredClone(basesJson) as Base[];
const BUNDLED_F = structuredClone(fleetJson) as Tail[];
export const B = basesJson as Base[];
export const F = fleetJson as Tail[];

type AcRec = {
  lat: number | null;
  lon: number | null;
  alt: number | "ground" | null;
  gs: number | null;
  track: number | null;
  vr: number | null;
  /** Feed age of this position, before the server snapshot age is added. */
  seen: number;
  age: number;
  ts: number;
  call: string;
  /** ICAO type from the transponder, such as BE20. Empty when the feed has not sent one. */
  icao: string;
};

type Fire = {
  n: string;
  ac: number | null;
  pc: number | null;
  st: string | null;
  irwin: string | null;
  disc: number | string | null;
  cat: string | null;
  x: Record<string, unknown>;
  la: number;
  lo: number;
};

type Classif = {
  code: "nosig" | "base" | "gndoff" | "fire" | "air" | "lastseen";
  label: string;
  stale?: boolean;
  persisted?: boolean;
  lastSeen?: boolean;
  seenAt?: number;
  seen?: LastSeenRow;
  place?: AircraftPlace<Base>;
  base?: Base;
  fire?: Fire;
  d?: number;
  nb?: { item: Base; d: number } | null;
  nf?: { item: Fire; d: number } | null;
};

type FleetState = { fl: Tail; a: AcRec | null; c: Classif };

type Dest = {
  type: "base" | "fire";
  name: string;
  code?: string;
  d: number;
  la: number;
  lo: number;
  irwin?: string | null;
  onStation?: boolean;
  lowConf: boolean;
  working?: boolean;
  etaMin?: number;
  etaLo?: number;
  etaHi?: number;
  etaClock?: string;
  etaZone?: string;
  score?: number;
  close?: number | null;
  bearOff?: number;
  lim?: number;
  confirmed?: boolean;
};

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error("missing #" + id);
  return el;
}

const zoneMemo = new Map<string, string>();
const placeMemo = new Map<string, AircraftPlace<Base>>();
const sunMemo = new Map<string, ReturnType<typeof solarTimes>>();
let sunMemoAt = 0;
function forgetPlaces() {
  zoneMemo.clear();
  placeMemo.clear();
  sunMemo.clear();
}
function zone(lat: number, lon: number): string {
  const key = lat + "," + lon;
  let tz = zoneMemo.get(key);
  if (!tz) {
    if (zoneMemo.size > 5000) zoneMemo.clear();
    const n = nearest(lat, lon, B, (b) => b.la, (b) => b.lo);
    tz = tzFor(lat, lon, n?.item.c);
    zoneMemo.set(key, tz);
  }
  return tz;
}
function placeOf(lat: number, lon: number): AircraftPlace<Base> {
  const key = lat + "," + lon;
  let place = placeMemo.get(key);
  if (!place) {
    if (placeMemo.size > 2000) placeMemo.clear();
    place = aircraftPlace(lat, lon, B);
    placeMemo.set(key, place);
  }
  return place;
}
function shipZone(lat: number, lon: number): string {
  return placeOf(lat, lon).zone;
}

function mapBits(b: Base) {
  const tz = zone(b.la, b.lo);
  const now = new Date();
  const status = mapStatus(b, now, tz);
  return {
    dates: mapDatesLabel(b, now, tz),
    note: mapClosedNote(b, now, tz),
    closed: status === "closed",
    missing: status === "missing",
    missingText: status === "missing" ? datesNotLoaded(now, tz) : "",
  };
}

function mapInfoHTML(b: Base) {
  const m = mapBits(b);
  const dates = m.dates && m.dates !== m.missingText
    ? `<div class="rt">MAP <b>${esc(m.dates)}</b></div>`
    : "";
  const note = m.missing
    ? `<div class="rt">${esc(m.missingText)}</div>`
    : m.note
      ? `<div class="closednote">${esc(m.note)}</div>`
      : "";
  return dates + note;
}

function mapTag(b: Base) {
  const m = mapBits(b);
  if (m.missing) return `<span class="t missing">${esc(m.missingText)}</span>`;
  return m.closed ? '<span class="t closed">Closed</span>' : "";
}

function tankerMapBits(fl: Tail, a: AcRec | null) {
  let tz: string | undefined;
  if (a && a.lat != null && a.lon != null) tz = shipZone(a.lat, a.lon);
  const now = new Date();
  const d = dutyStatus(fl, now, tz);
  const status = d.contractOnly ? "none" : d.federal;
  return {
    d,
    dates: d.contractOnly ? null : mapDatesLabel(fl, now, tz),
    daysOff: daysOffLabel(fl, now, tz),
    note: d.contractOnly ? (d.dayOff ? "Day off today." : null) : tankerMapNote(fl, now, tz),
    dayOff: d.dayOff,
    offMap: status === "closed",
    missing: status === "missing",
    missingText: status === "missing" ? datesNotLoaded(now, tz) : "",
  };
}

function tankerMapHTML(fl: Tail, a: AcRec | null) {
  const m = tankerMapBits(fl, a);
  const dates = m.dates && m.dates !== m.missingText ? `<div class="rt">MAP <b>${esc(m.dates)}</b></div>` : "";
  const leadPlane = fl.k === "lead" && fl.role !== "hlco";
  const days = leadPlane || !m.daysOff ? "" : m.daysOff === "Days off not entered" ? `<div class="rt">${esc(m.daysOff)}</div>` : `<div class="rt">Days off: ${esc(m.daysOff)}</div>`;
  const note = m.missing && !m.dayOff
    ? `<div class="rt">${esc(m.missingText)}</div>`
    : m.note
      ? `<div class="${m.dayOff ? "dayoffnote" : "closednote"}">${esc(m.note)}</div>`
      : "";
  const contracts = m.d.lines.map((line) => `<div class="rt scline">${esc(line)}</div>`).join("");
  const coming = m.d.upcoming ? `<div class="rt scline">${esc(m.d.upcoming)}</div>` : "";
  return dates + contracts + days + note + coming;
}

function tankerMapTag(fl: Tail, a: AcRec | null) {
  const m = tankerMapBits(fl, a);
  if (m.d.states.length) {
    const first = m.dayOff || fl.ms === "do" ? '<span class="t dayoff">Day off</span>' : !statusBlocksFire(fl) && m.d.federal === "open" ? '<span class="t onmap">On MAP</span>' : "";
    return first + m.d.states.map((s) => `<span class="t contract">${esc(s)} CONTRACT</span>`).join("");
  }
  if (m.dayOff || statusBlocksFire(fl)) return m.dayOff || fl.ms === "do" ? '<span class="t dayoff">Day off</span>' : "";
  if (m.missing) return `<span class="t missing">${esc(m.missingText)}</span>`;
  if (m.offMap) return '<span class="t offmap">Off MAP</span>';
  return "";
}

function statusBlocksFire(fl: Tail): boolean {
  return fl.ms === "mech" || fl.ms === "ua" || fl.ms === "do" || fl.ms === "c";
}

/** Sun times with `pumpkin` set to the drop cutoff the ETE list uses. */
function sunHere(lat: number, lon: number, when?: Date) {
  const sun = solarTimes(lat, lon, when, zone(lat, lon));
  return { ...sun, pumpkin: dropCutoff(sun, inAlaska(lat, lon)) };
}

function sunAt(lat: number, lon: number, when?: Date) {
  if (when) return sunHere(lat, lon, when);
  if (Date.now() - sunMemoAt > 600000) {
    sunMemo.clear();
    sunMemoAt = Date.now();
  }
  const key = lat + "," + lon;
  let sun = sunMemo.get(key);
  if (!sun) {
    sun = sunHere(lat, lon);
    sunMemo.set(key, sun);
  }
  return sun;
}

function clockAt(d: Date | null | undefined, lat: number, lon: number, withZone = false): string {
  return fmtClock(d, zone(lat, lon), withZone);
}

function localClock(ms: number, tz?: string) {
  const zoneName = tz || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Denver";
  return fmtClock(new Date(ms), zoneName, true);
}

function mslText(alt: number) {
  return Math.round(alt).toLocaleString() + " ft MSL";
}

function nowClock(lat: number, lon: number): string {
  return fmtClock(new Date(), zone(lat, lon), true);
}

function runSelfTest() {
  let fails: string[];
  try {
    fails = selfTest(B, F);
  } catch (e) {
    fails = ["self-test crashed: " + (e as Error).message];
  }
  if (!fails.length) {
    console.log("%c✓ ATV data self-test passed", "color:#2E7D4F;font-weight:700");
    return;
  }
  console.error("ATV data self-test FAILED:\n- " + fails.join("\n- "));
  const d = document.createElement("div");
  d.id = "selfTestBanner";
  d.style.cssText =
    "background:#9C1B0F;color:#fff;font:13px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;padding:11px 14px;border-radius:8px;margin:0 0 12px";
  d.innerHTML =
    "<b style=\"letter-spacing:.04em\">⚠ DATA INTEGRITY CHECK FAILED — " +
    fails.length +
    " issue" +
    (fails.length > 1 ? "s" : "") +
    "</b>" +
    '<div style="margin-top:6px;font-family:ui-monospace,Consolas,monospace;font-size:12px;opacity:.95">' +
    fails.map((f) => "• " + esc(f)).join("<br>") +
    "</div>" +
    '<div style="margin-top:7px;font-size:11.5px;opacity:.85">The base/aircraft data may have been altered. Rankings and ETAs below may be wrong. Compare against your last known-good copy before trusting output.</div>';
  document.body.insertBefore(d, document.body.firstChild);
}

const DEST_MAX_NM = 700,
  DEST_MIN_GS = 80;
const ROUTE_FACTOR = 1.15;
const SPD_MIN = 140,
  SPD_MAX = 320;
const APPROACH_SPD = 150;
const CLOSE_LOOKBACK_S = 240;
const CLOSE_MIN_NM = 0.8;
function devLimit(d: number) {
  return d <= 100 ? 22 : d <= 300 ? 12 : 6;
}

type Sample = [number, number, number, number | null, number | null];
let samples: Record<string, Sample[]> = {};
try {
  const s = localStorage.getItem("tb_samples");
  if (s) samples = JSON.parse(s) || {};
} catch {
  /* ignore quota / private mode */
}

function vtrend(a: AcRec, hex: string) {
  if (typeof a.vr === "number") {
    if (a.vr > 250) return 1;
    if (a.vr < -250) return -1;
    return 0;
  }
  const arr = samples[hex] || [];
  if (arr.length < 2) return 0;
  const now = Date.now() / 1000;
  let past: Sample | null = null;
  for (let i = arr.length - 1; i >= 0; i--) {
    if (now - arr[i][0] >= 90) {
      past = arr[i];
      break;
    }
  }
  const cur = arr[arr.length - 1];
  if (!past || past[3] == null || cur[3] == null || past[3] < 0 || cur[3] < 0) return 0;
  const dz = cur[3] - past[3];
  return dz > 400 ? 1 : dz < -400 ? -1 : 0;
}

function closingNM(hex: string, tla: number, tlo: number, curLat: number, curLon: number) {
  const arr = samples[hex] || [];
  if (arr.length < 2) return null;
  const now = Date.now() / 1000;
  let past: Sample | null = null;
  for (let i = arr.length - 1; i >= 0; i--) {
    if (now - arr[i][0] >= 45 && now - arr[i][0] <= CLOSE_LOOKBACK_S) {
      past = arr[i];
      break;
    }
  }
  if (!past) return null;
  return distNM(past[1], past[2], tla, tlo) - distNM(curLat, curLon, tla, tlo);
}

const ONSTA_GS = 215,
  ONSTA_ALT_FT = 9000,
  ONSTA_NM = 8;
function onStation(a: AcRec, hex: string) {
  if (!a || a.lat == null || a.lon == null) return null;
  const nf = fires.length ? nearest(a.lat, a.lon, fires, (f) => f.la, (f) => f.lo) : null;
  if (!nf || nf.d > ONSTA_NM) return null;
  const ft = fireTrack[hex];
  if (ft && ft.fire === nf.item.n && (ft.min >= WORK_FAST_MIN || ft.turn >= WORK_TURN)) return nf;
  const slow = typeof a.gs === "number" && a.gs <= ONSTA_GS;
  const alt = typeof a.alt === "number" ? a.alt : null;
  const low = alt == null ? true : alt <= ONSTA_ALT_FT;
  if (slow && low && nf.d <= ONSTA_NM) return nf;
  return null;
}

function destETA(a: AcRec, fl: Tail, hex: string): Dest | null {
  if (!a || a.lat == null || a.lon == null || a.alt === "ground") return null;
  if (rampParked(a, hex) || kindOf(fl) === "recon") return null;
  if (!placeOf(a.lat, a.lon).region) return null;
  const os = onStation(a, hex);
  if (os)
    return {
      type: "fire",
      name: os.item.n,
      d: os.d,
      la: os.item.la,
      lo: os.item.lo,
      onStation: true,
      irwin: os.item.irwin,
      lowConf: false,
      working: true,
    };
  if (typeof a.track !== "number" || typeof a.gs !== "number" || a.gs < DEST_MIN_GS) return null;
  const vt = vtrend(a, hex);
  const cands: Dest[] = [];
  for (const b of destinationBases(B, fl)) {
    const d = distNM(a.lat, a.lon, b.la, b.lo);
    if (d < 3 || d > DEST_MAX_NM) continue;
    cands.push({ type: "base", name: b.n, code: b.c, d, la: b.la, lo: b.lo, lowConf: false });
  }
  for (const f of fires) {
    const d = distNM(a.lat, a.lon, f.la, f.lo);
    if (d < 3 || d > DEST_MAX_NM) continue;
    cands.push({ type: "fire", name: f.n, d, la: f.la, lo: f.lo, irwin: f.irwin, lowConf: false });
  }
  if (!cands.length) return null;

  let best: Dest | null = null;
  for (const c of cands) {
    const bearOff = angDiff(a.track, brg(a.lat, a.lon, c.la, c.lo));
    const lim = devLimit(c.d);
    if (bearOff > lim * 1.6) continue;
    const close = closingNM(hex, c.la, c.lo, a.lat, a.lon);
    if (c.d > 60 && !(close != null && close >= CLOSE_MIN_NM)) continue;
    let s = 0;
    s += Math.max(0, 1 - bearOff / lim) * 2;
    if (close != null) {
      if (close >= CLOSE_MIN_NM) s += 3;
      else if (close <= -CLOSE_MIN_NM) s -= 4;
    }
    if (c.type === "base") s += vt < 0 ? 1.2 : vt > 0 ? -0.8 : 0;
    if (c.type === "fire") s += vt > 0 ? 1.0 : vt < 0 ? -0.6 : 0;
    s += Math.max(0, 1 - c.d / DEST_MAX_NM) * 0.5;
    const confirmed = close != null && close >= CLOSE_MIN_NM && bearOff <= lim;
    if (!best || s > (best.score || 0))
      best = { ...c, score: s, close, bearOff, lim, confirmed };
  }
  if (!best) return null;

  const routed = best.d * ROUTE_FACTOR;
  let spd = Math.min(SPD_MAX, Math.max(SPD_MIN, a.gs));
  if (best.type === "base" && vt < 0 && best.d < 40) spd = Math.min(spd, APPROACH_SPD);
  const min = (routed / spd) * 60;
  best.etaMin = Math.round(min);
  best.etaLo = Math.max(1, Math.round(min * 0.85));
  best.etaHi = Math.round(min * 1.2);
  best.etaClock = fmtClock(new Date(Date.now() + min * 60000), zone(best.la, best.lo), true);
  best.lowConf = !best.confirmed;
  return best;
}

let mode: "finder" | "fleet" | "tac" | "editor" = "finder";
let boardMode: "finder" | "fleet" | "tac" = "finder";
let rosterAssigns: { cs: string; h: string; r: string; from: string; to: string | null }[] = [];
let askEditor = false;
let editorOk = false;
let editorTokenMem = "";
let editorLockShown = false;
let lastUntrackedHtml = "";
let sugKind: SuggestKind = "broken";
const EDITOR_KEY = "atv_editor";
const EDITOR_TOKEN_KEY = "atv_editor_token";
const EDITOR_LOCK_MSG = "Editor locked, sign in again";
let edKind: "fleet" | "base" | "pilots" = "pilots";
let rosterPilots: { id: string; r?: string; h?: string; aircraftId?: string; leadShow?: string; first?: string; last?: string; org?: string; flyingFor?: string; ms?: string; off?: boolean; q?: Tail["q"]; trainFor?: string; withPilot?: string; leadTrainee?: boolean }[] = [];
let planePageData: { id: string; row: Record<string, unknown>; pilots: typeof rosterPilots; history: { cs: string; from: string; to: string | null; leadShow: string }[]; version: number } | null = null;
let planeHistShown = 5;
let addAsk = false;
let edPlane = false;
let leadMoveAsk: { error: string; yes: string; page: string } | null = null;
let leadAirPick = "";
let planePilotPick = "";
let edQuery = "";
let edKey: string | null = null;
let edNew = false;
let edDraft: Tail | Base | null = null;
let tacScope = "national";
const tacExpanded = new Set<string>();
const tacSeats = new Map<string, boolean>();
let eteOpen = new Set<string>(),
  eteProfile: "fire" | "repo" = "fire";
const leadListOpen = new Set<string>();
const supervisionListOpen = new Set<string>();
let fire: [number, number] | null = null,
  fireName: string | null = null,
  fireRef: { id: string | null; name: string | null; lat: number; lon: number } | null = null,
  cls: FinderClass = "L",
  reqHL = false,
  reqFL = false,
  reqM = false,
  showAll = false;
let fleetFilter: FleetFilter = "all";
let bareListOpen = false;
let bareLegsBound = false;
let customIds = new Set<string>();
let customOpen = false;
let customQuery = "";
let ac: Record<string, AcRec> = {},
  fires: Fire[] = [],
  lastUpdate: number | null = null,
  lastFireUpdate = 0,
  selHex: string | null = null,
  selBase: string | null = null,
  timer: ReturnType<typeof setInterval> | null = null;
let fleetPollMs = 5000;

let returningToSignIn = false;

async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const r = await fetch(input, init);
  if (r.status !== 401) return r;
  let body: unknown = null;
  try {
    body = await r.clone().json();
  } catch {
    body = null;
  }
  if (!isAppSignInRequired(r.status, body)) return r;
  if (!returningToSignIn) {
    returningToSignIn = true;
    const next = location.pathname + location.search + location.hash || "/";
    location.replace(next);
  }
  await new Promise(() => {});
  return r;
}

async function checkEditorSession() {
  if (!editorUnlocked()) return;
  try {
    const r = await apiFetch("/api/suggest", { headers: editorHeaders(), cache: "no-store" });
    if (r.status === 401) lockEditorSession();
  } catch {
    /* a missed check leaves the current editor screen alone */
  }
}

function fleetTick() {
  // Tac Report freezes aircraft at open time so the list can be scrolled.
  if (document.hidden) return;
  if (mode === "editor") {
    checkEditorSession();
    return;
  }
  if (mode === "tac") return;
  refresh(false);
}

function setFleetPollMs(ms: number) {
  if (!Number.isFinite(ms) || ms < 1000 || ms === fleetPollMs) return;
  fleetPollMs = ms;
  if (timer) {
    clearInterval(timer);
    timer = setInterval(fleetTick, fleetPollMs);
  }
}
let acStale = false,
  acSource = "",
  acFeedWarning = "",
  lastRanked: RankedBase[] = [];
let lastFeedMsg = "";

const AT_BASE_NM = 3,
  WORKING_NM = 10,
  STALE_S = 600;
const RAMP_NM = 1.6,
  RAMP_GS = 40,
  RAMP_STALE_S = 180,
  RAMP_STILL_NM = 0.4;

function rampParked(a: AcRec, hex: string) {
  if (a == null || a.lat == null || a.lon == null) return null;
  const nb = nearest(a.lat, a.lon, B, (b) => b.la, (b) => b.lo);
  if (!nb || nb.d > RAMP_NM) return null;
  if (typeof a.gs !== "number" || a.gs <= RAMP_GS) return nb;
  const arr = (hex && samples[hex]) || [];
  if (arr.length >= 2) {
    const now = Date.now() / 1000;
    let past: Sample | null = null;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (now - arr[i][0] >= 45 && now - arr[i][0] <= RAMP_STALE_S) {
        past = arr[i];
        break;
      }
    }
    if (past) {
      const moved = distNM(past[1], past[2], a.lat, a.lon);
      if (moved < RAMP_STILL_NM) return nb;
    }
  }
  return null;
}

const WORK_MIN = 6,
  WORK_FAST_MIN = 3,
  WORK_TURN = 120,
  WORK_GRACE_MS = 120000;
const fireTrack: Record<
  string,
  {
    fire: string;
    min: number;
    turn: number;
    lastTrk: number | null;
    lastNear: number;
    lastPoll: number;
    lastPosTime: number | null;
  }
> = {};

function updateFireDwell() {
  const now = Date.now();
  for (const fl of F) {
    const a = ac[fl.h],
      k = fl.h,
      ft = fireTrack[k];
    if (!a || a.lat == null || a.lon == null || a.alt === "ground" || positionAgeSec(a, now) > STALE_S) {
      if (ft && now - ft.lastNear > WORK_GRACE_MS) delete fireTrack[k];
      continue;
    }
    if (ft && ft.lastPoll === a.ts) continue;
    const posTime = positionTimeMs(now, positionAgeSec(a, now));
    if (ft && ft.lastPosTime != null && !positionIsNewer(ft.lastPosTime, posTime)) {
      // Held position. Leave the last counted position time unchanged.
      ft.lastPoll = a.ts;
      ft.lastNear = now;
      continue;
    }
    if (rampParked(a, k)) {
      if (ft) {
        if (now - ft.lastNear > WORK_GRACE_MS) delete fireTrack[k];
        else ft.lastPoll = a.ts;
      }
      continue;
    }
    const moving = typeof a.gs === "number" ? a.gs >= RAMP_GS : true;
    const nf = fires.length && placeOf(a.lat, a.lon).region ? nearest(a.lat, a.lon, fires, (f) => f.la, (f) => f.lo) : null;
    if (nf && nf.d <= WORKING_NM && moving) {
      if (!ft || ft.fire !== nf.item.n) {
        fireTrack[k] = {
          fire: nf.item.n,
          min: 0,
          turn: 0,
          lastTrk: typeof a.track === "number" ? a.track : null,
          lastNear: now,
          lastPoll: a.ts,
          lastPosTime: posTime,
        };
      } else {
        const next = advanceDwell(
          { min: ft.min, lastPosTime: ft.lastPosTime },
          a.ts,
          positionAgeSec(a, now),
        );
        ft.min = next.min;
        if (typeof a.track === "number" && ft.lastTrk != null)
          ft.turn += Math.min(angDiff(a.track, ft.lastTrk), 40);
        if (typeof a.track === "number") ft.lastTrk = a.track;
        ft.lastNear = now;
        ft.lastPoll = a.ts;
        ft.lastPosTime = next.lastPosTime;
      }
    } else if (ft) {
      if (now - ft.lastNear > WORK_GRACE_MS) delete fireTrack[k];
      else ft.lastPoll = a.ts;
    }
  }
}
function isWorking(k: string) {
  const e = fireTrack[k];
  return !!e && (e.min >= WORK_MIN || (e.min >= WORK_FAST_MIN && e.turn >= WORK_TURN));
}

function classify(a: AcRec | null, hex: string): Classif {
  const c = classifyNear(a, hex);
  if (!a || a.lat == null || a.lon == null || c.code === "base" || c.code === "fire") return c;
  const place = placeOf(a.lat, a.lon);
  c.place = place;
  if (c.nb && !place.near) c.nb = null;
  if (!place.region) c.nf = null;
  if (!place.near) c.label = liveWords(c.code, c.label, !!c.stale, place);
  return c;
}

function classifyNear(a: AcRec | null, hex: string): Classif {
  if (!a || a.lat == null || a.lon == null) return { code: "nosig", label: "No signal" };
  if (a.age > STALE_S) return { code: "nosig", label: "Signal lost " + fmtAge(a.age) + " ago", stale: true };
  if (a.alt === "ground") {
    const nb = nearest(a.lat, a.lon, B, (b) => b.la, (b) => b.lo);
    if (nb && nb.d <= AT_BASE_NM) return { code: "base", label: "At " + nb.item.n, base: nb.item };
    return { code: "gndoff", label: "On ground — off base", nb };
  }
  const rp = rampParked(a, hex);
  if (rp) return { code: "base", label: "At " + rp.item.n + " (on ramp)", base: rp.item };
  if (fires.length) {
    const nf = nearest(a.lat, a.lon, fires, (f) => f.la, (f) => f.lo);
    if (nf && nf.d <= WORKING_NM && hex && isWorking(hex))
      return { code: "fire", label: "Working " + fireTrack[hex].fire, fire: nf.item, d: nf.d };
    const nb = nearest(a.lat, a.lon, B, (b) => b.la, (b) => b.lo);
    return { code: "air", label: "Airborne", nf, nb };
  }
  const nb = nearest(a.lat, a.lon, B, (b) => b.la, (b) => b.lo);
  return { code: "air", label: "Airborne", nb };
}

const ICAO_KEY = "atv_icao";
let icaoSeen: Record<string, string> = {};
try {
  const saved = localStorage.getItem(ICAO_KEY);
  if (saved) icaoSeen = JSON.parse(saved) || {};
} catch {
  /* ignore */
}
function rememberIcao(hex: string, code: string): string {
  const next = code.trim().toUpperCase();
  if (!hex) return "";
  if (!next) return icaoSeen[hex] || "";
  if (icaoSeen[hex] === next) return next;
  icaoSeen[hex] = next;
  try {
    localStorage.setItem(ICAO_KEY, JSON.stringify(icaoSeen));
  } catch {
    /* ignore */
  }
  return next;
}

function rosterHexQuery(): string {
  const hexes = [
    ...new Set(
      F.map((f) => (f.h || "").trim().toLowerCase()).filter((h) => /^[0-9a-f]{6}$/.test(h)),
    ),
  ];
  return hexes.length ? "?hexes=" + encodeURIComponent(hexes.join(",")) : "";
}

function editorHeaders(): Record<string, string> {
  const token = storedEditorToken();
  if (!editorUnlocked() || !token) return {};
  return { "X-Editor-Token": token };
}

function renderTrackWarn() {
  const track = $("trackWarn");
  if (!track) return;
  const lock = editorLockShown
    ? `<div class="stalewarn" id="editorLockNote">${EDITOR_LOCK_MSG} <button type="button" id="editorLockDismiss">Dismiss</button></div>`
    : "";
  track.innerHTML = lock + lastUntrackedHtml;
  const dismiss = document.getElementById("editorLockDismiss");
  if (dismiss) {
    dismiss.onclick = () => {
      editorLockShown = false;
      renderTrackWarn();
    };
  }
}

function lockEditorSession() {
  editorOk = false;
  editorTokenMem = "";
  editorLockShown = true;
  try {
    sessionStorage.removeItem(EDITOR_KEY);
    sessionStorage.removeItem(EDITOR_TOKEN_KEY);
    sessionStorage.removeItem("atv_editor_pass");
  } catch {
    /* the lock still applies for this view */
  }
  renderTrackWarn();
  if (mode === "editor") showEditorGate();
}

function trackingWarning(reason: string | undefined, count: number): string {
  if (!reason || !count) return "";
  if (reason === "cap")
    return `<div class="stalewarn">${count} Editor aircraft ${count === 1 ? "is" : "are"} not tracked because the extra-aircraft limit is full.</div>`;
  return `<div class="stalewarn">${count} Editor aircraft ${count === 1 ? "is" : "are"} not tracked because the editor password was missing or not accepted.</div>`;
}

async function pollAircraft() {
  try {
    const c = new AbortController();
    const to = setTimeout(() => c.abort(), 12000);
    const r = await apiFetch("/api/aircraft", {
      cache: "no-store",
      signal: c.signal,
      headers: editorHeaders(),
    }).finally(() => clearTimeout(to));
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if (!j || !Array.isArray(j.ac)) throw new Error("bad payload");
    if (j.editorLocked) lockEditorSession();
    const now = Date.now();
    const ageSec = typeof j.ageSec === "number" ? j.ageSec : 0;
    for (const rec of j.ac || []) {
      const h = (rec.hex || "").toLowerCase();
      const seen = rec.seen_pos != null ? rec.seen_pos : rec.seen ?? 0;
      ac[h] = {
        lat: rec.lat ?? null,
        lon: rec.lon ?? null,
        alt: rec.alt_baro != null ? rec.alt_baro : null,
        gs: rec.gs ?? null,
        track: rec.track ?? null,
        vr: rec.baro_rate != null ? rec.baro_rate : rec.geom_rate != null ? rec.geom_rate : null,
        seen,
        age: positionAgeWithSnapshot(seen, ageSec),
        ts: now,
        call: (rec.flight || "").trim(),
        icao: rememberIcao(h, typeof rec.t === "string" ? rec.t : ""),
      };
      recSample(h, ac[h]);
    }
    // Missing hexes keep their last sample (age + ts). Current age is
    // positionAgeSec at display time — do not accumulate here or each poll
    // compounds and "6 min" becomes "6 h".
    lastUpdate = j.stale ? now - ageSec * 1000 : now;
    acStale = !!j.stale;
    acSource = (typeof j.feed === "string" && j.feed) || j.source || "";
    acFeedWarning = typeof j.feedWarning === "string" ? j.feedWarning : "";
    if (typeof j.pollMs === "number") setFleetPollMs(j.pollMs);
    return {
      ok: true,
      stale: !!j.stale,
      count: (j.ac || []).length,
      ageSec,
      live: !!j.live,
      untrackedReason: typeof j.untrackedReason === "string" ? j.untrackedReason : "",
      untrackedCount: typeof j.untrackedCount === "number" ? j.untrackedCount : 0,
      feedWarning: acFeedWarning,
    };
  } catch {
    return { ok: false, stale: acStale, count: 0, live: false, untrackedReason: "", untrackedCount: 0, feedWarning: acFeedWarning };
  }
}

async function pollFires() {
  try {
    const c = new AbortController();
    const to = setTimeout(() => c.abort(), 18000);
    const r = await apiFetch("/api/fires", { cache: "no-store", signal: c.signal }).finally(() =>
      clearTimeout(to),
    );
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if (!j.features) throw new Error("no features");
    fires = j.features
      .filter((f: { geometry?: { x: number; y: number } }) => f.geometry)
      .map((f: { attributes?: Record<string, unknown>; geometry: { x: number; y: number } }) => {
        const at = f.attributes || {};
        const pick = (...keys: string[]) => {
          for (const k of keys) {
            if (at[k] != null) return at[k];
          }
          return null;
        };
        return {
          n: (pick("IncidentName", "poly_IncidentName") as string) || "Unnamed",
          ac: pick("IncidentSize", "attr_IncidentSize") as number | null,
          pc: pick("PercentContained", "attr_PercentContained") as number | null,
          st: pick("POOState", "attr_POOState") as string | null,
          irwin: pick("IrwinID", "IrwinId", "attr_IrwinID") as string | null,
          disc: pick("FireDiscoveryDateTime", "attr_FireDiscoveryDateTime") as number | string | null,
          cat: pick("IncidentTypeCategory", "attr_IncidentTypeCategory") as string | null,
          x: at,
          la: f.geometry.y,
          lo: f.geometry.x,
        } satisfies Fire;
      });
    lastFireUpdate = Date.now();
    return { ok: true, stale: !!j.stale, count: fires.length };
  } catch {
    return { ok: false, stale: false, count: fires.length };
  }
}

async function refresh(withLastSeen = true) {
  const errEl = $("fleetErr");
  // Not awaited: live positions never wait for the last seen list.
  if (withLastSeen) void lastSeenLoader.load(true);
  const needFires = Date.now() - lastFireUpdate > 5 * 60 * 1000;
  const [a, f] = await Promise.all([
    pollAircraft(),
    needFires ? pollFires() : Promise.resolve({ ok: true, stale: false, count: fires.length }),
  ]);
  updateFireDwell();
  let msg = "";
  if (!a.ok && !lastUpdate)
    msg += a.live
      ? '<div class="err">Aircraft feed unreachable (airplanes.live, then adsb.fi / adsb.lol). Rankings still work. Try Refresh.</div>'
      : '<div class="err">Aircraft feed unreachable (adsb.fi / adsb.lol via this app’s proxy). Rankings still work. Try Refresh; if it stays down, ADS-B public APIs may be rate-limiting.</div>';
  else if (!a.ok && lastUpdate)
    msg +=
      `<div class="stalewarn">Aircraft feed missed this poll — holding last positions from ${localClock(lastUpdate)}. Board will recover on the next good cycle.</div>`;
  else if (a.ok && a.stale)
    msg +=
      `<div class="stalewarn">ADS-B providers are failing; showing last good snapshot${acSource ? " from " + esc(acSource) : ""} (${fmtAge(a.ageSec)} old). Treat positions as delayed.</div>`;
  lastUntrackedHtml = a.ok ? trackingWarning(a.untrackedReason, a.untrackedCount) : "";
  renderTrackWarn();
  if (!f.ok && !fires.length)
    msg +=
      '<div class="err">NIFC fire feed unreachable — fire attachment can’t be inferred until it loads. Base ranking from a pasted coordinate still works.</div>';
  else if (!f.ok)
    msg +=
      '<div class="stalewarn">NIFC fire feed missed this refresh — holding the last incident list. New starts will not appear until it recovers.</div>';
  lastFeedMsg = msg;
  errEl.innerHTML = msg;
  render();
}

let map: L.Map | null = null,
  gBases: L.LayerGroup | null = null,
  gFires: L.LayerGroup | null = null,
  gAc: L.LayerGroup | null = null,
  gHl: L.LayerGroup | null = null,
  gPos: L.LayerGroup | null = null,
  gHist: L.LayerGroup | null = null,
  mapReady = false;
const trackSession = createTrackSession();
let trackMarker: L.CircleMarker | null = null;
let trackPoints: TrackPoint[] = [];
let trackMeta: Record<string, unknown> | null = null;
let trackTimer: ReturnType<typeof setInterval> | null = null;
let trackOwner: { hex: string; id: string; title: string } | null = null;
let chartDrawing = false;

type BoundKind = "gacc" | "dispatch";
const BOUND_STYLE: Record<BoundKind, L.PathOptions> = {
  gacc: { color: "#16232E", weight: 3.5, opacity: 1, fillColor: "#20558A", fillOpacity: 0.22, bubblingMouseEvents: true },
  dispatch: { color: "#1A6FDB", weight: 2.5, opacity: 1, fillColor: "#7EB6E8", fillOpacity: 0.14, bubblingMouseEvents: true },
};
const boundsReady: Record<BoundKind, boolean> = { gacc: false, dispatch: false };
const boundsNote: Record<BoundKind, string> = { gacc: "", dispatch: "" };
let tfrNote = "";
let tfrTimer = 0;
let solarNote = "";
let solarTimer = 0;
let tzNote = "";
let tzReady = false;

const TZ_STYLE: Record<string, L.PathOptions> = {
  ET: { color: "#1F4B7A", weight: 2.2, opacity: 1, fillColor: "#5B8FC7", fillOpacity: 0.12 },
  CT: { color: "#2F6B3A", weight: 2.2, opacity: 1, fillColor: "#6FAF7A", fillOpacity: 0.12 },
  MT: { color: "#8A5A1A", weight: 2.2, opacity: 1, fillColor: "#C49A5A", fillOpacity: 0.12 },
  AZ: { color: "#A13B2A", weight: 2.2, opacity: 1, fillColor: "#D9897A", fillOpacity: 0.14 },
  PT: { color: "#4A3A7A", weight: 2.2, opacity: 1, fillColor: "#9A8AC4", fillOpacity: 0.12 },
  AKT: { color: "#1A6A6A", weight: 2.2, opacity: 1, fillColor: "#5AA8A8", fillOpacity: 0.14 },
  HT: { color: "#6A1A5A", weight: 2.2, opacity: 1, fillColor: "#C47AAA", fillOpacity: 0.14 },
};

function boundLabel(kind: BoundKind, props: Record<string, unknown> | null | undefined): string {
  const p = props || {};
  if (kind === "gacc") return String(p.GACCName || p.GACCAbbreviation || "GACC");
  const id = p.DispUnitID ? " (" + String(p.DispUnitID) + ")" : "";
  return String(p.DispName || "Dispatch") + id;
}

function boundLayer(kind: BoundKind, pane: string): L.GeoJSON {
  return L.geoJSON(undefined, {
    pane,
    style: () => BOUND_STYLE[kind],
    onEachFeature(feature, layer) {
      layer.bindTooltip(esc(boundLabel(kind, feature.properties as Record<string, unknown>)), { sticky: true });
    },
  });
}

function appendBoundsNote() {
  const el = document.getElementById("mapnote");
  if (!el) return;
  const text = [boundsNote.gacc, boundsNote.dispatch, tfrNote, solarNote, tzNote].filter(Boolean).join(" ");
  let span = el.querySelector(".boundswarn");
  if (!text) {
    span?.remove();
    return;
  }
  if (!span) {
    el.insertAdjacentHTML("beforeend", ` <span class="boundswarn"></span>`);
    span = el.querySelector(".boundswarn");
  }
  if (span) span.textContent = text;
}

function paintSolarOverlay(layer: L.GeoJSON) {
  const fc = terminatorCollection(new Date());
  layer.clearLayers();
  layer.addData(fc);
  solarNote = "light = after sunset · dark = after pumpkin. Alaska: drops end at civil twilight, see the fire. Terrain isn't counted.";
  appendBoundsNote();
}

function loadTimezones(layer: L.GeoJSON) {
  if (tzReady) return;
  try {
    layer.clearLayers();
    layer.addData(usTimezonesJson as GeoJSON.FeatureCollection);
    tzReady = true;
    tzNote = "";
  } catch {
    tzNote = "Time zones did not load.";
  }
  appendBoundsNote();
}

async function loadTfrs(layer: L.GeoJSON) {
  if (!layer.getLayers().length) {
    tfrNote = "Loading TFRs…";
    appendBoundsNote();
  }
  try {
    const r = await apiFetch("/api/tfrs", { cache: "no-store" });
    const j = (await r.json()) as {
      ok?: boolean;
      features?: GeoJSON.Feature[];
      unshaped?: number;
      error?: string;
    };
    if (!r.ok || !j.ok) throw new Error(j.error || "no features");
    layer.clearLayers();
    layer.addData({ type: "FeatureCollection", features: j.features || [] } as GeoJSON.FeatureCollection);
    const left = Number(j.unshaped) || 0;
    tfrNote = left
      ? `${left} TFR${left === 1 ? "" : "s"} ha${left === 1 ? "s" : "ve"} no published shape and ${left === 1 ? "is" : "are"} not on the map.`
      : "";
  } catch {
    tfrNote = "TFRs did not load.";
  }
  appendBoundsNote();
}

async function loadBounds(kind: BoundKind, layer: L.GeoJSON) {
  if (boundsReady[kind]) return;
  try {
    const r = await apiFetch("/api/bounds/" + kind, { cache: "no-store" });
    const j = (await r.json()) as { ok?: boolean; features?: GeoJSON.Feature[]; error?: string };
    if (!r.ok || !j.ok || !j.features?.length) throw new Error(j.error || "no features");
    layer.clearLayers();
    layer.addData({ type: "FeatureCollection", features: j.features } as GeoJSON.FeatureCollection);
    boundsReady[kind] = true;
    boundsNote[kind] = "";
  } catch {
    boundsNote[kind] = kind === "gacc" ? "GACC boundaries did not load." : "Dispatch boundaries did not load.";
  }
  appendBoundsNote();
}

const MAP_FULL_IN = "Make map full screen";
const MAP_FULL_OUT = "Back to normal size";
let mapFullOn = false;
let mapFullFallback = false;
let mapFullScroll = 0;
let mapFullPushed = false;
let mapFullIgnorePop = false;
let mapFullLeaving = false;
let mapFullGen = 0;
let mapFullDragWas = true;

function mapFullLabel(on: boolean) {
  return on ? MAP_FULL_OUT : MAP_FULL_IN;
}

function paintMapFullButton() {
  const btn = document.getElementById("mapFull");
  if (!btn) return;
  const on = mapIsFullscreen();
  btn.setAttribute("aria-label", mapFullLabel(on));
  btn.setAttribute("title", mapFullLabel(on));
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.innerHTML = on
    ? `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" fill="none" stroke="#16232E" stroke-width="2" stroke-linecap="round"/></svg>`
    : `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="#16232E" stroke-width="2" stroke-linecap="round"/></svg>`;
}

function mapIsFullscreen() {
  const el = document.getElementById("mapEl");
  return mapFullFallback || document.fullscreenElement === el;
}

function redrawMapFull() {
  if (!map) return;
  const apply = () => {
    if (!map) return;
    const center = map.getCenter();
    const zoom = map.getZoom();
    map.invalidateSize({ animate: false, pan: false });
    map.setView(center, zoom, { animate: false });
  };
  apply();
  window.requestAnimationFrame(apply);
  window.setTimeout(apply, 80);
}

function restorePageScroll(scroll: number) {
  const apply = () => window.scrollTo(0, scroll);
  apply();
  window.requestAnimationFrame(() => {
    apply();
    window.requestAnimationFrame(apply);
  });
  window.setTimeout(apply, 40);
  window.setTimeout(apply, 180);
}

function pushMapFullHistory() {
  if (mapFullPushed) return;
  history.pushState({ mapFull: true }, "");
  mapFullPushed = true;
}

function showMapFallback() {
  mapFullFallback = true;
  document.body.classList.add("mapfill");
  paintMapFullButton();
  redrawMapFull();
}

function enterMapFullscreen() {
  const el = document.getElementById("mapEl");
  if (!el || !map || mapFullOn || mapFullLeaving) return;
  const gen = ++mapFullGen;
  mapFullScroll = window.scrollY || document.documentElement.scrollTop || 0;
  mapFullOn = true;
  mapFullDragWas = map.dragging.enabled();
  map.dragging.enable();
  pushMapFullHistory();
  const request = el.requestFullscreen?.bind(el);
  const native = !!request && document.fullscreenEnabled !== false;
  if (!native) {
    showMapFallback();
    return;
  }
  Promise.resolve(request()).then(() => {
    if (gen !== mapFullGen || !mapFullOn) {
      if (document.fullscreenElement === el) void document.exitFullscreen();
      return;
    }
    if (document.fullscreenElement !== el) {
      showMapFallback();
      return;
    }
    mapFullFallback = false;
    paintMapFullButton();
    redrawMapFull();
  }).catch(() => {
    if (gen !== mapFullGen || !mapFullOn) return;
    showMapFallback();
  });
}

function leaveMapFullscreen(fromPop = false) {
  if (mapFullLeaving) return;
  if (!mapFullOn && !mapIsFullscreen() && !document.body.classList.contains("mapfill")) {
    paintMapFullButton();
    return;
  }
  mapFullLeaving = true;
  mapFullGen += 1;
  const scroll = mapFullScroll;
  const finish = () => {
    mapFullOn = false;
    mapFullFallback = false;
    document.body.classList.remove("mapfill");
    if (map && !mapFullDragWas) map.dragging.disable();
    paintMapFullButton();
    redrawMapFull();
    restorePageScroll(scroll);
    writeURL();
    mapFullLeaving = false;
  };
  if (document.fullscreenElement) {
    void document.exitFullscreen().then(finish).catch(finish);
  } else finish();
  if (!fromPop && mapFullPushed) {
    mapFullPushed = false;
    mapFullIgnorePop = true;
    history.back();
  } else mapFullPushed = false;
}

function toggleMapFullscreen() {
  if (mapIsFullscreen() || mapFullOn) leaveMapFullscreen();
  else enterMapFullscreen();
}

function addMapFullscreen(target: L.Map) {
  const control = new L.Control({ position: "topright" });
  control.onAdd = () => {
    const btn = L.DomUtil.create("button", "mapfull") as HTMLButtonElement;
    btn.type = "button";
    btn.id = "mapFull";
    L.DomEvent.disableClickPropagation(btn);
    L.DomEvent.disableScrollPropagation(btn);
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      toggleMapFullscreen();
    });
    window.setTimeout(() => paintMapFullButton(), 0);
    return btn;
  };
  control.addTo(target);
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && mapFullOn && !mapFullFallback) leaveMapFullscreen();
    else paintMapFullButton();
    if (mapFullOn && !mapFullLeaving) redrawMapFull();
  });
  window.addEventListener("popstate", () => {
    if (mapFullIgnorePop) {
      mapFullIgnorePop = false;
      return;
    }
    if (mapFullOn || mapIsFullscreen()) leaveMapFullscreen(true);
  });
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (mapFullFallback || (mapFullOn && !document.fullscreenElement)) leaveMapFullscreen();
  });
  const redrawIfFull = () => {
    if (mapFullOn && !mapFullLeaving) redrawMapFull();
  };
  window.addEventListener("orientationchange", redrawIfFull);
  window.visualViewport?.addEventListener("resize", redrawIfFull);
}

function initMap() {
  const el = $("mapEl");
  try {
    map = L.map("mapEl", { worldCopyJump: true, zoomSnap: 0.5 }).setView([39.5, -98.5], 4);
  } catch {
    el.innerHTML =
      '<div class="empty">Basemap library couldn’t load. Rankings, lists, and coordinate entry below still work.</div>';
    return;
  }
  const topo = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 18, attribution: "Esri, USGS" },
  );
  const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap contributors",
  });
  const sat = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 18, attribution: "Esri, Maxar" },
  );
  topo.addTo(map);
  map.createPane("solarPane");
  map.createPane("tzPane");
  map.createPane("gaccPane");
  map.createPane("dispPane");
  map.createPane("tfrPane");
  const solarPane = map.getPane("solarPane");
  const tzPane = map.getPane("tzPane");
  const gaccPane = map.getPane("gaccPane");
  const dispPane = map.getPane("dispPane");
  const tfrPane = map.getPane("tfrPane");
  if (solarPane) solarPane.style.zIndex = "320";
  if (tzPane) tzPane.style.zIndex = "330";
  if (dispPane) dispPane.style.zIndex = "340";
  if (gaccPane) gaccPane.style.zIndex = "360";
  if (tfrPane) tfrPane.style.zIndex = "380";
  const gaccLayer = boundLayer("gacc", "gaccPane");
  const dispLayer = boundLayer("dispatch", "dispPane");
  const solarLayer = L.geoJSON(undefined, {
    pane: "solarPane",
    style(feature) {
      const kind = String(feature?.properties?.kind || "");
      if (kind === "afterSunset") return { color: "#000000", weight: 0, opacity: 0, fillColor: "#2A2A2A", fillOpacity: 0.18, interactive: false };
      if (kind === "afterPumpkin") return { color: "#000000", weight: 0, opacity: 0, fillColor: "#101010", fillOpacity: 0.32, interactive: false };
      if (kind === "sunset") return { color: "#6E6E6E", weight: 2, opacity: 0.9, fillOpacity: 0, interactive: false };
      if (kind === "pumpkin") return { color: "#1A1A1A", weight: 2.5, opacity: 0.95, fillOpacity: 0, interactive: false };
      return { color: "#666", weight: 1, fillOpacity: 0, interactive: false };
    },
  });
  const tzLayer = L.geoJSON(undefined, {
    pane: "tzPane",
    style(feature) {
      const abbr = String((feature?.properties as { abbr?: string } | null)?.abbr || "");
      return TZ_STYLE[abbr] || { color: "#445566", weight: 2, opacity: 1, fillColor: "#8899AA", fillOpacity: 0.1 };
    },
    onEachFeature(feature, layer) {
      const p = (feature.properties || {}) as { name?: string; abbr?: string; tz?: string };
      const label = [p.name, p.abbr].filter(Boolean).join(" · ") || p.tz || "Time zone";
      layer.bindTooltip(esc(label), { sticky: true });
    },
  });
  const tfrLayer = L.geoJSON(undefined, {
    pane: "tfrPane",
    style: () => ({ color: "#6B2D8B", weight: 2.5, opacity: 1, fillColor: "#C9A0DC", fillOpacity: 0.22 }),
    onEachFeature(feature, layer) {
      const props = (feature.properties || {}) as TfrProps;
      layer.bindTooltip(esc(tfrHover(props)), { sticky: true });
      layer.on("click", (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        if (!map) return;
        L.popup({ className: "firepop", maxWidth: popupMaxWidth(320), autoPan: false })
          .setLatLng(e.latlng)
          .setContent(tfrPopupHtml(props))
          .openOn(map);
      });
    },
  });
  const seatLayer = L.layerGroup();
  if (showSeats) seatLayer.addTo(map);
  const setSeats = (on: boolean) => {
    showSeats = on;
    try {
      localStorage.setItem(SEAT_LAYER_KEY, on ? "1" : "0");
    } catch {
      /* remembered for this visit only */
    }
    drawMap(null);
  };
  L.control.layers(
    { Terrain: topo, Streets: osm, Satellite: sat },
    {
      "Sunset / pumpkin": solarLayer,
      "Time zones": tzLayer,
      "GACC areas": gaccLayer,
      "Dispatch areas": dispLayer,
      TFRs: tfrLayer,
      "SEAT bases": seatLayer,
    },
    { position: "topright" },
  ).addTo(map);
  addMapFullscreen(map);
  map.on("overlayadd", (e: L.LayersControlEvent) => {
    if (e.layer === seatLayer) setSeats(true);
    if (e.layer === gaccLayer) void loadBounds("gacc", gaccLayer);
    if (e.layer === dispLayer) void loadBounds("dispatch", dispLayer);
    if (e.layer === tzLayer) loadTimezones(tzLayer);
    if (e.layer === solarLayer) {
      paintSolarOverlay(solarLayer);
      window.clearInterval(solarTimer);
      solarTimer = window.setInterval(() => {
        if (map && map.hasLayer(solarLayer)) paintSolarOverlay(solarLayer);
      }, 60 * 1000);
    }
    if (e.layer === tfrLayer) {
      void loadTfrs(tfrLayer);
      window.clearInterval(tfrTimer);
      tfrTimer = window.setInterval(() => {
        if (map && map.hasLayer(tfrLayer)) void loadTfrs(tfrLayer);
      }, 10 * 60 * 1000);
    }
  });
  map.on("overlayremove", (e: L.LayersControlEvent) => {
    if (e.layer === seatLayer) setSeats(false);
    if (e.layer === tfrLayer) window.clearInterval(tfrTimer);
    if (e.layer === solarLayer) {
      window.clearInterval(solarTimer);
      solarNote = "";
      appendBoundsNote();
    }
    if (e.layer === tzLayer) {
      tzNote = "";
      appendBoundsNote();
    }
  });
  gFires = L.layerGroup().addTo(map);
  gHl = L.layerGroup().addTo(map);
  gBases = L.layerGroup().addTo(map);
  gAc = L.layerGroup().addTo(map);
  gPos = L.layerGroup().addTo(map);
  gHist = L.layerGroup().addTo(map);
  gJett = L.layerGroup().addTo(map);
  map.getContainer().addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("[data-jettcopy]") as HTMLElement | null;
    if (!btn) return;
    const text = btn.dataset.jettcopy || "";
    navigator.clipboard?.writeText(text).then(() => (btn.textContent = "Copied"), () => window.prompt("Copy this:", text));
    if (!navigator.clipboard) window.prompt("Copy this:", text);
  });
  map.on("popupopen", (e: L.PopupEvent) => {
    window.clearTimeout(popupFitTimer);
    openMapPopup = e.popup;
    growMapForPopup(e.popup);
    wireFirePopupActions(e.popup);
  });
  map.on("popupclose", () => {
    openMapPopup = null;
    window.clearTimeout(popupFitTimer);
    popupFitTimer = window.setTimeout(restoreMapAfterPopup, 260);
  });
  map.on("click", (e: L.LeafletMouseEvent) => {
    if (mode !== "finder") return;
    fire = [+e.latlng.lat.toFixed(4), +e.latlng.lng.toFixed(4)];
    fireName = null;
    fireRef = null;
    ($("pos") as HTMLInputElement).value = fire[0] + ", " + fire[1];
    render();
  });
  map.on("moveend", updateFireLabels);
  map.getContainer().addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("[data-rankfire]") as HTMLElement | null;
    if (!btn) return;
    const fr = fires.find((f) => fireKey(f) === btn.dataset.rankfire);
    if (!fr) return;
    mode = "finder";
    setModeUI();
    fire = [+fr.la.toFixed(4), +fr.lo.toFixed(4)];
    fireName = fr.n;
    fireRef = { id: fr.irwin || fireKey(fr), name: fr.n, lat: fr.la, lon: fr.lo };
    ($("pos") as HTMLInputElement).value = fire[0] + ", " + fire[1];
    fillFireQuery(fr.n);
    render();
    openFirePopup(fr);
  });
  mapReady = true;
}

const SEAT_LAYER_KEY = "atv_seat_bases";
let showSeats = true;
try {
  showSeats = localStorage.getItem(SEAT_LAYER_KEY) !== "0";
} catch {
  /* on by default */
}
let gJett: L.LayerGroup | null = null;
const jettison = createJettisonView({
  draw(b, points) {
    if (!gJett) return;
    for (const p of points) {
      L.polyline([[b.la, b.lo], [p.la, p.lo]], { color: "#B0127A", weight: 2, interactive: false }).addTo(gJett);
      L.marker([(b.la + p.la) / 2, (b.lo + p.lo) / 2], { interactive: false, keyboard: false, icon: L.divIcon({ className: "jettmid", iconSize: [0, 0], html: `<span>${esc(p.leg)}</span>` }) }).addTo(gJett);
      const m = L.marker([p.la, p.lo], {
        zIndexOffset: 1000,
        title: p.label,
        icon: L.divIcon({ className: "jettmark", iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -10], html: `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 1 L23 12 L12 23 L1 12 Z" fill="#B0127A" stroke="#fff" stroke-width="2.5"/><path d="M12 7 V14 M12 16.5 V18" stroke="#fff" stroke-width="2.5"/></svg><span>${esc(p.label)}</span>` }),
      }).bindPopup(jettisonPopupHTML(b, p), { className: "firepop", maxWidth: popupMaxWidth(260), autoPanPaddingTopLeft: [50, 60], autoPanPaddingBottomRight: [20, 20] });
      m.addTo(gJett);
    }
    const note = $("jettNote");
    note.textContent = jettisonNote(b);
    note.hidden = false;
  },
  clear() {
    gJett?.clearLayers();
    $("jettNote").hidden = true;
  },
  fit(bounds) {
    if (!map) return;
    map.invalidateSize({ animate: false, pan: false });
    map.fitBounds(L.latLngBounds(bounds), { paddingTopLeft: [40, 50], paddingBottomRight: [110, 50], maxZoom: 13, animate: false });
  },
});

function fireXIcon() {
  return L.divIcon({
    className: "",
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<svg class="acic" viewBox="0 0 26 26" width="26" height="26">
     <circle cx="13" cy="13" r="11" fill="none" stroke="#DD4A26" stroke-width="1.6" opacity=".6"/>
     <path d="M7,7 L19,19 M7,19 L19,7" stroke="#DD4A26" stroke-width="3" stroke-linecap="round"/></svg>`,
  });
}
function tankerNumIcon(id: string, stack: number) {
  return L.divIcon({
    className: "tnlbl",
    iconSize: [52, 14],
    iconAnchor: [-6, 7 - stack * 13],
    html: `<span>${esc(id)}</span>`,
  });
}
function houseLegend(color: string): string {
  return `<svg class="houseleg" viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M9 1.2 L16.2 8.2 V16.6 H11.2 V10.4 H6.8 V16.6 H1.8 V8.2 Z" fill="${color}"/></svg>`;
}

function baseHouseIcon(open: boolean | null, selected: boolean, faded: boolean, missing = false, small = false, off = false) {
  const fill = baseHouseColor(open, missing);
  const size = small ? 12 : 18;
  const label = (missing ? "Dates not loaded" : open === true ? "Open base" : open === false ? "Closed base" : "No MAP dates") + (off ? ", Unavailable" : "");
  return L.divIcon({
    className: "basehouse",
    iconSize: [size, size],
    iconAnchor: [size / 2, size - 1],
    html: `<svg viewBox="0 0 18 18" width="${size}" height="${size}" style="opacity:${faded ? 0.4 : 1}" aria-label="${label}"><path d="M9 1.2 L16.2 8.2 V16.6 H11.2 V10.4 H6.8 V16.6 H1.8 V8.2 Z" fill="${fill}" stroke="${selected ? "#16232E" : "#fff"}" stroke-width="${selected ? 1.8 : 1.1}" stroke-linejoin="round"/></svg>${off ? '<i class="offmark" aria-hidden="true"></i>' : ""}`,
  });
}

function acIcon(col: string, rot: number, sel: boolean, stale: boolean | "dim", type: string, icao = "", sil = "", floats = false, off = false) {
  const size = 36;
  const op = stale === "dim" ? 0.7 : stale ? 0.45 : 1;
  const body = svg(shapeKey(type, icao, sil, floats), { color: col, heading: rot, size });
  return L.divIcon({
    className: "acsil",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div class="acil" style="opacity:${op};width:${size}px;height:${size}px">${body}${sel ? '<span class="acsel"></span>' : ""}${off ? '<i class="offmark" aria-hidden="true"></i>' : ""}</div>`,
  });
}

const FIRE_LABEL_MAX = 15;
/** Tac base codes (MCC and the rest) appear once the map is close enough to read them. */
const BASE_CODE_ZOOM = 6;
let gFireLbl: L.LayerGroup | null = null;
let gBaseLbl: L.LayerGroup | null = null;
function updateFireLabels() {
  if (!mapReady || !map) return;
  if (!gFireLbl) gFireLbl = L.layerGroup().addTo(map);
  gFireLbl.clearLayers();
  const bb = map.getBounds();
  const vis = fires.filter((fr) => bb.contains([fr.la, fr.lo]));
  if (vis.length && vis.length <= FIRE_LABEL_MAX) {
    for (const fr of vis) {
      L.marker([fr.la, fr.lo], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: "firelbl", iconSize: [0, 0], html: `<span>${esc(fr.n)}</span>` }),
      }).addTo(gFireLbl);
    }
  }
  updateBaseLabels();
}
function updateBaseLabels() {
  if (!mapReady || !map) return;
  if (!gBaseLbl) gBaseLbl = L.layerGroup().addTo(map);
  gBaseLbl.clearLayers();
  if (mode !== "tac") return;
  const z = map.getZoom();
  for (const b of B) {
    if (!Number.isFinite(b.la) || !Number.isFinite(b.lo)) continue;
    const inScope = tacScope === "national" || b.g === tacScope;
    if (!inScope) continue;
    if (!showSeats && seatOnly(b) && selBase !== b.c) continue;
    if (z < BASE_CODE_ZOOM && selBase !== b.c) continue;
    L.marker([b.la, b.lo], {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: "baselbl", iconSize: [0, 0], html: `<span>${esc(b.c)}</span>` }),
    }).addTo(gBaseLbl);
  }
}
function fireKey(fr: Fire) {
  return fr.irwin || `${fr.n}|${fr.la.toFixed(4)}|${fr.lo.toFixed(4)}`;
}

function fireFin(fr: Fire): {
  fireCode: string | null;
  fsJob: string | null;
  override: string | null;
  assist: "Yes" | "No" | null;
} {
  const x = fr.x || {};
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const t = x[k];
      if (t != null && t !== "") return String(t).trim();
    }
    return null;
  };
  const fireCode = pick("FireCode", "attr_FireCode");
  const jc = pick("FSJobCode", "attr_FSJobCode");
  const override = pick("FSOverrideCode", "attr_FSOverrideCode");
  const assist = fsAssistLabel(x.IsFSAssisted ?? x.attr_IsFSAssisted);
  return { fireCode, fsJob: jc && fireCode ? jc + fireCode : null, override, assist };
}

function fireCodeHoverLine(fr: Fire): string {
  const fin = fireFin(fr);
  const fc = fin.fireCode ? esc(fin.fireCode) : "not assigned";
  const job = fin.fsJob
    ? esc(fin.fsJob) + (fin.override ? " (" + esc(fin.override) + ")" : "")
    : "not listed";
  return `<br><span style="font-family:var(--mono);font-size:10px;color:#888">Fire code ${fc} · FS job ${job}</span>`;
}

function fireCodeHeadHTML(fr: Fire): string {
  const fin = fireFin(fr);
  const fc = fin.fireCode ? esc(fin.fireCode) : "Not assigned";
  let job: string;
  if (fin.fsJob) {
    job = esc(fin.fsJob) + (fin.override ? ` (${esc(fin.override)})` : "");
  } else if (fin.fireCode) {
    job = "Not listed in feed";
  } else {
    job = "Not listed";
  }
  const doi = doiPayCodes(fin.fireCode);
  const doiLine = (label: string, value: string | null) =>
    `<div><span class="k">${label}</span> <span class="fpmono">${value ? esc(value) : "Not assigned"}</span></div>`;
  const npsNote = doi
    ? `<div class="fpsub">NPS WBS is the one the park released. Cost center is the home unit.</div>`
    : "";
  return `<div class="fpcodes">
    <div><span class="k">Fire code</span> <span class="fpmono">${fc}</span></div>
    <div><span class="k">FS job code</span> <span class="fpmono">${job}</span></div>
    ${doiLine("BLM", doi?.blm ?? null)}
    ${doiLine("FWS", doi?.fws ?? null)}
    ${doiLine("BIA", doi?.bia ?? null)}
    ${doiLine("NPS", doi?.nps ?? null)}
    <div><span class="k">FS assist</span> <span class="fpmono">${fin.assist ?? "Not listed"}</span></div>
    ${npsNote}
  </div>`;
}
function fireInfoHTML(fr: Fire) {
  const x = fr.x || {};
  const v = (k: string) => {
    const t = x[k];
    return t == null || t === "" ? null : t;
  };
  const dt = (k: string) => {
    const t = v(k);
    if (t == null) return null;
    const ms = typeof t === "number" ? t : Date.parse(String(t));
    return isNaN(ms) ? null : new Date(ms);
  };
  const tz = zone(fr.la, fr.lo);
  const when = (d: Date | null) =>
    d
      ? `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })} ${fmtClock(d, tz, true)}`
      : null;
  const rows: string[] = [];
  const add = (k: string, val: string | null | undefined) => {
    if (val != null && val !== "") rows.push(`<dt>${k}</dt><dd>${val}</dd>`);
  };
  const sun = sunAt(fr.la, fr.lo);
  const pk = sun.pumpkin;
  const place = [v("POOCity"), v("POOCounty") ? String(v("POOCounty")) + " Co." : null, fr.st ? String(fr.st).replace(/^US-/, "") : null]
    .filter(Boolean)
    .map((t) => esc(String(t)))
    .join(", ");
  const loadPick = loadBaseChoice(B, fr.la, fr.lo, (b) => !!(b.l || b.v));
  const nb = loadPick ? { item: loadPick.base, d: loadPick.d } : null;
  const nbVPick = loadBaseChoice(B, fr.la, fr.lo, (b) => !!b.v);
  const nbV = nbVPick ? { item: nbVPick.base, d: nbVPick.d } : null;
  add("Size", fr.ac != null ? Math.round(fr.ac).toLocaleString() + " ac" : "Not yet reported");
  add("Contained", fr.pc != null ? Math.round(fr.pc) + "%" : null);
  add("Contained on", when(dt("ContainmentDateTime")));
  add("Controlled on", when(dt("ControlDateTime")));
  add("Discovered", fr.disc ? when(dt("FireDiscoveryDateTime")) || fmtFireDate(fr.disc) : null);
  add("Discovery size", v("DiscoveryAcres") != null ? (+(v("DiscoveryAcres") as number)).toLocaleString() + " ac" : null);
  add("Complexity", esc(String(v("IncidentComplexityLevel") || v("FireMgmtComplexity") || "")) || null);
  add("Team", v("IncidentManagementOrganization") ? esc(String(v("IncidentManagementOrganization"))) : null);
  add("Personnel", v("TotalIncidentPersonnel") != null ? (+(v("TotalIncidentPersonnel") as number)).toLocaleString() : null);
  add("Behavior", v("FireBehaviorGeneral") ? esc(String(v("FireBehaviorGeneral"))) : null);
  add("Fuels", [v("PredominantFuelGroup"), v("PrimaryFuelModel")].filter(Boolean).map((t) => esc(String(t))).join(" · ") || null);
  add("Cause", [v("FireCauseGeneral"), v("FireCause")].filter(Boolean).map((t) => esc(String(t))).join(" · ") || null);
  add("Protecting", [v("POOProtectingAgency"), v("POOProtectingUnit")].filter(Boolean).map((t) => esc(String(t))).join(" · ") || null);
  add("Jurisdiction", v("POOJurisdictionalAgency") ? esc(String(v("POOJurisdictionalAgency"))) : null);
  add("Landowner", v("POOLandownerKind") ? esc(String(v("POOLandownerKind"))) : null);
  add("GACC", v("GACC") ? esc(String(v("GACC"))) : null);
  add("Dispatch", v("POODispatchCenterID") ? esc(String(v("POODispatchCenterID"))) : null);
  add("Est. cost", v("EstimatedCostToDate") != null ? "$" + Math.round(+(v("EstimatedCostToDate") as number)).toLocaleString() : null);
  if (nb) add("Nearest base", `${nb.item.c} · DTF ${Math.round(nb.d)} NM${loadPick && loadPick.note ? " · " + loadPick.note : ""}`);
  if (nbV && nbV.item && nb && nbV.item.c !== nb.item.c)
    add("Nearest VLAT base", `${nbV.item.c} · DTF ${Math.round(nbV.d)} NM`);
  if (mode === "fleet" && lastUpdate) {
    const k = fireKey(fr);
    const on = shownStates()
      .filter((s) => s.c.code === "fire" && s.c.fire && fireKey(s.c.fire) === k)
      .map((s) => s.fl.id);
    add("Aircraft on it", on.length ? on.join(", ") : "None detected");
  }
  add("Location", `<span class="fpmono">${fr.la.toFixed(4)}, ${fr.lo.toFixed(4)}</span>`);
  add("Fire ID", v("UniqueFireIdentifier") ? `<span class="fpmono">${esc(String(v("UniqueFireIdentifier")))}</span>` : null);
  add("IRWIN", fr.irwin ? `<span class="fpmono">${esc(String(fr.irwin).replace(/[{}]/g, ""))}</span>` : null);
  add("209 report", when(dt("ICS209ReportDateTime")));
  add("Last updated", when(dt("ModifiedOnDateTime_dt")));
  const pu = pk ? untilStr(pk) : "";
  const more = `${v("IncidentShortDescription") ? `<div class="fpdesc">${esc(String(v("IncidentShortDescription")))}</div>` : ""}
    <dl>${rows.join("")}</dl>
    ${mode === "finder" ? `<div class="fpsub">Bases below are ranked from this fire.</div>` : `<button class="fpbtn" data-rankfire="${esc(fireKey(fr))}">Rank bases from this fire</button>`}`;
  return `<div class="fp">
    <div class="fptop"><h4>${esc(fr.n)}</h4><span class="nowtz" title="Current local time at the fire">${nowClock(fr.la, fr.lo)}</span></div>
    ${fireCodeHeadHTML(fr)}
    <div class="fpsub">${place || "Location details not reported"}${v("CpxName") ? ` · ${esc(String(v("CpxName")))}` : ""}</div>
    ${sun.sunset || pk ? `<div class="fpsun">Sunset ${fmtClock(sun.sunset, tz, true)} · Pumpkin ${fmtClock(pk, tz, true)}${pu && pu !== "passed" ? ` <span>(${pu})</span>` : ""}</div>` : ""}
    <button type="button" class="fpexp" data-fpexpand aria-expanded="false">More details</button>
    <div class="fpmore" hidden>${more}</div>
  </div>`;
}
let firePopup: L.Popup | null = null,
  firePopupKey: string | null = null,
  popupFitTimer = 0,
  openMapPopup: L.Popup | null = null;

/** Grow/pan the map around an open popup. Skip Leaflet update() when the DOM already changed — update() rewrites content and would wipe expand state. */
function fitMapAroundPopup(popup: L.Popup, rewriteContent: boolean) {
  if (!map) return;
  const el = popup.getElement();
  const mapEl = $("mapEl");
  const card = $("mapCard");
  if (!el) return;
  if (rewriteContent) popup.update();
  const need = Math.ceil(el.offsetHeight + 48);
  if (!mapIsFullscreen() && mapEl.clientHeight < need) {
    mapEl.style.height = need + "px";
    mapEl.style.flexShrink = "0";
    card.style.maxHeight = "none";
    card.style.position = "relative";
    map.invalidateSize(false);
  }
  const popRect = el.getBoundingClientRect();
  const mapRect = mapEl.getBoundingClientRect();
  let dy = 0;
  if (popRect.bottom > mapRect.bottom - 8) dy = popRect.bottom - (mapRect.bottom - 8);
  else if (popRect.top < mapRect.top + 8) dy = popRect.top - (mapRect.top + 8);
  if (dy) map.panBy([0, dy], { animate: false });
  const pad = 12;
  const side = el.getBoundingClientRect();
  const mapBox = mapEl.getBoundingClientRect();
  const leftLimit = Math.max(pad, mapBox.left);
  const rightLimit = Math.min(window.innerWidth - pad, mapBox.right);
  let dx = 0;
  if (side.left < leftLimit) dx = side.left - leftLimit;
  else if (side.right > rightLimit) dx = side.right - rightLimit;
  if (dx) map.panBy([dx, 0], { animate: false });
  const r = el.getBoundingClientRect();
  if (r.bottom > window.innerHeight - pad) window.scrollBy(0, r.bottom - window.innerHeight + pad);
  else if (r.top < pad) window.scrollBy(0, r.top - pad);
}
function growMapForPopup(popup: L.Popup) {
  fitMapAroundPopup(popup, true);
}
function wireFirePopupActions(popup: L.Popup) {
  const root = popup.getElement();
  if (!root || root.dataset.fpWired === "1") return;
  root.dataset.fpWired = "1";
  root.addEventListener("click", (e) => {
    const exp = (e.target as HTMLElement).closest("[data-fpexpand]") as HTMLElement | null;
    if (!exp || !root.contains(exp)) return;
    e.preventDefault();
    e.stopPropagation();
    const wrap = exp.closest(".fp");
    const more = wrap?.querySelector(".fpmore") as HTMLElement | null;
    if (!more) return;
    const open = exp.getAttribute("aria-expanded") === "true";
    exp.setAttribute("aria-expanded", String(!open));
    more.hidden = open;
    exp.textContent = open ? "More details" : "Less details";
    window.clearTimeout(popupFitTimer);
    fitMapAroundPopup(popup, false);
  });
}
function restoreMapAfterPopup() {
  if (!map || document.querySelector("#mapEl .leaflet-popup")) return;
  const mapEl = $("mapEl");
  const card = $("mapCard");
  if (!mapEl.style.height && !card.style.position) return;
  mapEl.style.height = "";
  mapEl.style.flexShrink = "";
  card.style.maxHeight = "";
  card.style.position = "";
  map.invalidateSize(false);
}
function popupMaxWidth(desired: number) {
  const mapWidth = map?.getSize().x || window.innerWidth;
  return Math.max(120, Math.min(desired, window.innerWidth - 52, mapWidth - 28));
}
function openFirePopup(fr: Fire) {
  if (!mapReady || !map) return;
  firePopupKey = fireKey(fr);
  const narrow = map.getSize().x < 520;
  firePopup = L.popup({
    className: "firepop",
    maxWidth: popupMaxWidth(narrow ? 250 : 300),
    autoPan: false,
  })
    .setLatLng([fr.la, fr.lo])
    .setContent(fireInfoHTML(fr))
    .openOn(map);
  firePopup.on("remove", () => {
    firePopupKey = null;
  });
}
function drawMap(_finderResults: RankedBase[] | null) {
  if (!mapReady || !map || !gBases || !gFires || !gAc || !gHl || !gPos) return;
  gBases.clearLayers();
  gFires.clearLayers();
  gAc.clearLayers();
  gHl.clearLayers();
  gPos.clearLayers();
  for (const fr of fires) {
    const sz = fr.ac || 0;
    const rad = sz >= 10000 ? 6.5 : sz >= 1000 ? 5 : sz >= 100 ? 4 : 2.5;
    const fst = sunAt(fr.la, fr.lo);
    const solLine = `<br><span style="font-size:10px;color:#B2360F">🎃 ${clockAt(fst.pumpkin, fr.la, fr.lo, true)}${untilStr(fst.pumpkin) ? " (" + untilStr(fst.pumpkin) + ")" : ""}</span> <span style="font-size:10px;color:#888">· SS ${clockAt(fst.sunset, fr.la, fr.lo, true)} · arrive by ${clockAt(fst.arrivalCutoff, fr.la, fr.lo, true)}</span>`;
    const fm = L.circleMarker([fr.la, fr.lo], {
      radius: rad,
      color: "#B2360F",
      weight: 1,
      fillColor: "#E8906F",
      fillOpacity: 0.85,
    });
    if (!L.Browser.mobile)
      fm.bindTooltip(
        `${esc(fr.n)} · ${fr.ac != null ? Math.round(fr.ac).toLocaleString() + " ac" : "size not yet reported"}${fr.pc != null ? " · " + Math.round(fr.pc) + "% cont." : ""}${fr.st ? " · " + esc(fr.st) : ""}${fr.disc ? "<br>Discovered " + fmtFireDate(fr.disc) : ""}${solLine}${fireCodeHoverLine(fr)}<br><b>Click for fire card</b>`,
      );
    fm.addTo(gFires);
    fm.on("click", (e) => {
      L.DomEvent.stopPropagation(e);
      if (mode === "finder") {
        fire = [+fr.la.toFixed(4), +fr.lo.toFixed(4)];
        fireName = fr.n;
        fireRef = { id: fr.irwin || fireKey(fr), name: fr.n, lat: fr.la, lon: fr.lo };
        ($("pos") as HTMLInputElement).value = fire[0] + ", " + fire[1];
        fillFireQuery(fr.n);
        render();
      }
      openFirePopup(fr);
    });
  }
  if (mode === "finder" && fire && fireName) {
    L.circleMarker(fire, { radius: 10, color: "#DD4A26", weight: 2, fill: false, dashArray: "3 3" }).addTo(gHl);
  }
  for (const b of B) {
    if (!Number.isFinite(b.la) || !Number.isFinite(b.lo)) continue;
    const small = seatOnly(b);
    if (small && !showSeats && selBase !== b.c) continue;
    const bst = sunAt(b.la, b.lo);
    const mb = mapBits(b);
    const status = mapStatus(b, new Date(), zone(b.la, b.lo));
    const open = status === "open" ? true : status === "closed" ? false : null;
    const missing = status === "missing";
    const missingText = missing ? datesNotLoaded(new Date(), zone(b.la, b.lo)) : "";
    const inScope = mode !== "tac" || tacScope === "national" || b.g === tacScope;
    const mapWord = missing ? missingText : open === true ? "OPEN" : open === false ? "CLOSED" : "No MAP dates";
    const tacNote =
      mode === "tac"
        ? `<br>${missing ? esc(missingText) : open === true ? "OPEN on MAP" : open === false ? "CLOSED on MAP" : "No MAP dates"}`
        : "";
    const m = L.marker([b.la, b.lo], { icon: baseHouseIcon(open, selBase === b.c, !inScope, missing, small, !!b.off) })
      .bindTooltip(
        `${esc(b.n)} (${esc(b.c)}) — ${esc(baseTypes(b).join(" / "))}${b.hl ? " · hot load" : ""} · ${esc(mapWord)}${b.off ? " · Unavailable" : ""}${tacNote}${mb.dates ? "<br>MAP " + esc(mb.dates) : ""}<br><span style="font-size:10px;color:#B2360F">🎃 ${clockAt(bst.pumpkin, b.la, b.lo, true)}${untilStr(bst.pumpkin) ? " (" + untilStr(bst.pumpkin) + ")" : ""}</span> <span style="font-size:10px;color:#888">· SR ${clockAt(bst.sunrise, b.la, b.lo, true)} · SS ${clockAt(bst.sunset, b.la, b.lo, true)}</span>`,
      )
      .addTo(gBases);
    m.on("click", (e) => {
      L.DomEvent.stopPropagation(e);
      selBase = selBase === b.c ? null : b.c;
      selHex = null;
      render();
      if (selBase) $("deckPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }
  if (mode === "fleet" || mode === "tac" || mode === "finder") {
    const rampStack = new Map<string, number>();
    const drawn = mode === "fleet" ? shownStates() : fleetStates().filter((s) => showRecon || kindOf(s.fl) !== "recon" || s.fl.h === selHex);
    const stackedAt = new Map<string, number>();
    for (const st of drawn) {
      if (st.c.lastSeen && st.c.base) stackedAt.set(st.c.base.c, (stackedAt.get(st.c.base.c) || 0) + 1);
    }
    for (const st of drawn) {
      const a = st.a;
      if (!a || a.lat == null || a.lon == null) continue;
      const off = isDayOff(st.fl, new Date(), a.lat != null && a.lon != null ? shipZone(a.lat, a.lon) : undefined);
      const col = off
        ? "#6B4C9A"
        : st.c.code === "fire"
          ? "#DD4A26"
          : st.c.code === "base"
            ? "#20558A"
            : st.c.code === "air"
              ? "#B87708"
              : "#8C99A4";
      const rot = typeof a.track === "number" ? a.track : 0;
      const alt = a.alt === "ground" ? "GND" : a.alt != null ? mslText(a.alt) : "—";
      const dst = st.c.code === "air" && !st.c.lastSeen ? destETA(a, st.fl, st.fl.h) : null;
      const dstTxt = dst
        ? dst.working
          ? "<br>🔴 working " +
            esc(dst.name) +
            " fire · " +
            Math.round(dst.d) +
            " NM" +
            (dst.irwin ? " · IRWIN " + esc(shortIrwin(dst.irwin)) : "")
          : "<br>" +
            (dst.lowConf ? "? " : "→ ") +
            (dst.type === "base" ? dst.code : esc(dst.name) + " fire") +
            " · ETA " +
            dst.etaLo +
            "–" +
            dst.etaHi +
            " min (" +
            dst.etaClock +
            (dst.etaZone ? " " + dst.etaZone : "") +
            ")" +
            (dst.lowConf ? " · low conf" : "")
        : "";
      const onRamp = st.c.code === "base" && !!st.c.base && (mode === "tac" || (!!st.c.lastSeen && (stackedAt.get(st.c.base.c) || 0) > 1));
      let icon = acIcon(col, rot, selHex === st.fl.h, st.c.lastSeen || st.c.persisted ? "dim" : st.c.stale || st.c.code === "nosig", st.fl.t, a.icao, st.fl.sil, kindOf(st.fl) === "scooper", !!(st.fl.off || st.fl.ms === "ua"));
      if (onRamp && st.c.base) {
        const n = rampStack.get(st.c.base.c) ?? 0;
        rampStack.set(st.c.base.c, n + 1);
        icon = tankerNumIcon(boardTitle(st.fl), n);
      }
      const m = L.marker([a.lat, a.lon], { icon })
        .bindTooltip(
          `${esc(boardTitle(st.fl))} · ${esc(st.fl.r)} · ${esc(st.fl.t)}<br>${esc(st.c.label)}${st.fl.off || st.fl.ms === "ua" ? "<br><b>Unavailable</b>" : ""}${off ? "<br><b>DAYS OFF</b>" : ""}${contractTip(st.fl, a.lat, a.lon)}${leadNeed(st.fl) ? "<br><b>" + esc(LEAD_LABEL[leadNeed(st.fl)!]) + "</b>" : ""}${st.c.lastSeen ? "" : " · " + alt + (typeof a.gs === "number" ? " · " + Math.round(a.gs) + " kt" : "")}${dstTxt}`,
        )
        .addTo(gAc);
      m.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        selHex = selHex === st.fl.h ? null : st.fl.h;
        selBase = null;
        render();
        if (!selHex) clearTrack();
        else if (st.fl.h) void showTodayTrack(st.fl.h, st.fl.id);
      });
    }
  }
  if (mode === "finder" && fire) {
    L.marker(fire, { icon: fireXIcon() }).addTo(gPos);
  }
  $("mapnote").innerHTML =
    mode === "finder"
      ? `aircraft shape is the model (<span style="color:var(--fire);font-weight:700">working fire</span> / <span style="color:var(--blue);font-weight:700">at base</span> / <span style="color:var(--amber);font-weight:700">airborne</span> / gray no-signal) &nbsp;${houseLegend(HOUSE_OPEN)} open base &nbsp;${houseLegend(HOUSE_CLOSED)} closed base &nbsp;${houseLegend(HOUSE_MISSING)} ${esc(datesNotLoaded())} &nbsp;${houseLegend(HOUSE_MISSING)} No MAP dates &nbsp;✕ <span style="color:var(--fire);font-weight:700">fire position</span> — tap the map to set it; tap a base for its ramp.`
      : mode === "tac"
        ? `${houseLegend(HOUSE_OPEN)} open on MAP &nbsp;${houseLegend(HOUSE_CLOSED)} closed on MAP &nbsp;${houseLegend(HOUSE_MISSING)} ${esc(datesNotLoaded())} &nbsp;${houseLegend(HOUSE_MISSING)} No MAP dates. Zoom in and the base code is on the house. A tanker on a ramp is its number. The aircraft shape is airborne, working a fire, or days off. Bases outside this report are faded.`
        : `aircraft shape is the model (<span style="color:var(--fire);font-weight:700">working fire</span> / <span style="color:var(--blue);font-weight:700">at base</span> / <span style="color:var(--amber);font-weight:700">airborne</span> / gray no-signal) &nbsp;${houseLegend(HOUSE_OPEN)} open base &nbsp;${houseLegend(HOUSE_CLOSED)} closed base &nbsp;${houseLegend(HOUSE_MISSING)} ${esc(datesNotLoaded())} &nbsp;${houseLegend(HOUSE_MISSING)} No MAP dates &nbsp;· all current wildfires (sized by acreage). Tap a base, aircraft, or fire. Use LAT / VLAT / Scooper / Leads / Air Attacks or Custom to hide the rest.`;
  $("mapnote").innerHTML += ` Fire names show when ${FIRE_LABEL_MAX} or fewer fires are in view.`;
  appendBoundsNote();
  updateFireLabels();
  if (firePopupKey && firePopup && map.hasLayer(firePopup)) {
    const fr = fires.find((f) => fireKey(f) === firePopupKey);
    if (fr) firePopup.setContent(fireInfoHTML(fr));
  }
}

let lastSeenByKey = new Map<string, LastSeenRow>();

function lastSeenFor(fl: Tail): LastSeenRow | null {
  return (fl.h && lastSeenByKey.get(fl.h)) || lastSeenByKey.get(fl.id) || null;
}

const lastSeenLoader = createLastSeenLoader({
  fetchRows: async (signal) => {
    const r = await apiFetch("/api/last-seen", { cache: "no-store", signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const body = await r.json();
    if (!body || !Array.isArray(body.rows)) throw new Error("bad payload");
    return body.rows;
  },
  apply: (rows) => {
    lastSeenByKey = indexLastSeen(rows);
    fleetStateCache = null;
  },
  redraw: () => render(),
  busy: () => holdRedraw(mode, document.activeElement as HTMLInputElement | null),
  // Tac Report stays frozen until Refresh positions.
  mayRedraw: () => mode !== "tac",
});

/** Fetch again even if an older request is in flight. */
function reloadLastSeen() {
  void lastSeenLoader.load(true).then(() => lastSeenLoader.load(true));
}

function startLastSeenPoll() {
  setInterval(() => void lastSeenLoader.load(), 60000);
  document.addEventListener("focusout", () => window.setTimeout(() => lastSeenLoader.flush(), 400));
}

function applyLastSeen(fl: Tail, row: LastSeenRow): { rec: AcRec; c: Classif } | null {
  if (row.t == null || row.lat == null || row.lon == null || row.status === "never recorded") return null;
  const rec: AcRec = {
    lat: row.lat,
    lon: row.lon,
    alt: row.alt === "ground" ? "ground" : row.alt,
    gs: null,
    track: null,
    vr: null,
    seen: 0,
    age: Math.max(0, (Date.now() - row.t) / 1000),
    ts: row.t,
    call: "",
    icao: icaoSeen[fl.h] || "",
  };
  const base = row.base && row.code ? B.find((b) => b.c === row.code) : undefined;
  const label = lastSeenLabel(row, base?.n);
  const place = row.place || row.status;
  if ((place === "parked" || place === "likely landed") && base && row.status !== "not seen in 30 days") {
    return { rec, c: { code: "base", label, base, persisted: true, lastSeen: true, seenAt: row.t, seen: row } };
  }
  return {
    rec,
    c: {
      code: "lastseen",
      label,
      persisted: true,
      lastSeen: true,
      seenAt: row.t,
      seen: row,
      place: placeOf(row.lat, row.lon),
      nb: placeOf(row.lat, row.lon).near,
    },
  };
}

let fleetStateCache: FleetState[] | null = null;

function fleetStates(): FleetState[] {
  if (fleetStateCache) return fleetStateCache;
  const now = Date.now();
  fleetStateCache = F.filter((fl) => !fl.withPilot).map((fl) => {
    const raw = fl.h ? ac[fl.h] : undefined;
    const rec: AcRec | null = raw ? { ...raw, age: positionAgeSec(raw, now) } : null;
    if (rec && rec.age <= STALE_S && rec.lat != null && rec.lon != null) {
      return { fl, a: rec, c: classify(rec, fl.h) };
    }
    const held = lastSeenFor(fl);
    const applied = held ? applyLastSeen(fl, held) : null;
    if (applied) return { fl, a: applied.rec, c: applied.c };
    return { fl, a: rec, c: classify(rec, fl.h) };
  });
  return fleetStateCache;
}

let matchStateCache: { from: FleetState[]; states: FleetState[] } | null = null;

/** Fleet states for matching, supervision, and ETE. Old held positions count as no position. */
function matchStates(): FleetState[] {
  const all = fleetStates();
  if (matchStateCache && matchStateCache.from === all) return matchStateCache.states;
  const now = Date.now();
  const states = all.map((st): FleetState => {
    const row = st.c.seen;
    if (st.c.place && !st.c.place.region) return { fl: st.fl, a: null, c: classify(null, st.fl.h) };
    if (!row || !st.a) return st;
    if (!usableForMatching(row, now)) return { fl: st.fl, a: null, c: classify(null, st.fl.h) };
    const a: AcRec = { ...st.a, alt: "ground", gs: 0 };
    return { fl: st.fl, a, c: st.c.code === "base" ? st.c : { ...st.c, code: "gndoff" } };
  });
  matchStateCache = { from: all, states };
  return states;
}

let showRecon = false;
try {
  showRecon = localStorage.getItem(RECON_KEY) === "1";
} catch {
  /* hidden by default */
}
const reconCount = () => F.filter((f) => kindOf(f) === "recon").length;

function roster(): Tail[] {
  return filterFleet(F, fleetFilter, customIds, showRecon);
}

function shownStates(): FleetState[] {
  const ids = new Set(roster().map((f) => f.id));
  return fleetStates().filter((s) => ids.has(s.fl.id));
}

function persistWatch() {
  saveWatch([...customIds]);
}

function setFleetFilter(next: FleetFilter) {
  fleetFilter = next;
  saveFilter(next);
  if (next === "custom") customOpen = true;
  render();
}

function toggleWatch(id: string) {
  if (customIds.has(id)) customIds.delete(id);
  else customIds.add(id);
  persistWatch();
  render();
}

function deckHTML() {
  if (!selBase) return "";
  const b = B.find((x) => x.c === selBase);
  if (!b) return "";
  const onDeck: FleetState[] = [];
  const inbound: { st: FleetState; d: number; eta: number | null }[] = [];
  if (lastUpdate) {
    for (const st of shownStates()) {
      const a = st.a;
      if (!a || a.lat == null || a.lon == null) continue;
      if (st.c.code === "base" && st.c.base && st.c.base.c === b.c) onDeck.push(st);
      else if (!st.c.lastSeen && a.alt !== "ground" && typeof a.gs === "number" && a.gs > 60 && kindOf(st.fl) !== "recon" && (!isTanker(st.fl) || baseTakes(b, st.fl)) && !!st.c.place?.region) {
        const d = distNM(a.lat, a.lon, b.la, b.lo);
        if (d < 60 && typeof a.track === "number") {
          const bg = brg(a.lat, a.lon, b.la, b.lo);
          const diff = Math.abs(((a.track - bg + 540) % 360) - 180);
          if (diff < 25) inbound.push({ st, d, eta: typeof a.gs === "number" && a.gs > 80 ? Math.round((d / a.gs) * 60) : null });
        }
      }
    }
  }
  return `<div class="card"><div class="bhead"><div class="bname">${esc(b.n)}<span class="code">${esc(b.c)}</span></div><div class="bhead-r"><span class="nowtz" title="Current local time at the base">${nowClock(b.la, b.lo)}</span><button class="deckclose" type="button" data-deckclose aria-label="Clear selected base">Clear ✕</button></div></div>
    ${offCardHTML(b)}
    <div class="tags">${baseTypeTags(b)}${b.hl ? '<span class="t hot">Hot load</span>' : ""}${b.fl ? '<span class="t fnl">Fuel &amp; load</span>' : ""}<span class="t gacc">${esc(b.g)}</span>${mapTag(b)}</div>
    ${mapInfoHTML(b)}
    <div class="mstats"><span>PITS <b>${esc(b.p || "—")}</b></span><span>PARK <b>${esc(b.pk || "—")}</b></span><span>SIMUL <b>${esc(b.ls || "—")}</b></span><span>OFFLOAD <b>${esc(b.oc || "—")}</b></span></div>
    ${b.rt ? `<div class="rt">Retardant: <b>${esc(b.rt)}</b></div>` : ""}
    <div class="meta">${b.rf ? "Ramp " + esc(b.rf) + " · " : ""}Dispatch: ${esc(b.d || "—")}</div>
    ${jettisonCardHTML(b, jettison.isOn(b.c))}
    <div class="deck"><h4>${lastUpdate ? onDeck.length + " ON RAMP · " : ""}ADS-B ${lastUpdate ? "as of " + localClock(lastUpdate) : "(no data yet — open Fleet Board or press Refresh)"}</h4>
    <div class="dl">${onDeck.length ? onDeck.map((s) => `<div>${esc(boardTitle(s.fl))} · ${esc(s.fl.r)} · ${esc(s.fl.t)} · ${s.fl.g.toLocaleString()} gal ${s.c.seen ? "· " + esc(baseCardSeen(s.c.seen)) : s.c.stale ? "(stale " + fmtAge(s.a!.age) + ")" : ""}${statusText(s.fl) ? " · " + esc(statusText(s.fl)) : ""}${leadFlagHTML(s.fl)}</div>`).join("") : "<div>None seen on this ramp.</div>"}
    ${inbound.length ? '<div style="margin-top:6px">Possibly inbound: ' + inbound.sort((a, b) => a.d - b.d).map((i) => `${esc(boardTitle(i.st.fl))} (${Math.round(i.d)} NM${i.eta != null ? ", ETA " + i.eta + " min" : ""})`).join(", ") + "</div>" : ""}</div></div>`;
}

function filteredBases() {
  return finderBases(B, { cls, reqHL, reqFL, reqM });
}
function shownCount(res: RankedBase[]) {
  return showAll ? res.length : Math.min(10, res.length);
}
function inAlaska(la: number, lo: number) {
  const hit = inAlaskaCoords(la, lo);
  if (hit === "yes") return true;
  if (hit === "no") return false;
  return nearest(la, lo, B, (x) => x.la, (x) => x.lo)?.item.g === "AKCC";
}
function contractTip(fl: Tail, lat: number, lon: number): string {
  if (!fl.sc?.length) return "";
  const d = dutyStatus(fl, new Date(), shipZone(lat, lon));
  const lines = [...(d.states.length && d.federal === "open" ? ["On MAP"] : []), ...d.lines, ...(d.check ? [d.check] : []), ...(d.upcoming ? [d.upcoming] : [])];
  return lines.map((l) => `<br><b>${esc(l)}</b>`).join("");
}

function shipCheck(fl: Tail): string {
  if (!fl.sc?.length) return "";
  const st = matchStates().find((row) => row.fl.id === fl.id);
  return contractCheck(fl, new Date(), st ? leadTimeZone(st) : null);
}

function rampHereLabel(id: string): string {
  const tail = F.find((item) => item.id === id);
  if (!tail) return id + " here";
  const st = matchStates().find((row) => row.fl.id === id);
  const tz = st ? leadTimeZone(st) : null;
  const duty = leadDuty(tail, new Date(), tz);
  if (duty === "off") {
    if (tz && isDayOff(tail, new Date(), tz)) return id + " here · day off";
    return id + " here · off MAP";
  }
  const check = contractCheck(tail, new Date(), tz);
  return id + " here" + (check ? " · " + check : "");
}

function customDelayHTML(ships: Tail[], distanceNm: number, spd: number): string {
  const bits = ships
    .filter((tail) => tail.spd != null && tail.spd > 0 && tail.spd !== spd)
    .map((tail) => {
      const min = (distanceNm / tail.spd!) * 60 + ETE_ALLOW_MIN;
      return `${esc(tail.id)}: ${tail.spd} kt entered by hand, ETE ${fmtETE(min)}`;
    });
  return bits.length ? `<div class="etedelay">${bits.join("<br>")}</div>` : "";
}

function eteHTML(b: Base, d: number) {
  const now = Date.now();
  if (!fire) return "";
  const tz = zone(fire[0], fire[1]);
  const baseTz = zone(b.la, b.lo);
  const crossTz = baseTz !== tz;
  const departNow = new Date(now);
  const sun = solarTimes(fire[0], fire[1], undefined, tz);
  const ak = inAlaska(fire[0], fire[1]);
  const day = dayLight(sun, ak);
  const dayEnd = day?.cutoff ?? null;
  const seatDay = b.s ? seatLight(B, fire, departNow, zone, inAlaska) : null;
  const repo = eteProfile === "repo";
  const ramp = lastUpdate ? matchStates().filter((s) => s.c.code === "base" && s.c.base && s.c.base.c === b.c) : [];
  const models = eteRowsFor([...ETE_MODELS, ...SEAT_ETE], b);
  if (!models.length) return `<div class="ete" id="ete-${esc(b.c)}"><div class="etenote">No ETE rows for this base.</div></div>`;
  const rows = models.map((m) => {
    const spd = repo ? (m.repo ?? m.fire) : m.fire;
    const min = (d / spd) * 60 + ETE_ALLOW_MIN;
    const ships = m.match ? F.filter((f) => eteRowFor(f) === m && tankerListedAsAvailable(f)) : [];
    const gal = m.gal || (ships.length ? Math.max(...ships.map((f) => f.g)) : 0);
    const here = m.match ? ramp.filter((s) => eteRowFor(s.fl) === m).map((s) => s.fl.id) : [];
    const na = eteRefusal(m, b);
    const arr = new Date(now + min * 60000);
    let light = "";
    const rowDay = m.needs === "s" ? seatDay : day;
    const seat = rowDay?.base ? seatRow(rowDay, { now: departNow, arr, from: b, nm: d, kt: m.repo ?? m.fire, unloaded: repo, withZone: rowDay.tz !== tz }) : null;
    if (seat) {
      light = seat.stop ? `<span class="seatstop">${esc(seat.stop)}</span>` : seat.low ? `<span class="t lowtag">${LOW_LIGHT_TAG}</span>` : "";
      light += seat.lines.map((l) => `<div class="seatlim">${esc(l)}</div>`).join("") + (seat.warn ? `<div class="etewarn">${esc(seat.warn)}</div>` : "");
    } else if (!repo && day && m.needs !== "s") {
      const lit = arrivalLight(day, arr);
      if (lit.kind === "early") light = `<span class="eteflag">Arrives before ${ak ? "civil dawn" : "sunrise − 30 min"} (${fmtClock(day.start, tz, true)}), no drops</span>`;
      else if (lit.kind === "late") light = `<span class="eteflag">Arrives after pumpkin (${fmtClock(day.cutoff, tz, true)}), no drops</span>`;
      else if (lit.kind === "low") light = `<span class="t lowtag">${LOW_LIGHT_TAG}</span>`;
    }
    return { m, spd, min, ships, gal, here, na, arr, light, rowDay, noDrops: !!seat?.stop, last: seat?.last, estSpd: repo && m.repo == null };
  }).sort((a, c) => +!!a.na - +!!c.na || a.min - c.min);
  let h = `<div class="ete" id="ete-${esc(b.c)}">
    <div class="etehead">
      <div class="ttl">${esc(b.c)} → ${fireName ? esc(fireName) : "point"} <span>DTF ${Math.round(d)} NM</span></div>
      <div class="eteseg" role="group" aria-label="Load state">
        <button data-eteprof="fire" class="${repo ? "" : "on"}" aria-pressed="${!repo}">Loaded</button>
        <button data-eteprof="repo" class="${repo ? "on" : ""}" aria-pressed="${repo}">Unloaded</button>
      </div>
    </div>
    ${b.off ? `<div class="etenote">This base is unavailable. It stays on the list, below every available base.</div>` : ""}
    ${seatDay && seatDay.skipNote ? `<div class="etenote">${esc(seatDay.skipNote)}</div>` : ""}
    ${repo ? "" : `<div class="etesun">At the ${fireName ? "fire" : "point"}: <b>Sunset ${fmtClock(sun.sunset, tz, true)}</b> · <b>Pumpkin ${fmtClock(dayEnd, tz, true)}</b>${untilStr(dayEnd) && untilStr(dayEnd) !== "passed" ? ` <span>(${untilStr(dayEnd)})</span>` : ""}</div>`}
    ${crossTz ? `<div class="etetz">${esc(b.c)} is on a different clock than the ${fireName ? "fire" : "point"} — legs below show <b>departure in ${esc(b.c)} time</b> and <b>arrival in ${fireName ? "fire" : "point"} time</b>.</div>` : ""}`;
  const dest = fireName ? esc(fireName) : "point";
  const ll = lowLightFor(day, rows.map((r) => ({ arr: r.arr, day: r.rowDay, noDrops: r.noDrops, last: r.last, listed: r.ships.length > 0, who: r.here.find((id) => r.ships.some((f) => f.id === id)) || r.m.n, onRamp: r.here.some((id) => r.ships.some((f) => f.id === id)), seat: r.m.needs === "s", off: !!r.na })), { alaska: ak, unloaded: repo });
  if (ll) h += lowLightBanner(ll) + sunsetSupervisionHTML(b.c, ll, now);
  for (const r of rows) {
    const who = r.m.mil
      ? "Military (MAFFS wings)"
      : r.ships.length
        ? `${r.ships.length} on roster · ${r.ships.map((f) => { const c = shipCheck(f); return c ? `${esc(f.id)} (${esc(c)})` : f.id; }).join(", ")}`
        : "None on roster";
    const arrVerb = repo ? "arrives " : "over fire ";
    const tmSmall = r.na ? "—" : crossTz ? arrVerb.trim() : arrVerb + fmtClock(r.arr, tz, true);
    const legLine =
      !r.na && crossTz
        ? `<div class="eteleg">Depart <b>${esc(b.c)}</b> ${fmtClock(departNow, baseTz, true)} → ${repo ? "arrive" : "over"} <b>${esc(dest)}</b> ${fmtClock(r.arr, tz, true)} <span>· ${fmtETE(r.min)} en route</span></div>`
        : "";
    h += `<div class="eterow${r.na ? " na" : ""}">
      <div class="mdl">${r.m.n}${r.m.estimate ? ' <span class="t notype">Estimate</span>' : ""}${r.here.map((id) => `<span class="ramp">${esc(rampHereLabel(id))}</span>`).join("")}</div>
      <div class="spd">${r.m.fire} kt loaded${r.m.repo == null ? " · no unloaded speed" : " · " + r.m.repo + " kt unloaded"}${r.m.sym || ""}<small>${r.spd} kt${r.estSpd ? "*" : ""} in this view</small></div>
      <div class="tm">${fmtETE(r.min)}<small>${tmSmall}</small></div>
      ${legLine}
      <div class="sub2">${r.gal ? r.gal.toLocaleString() + " gal · " : ""}${who}${r.na ? ` · <span class="eteflag">${r.na}</span>` : r.light ? " · " + r.light : ""}${r.na ? "" : customDelayHTML(r.ships, d, r.spd)}</div>
      ${r.na ? "" : leadRowPanel(r.m.k, r.ships, d, r.spd, b.c + ":" + r.m.k)}
    </div>`;
  }
  const restricted = /not approved|prohibited|no federal lat/i.test(b.hz || "");
  const tips = ETE_MODELS.filter((m) => m.note)
    .map((m) => ` ${m.sym} ${m.note}`)
    .join("");
  h += `${restricted ? '<div class="etenote eteflag">⚠ ATBD remarks restrict some airtankers at this base. Confirm before planning.</div>' : ""}
    <div class="etenote">Direct distance ÷ published cruise TAS (${ETE_SRC}), plus a flat ${ETE_ALLOW_MIN} min for takeoff, climb, and descent. No wind or routing. Arrival clock assumes wheels-up now. ${repo ? "Empty multi-engine airtankers may fly after daylight hours, but SEATs must be on the ground by pumpkin (PMS 505)." : `Pumpkin is ${ak ? "the end of civil twilight (Alaska rule)" : "sunset + 30 min"}, the last time a drop is allowed (PMS 505). From 30 min before sunset until pumpkin, drops need aerial supervision on scene and crew concurrence; the same applies from 30 min before to 30 min after sunrise (${fmtClock(sun.sunrise, tz, true)}). Clocks are local to the ${fireName ? "fire" : "selected point"}, not your phone, and are not terrain-corrected.`}${repo && rows.some((r) => r.estSpd) ? " *No unloaded speed published; loaded speed used." : ""}${tips}${seatDay && !repo ? " " + SEAT_NOTE : ""}</div>
  </div>`;
  return h;
}

function rankResults(): RankedBase[] {
  if (!fire) return [];
  return rankBases(filteredBases(), fire);
}

function renderFinder() {
  const pool = filteredBases();
  const stat = $("stat"),
    list = $("list");
  $("finderErr").innerHTML = lastFeedMsg;
  if (!fire) {
    lastRanked = [];
    stat.innerHTML = `<b>${pool.length}</b> of ${B.length} bases match filters — set a position to rank them.`;
    list.innerHTML = '<div class="empty">Tap the map or enter coordinates to rank bases by distance.</div>';
    drawMap(null);
    return;
  }
  const res = rankResults();
  lastRanked = res;
  stat.innerHTML = `<b>${res.length}</b> of ${B.length} bases match · ${fireName ? "<b>" + esc(fireName) + "</b> fire at " : "fire at "}<b>${fire[0].toFixed(4)}, ${fire[1].toFixed(4)}</b>`;
  const n = shownCount(res),
    maxd = res.length ? res[Math.min(res.length, n) - 1].d : 1;
  let h = "";
  res.slice(0, n).forEach((r, i) => {
    const b = r.b;
    let deckCt = "";
    if (lastUpdate) {
      const ct = fleetStates().filter((s) => s.c.code === "base" && s.c.base && s.c.base.c === b.c).length;
      if (ct) deckCt = `<span class="t" style="background:#1B2733;color:#fff">${ct} ON RAMP</span>`;
    }
    h += `<div class="row" data-base="${esc(b.c)}">
      <div class="dme"><div class="nm">${Math.round(r.d)}</div><div class="u">DTF NM · #${i + 1}</div>
        <div class="brg" title="Heading from base to fire">${String(Math.round(r.br)).padStart(3, "0")}°T</div>
        <div class="rbar"><i style="width:${Math.max(6, (r.d / maxd) * 100).toFixed(0)}%"></i></div></div>
      <div class="bmain">
        <div class="bname">${esc(b.n)}<span class="code">${esc(b.c)}</span></div>
        ${offTagHTML(b)}
        <div class="tags">${baseTypeTags(b)}${b.hl ? '<span class="t hot">Hot load</span>' : ""}${b.fl ? '<span class="t fnl">Fuel &amp; load</span>' : ""}<span class="t gacc">${esc(b.g)}</span>${b.bf ? '<span class="t bf">FAA coords</span>' : ""}${mapTag(b)}${deckCt}</div>
        <div class="mstats"><span>PITS <b>${esc(b.p || "—")}</b></span><span>PARK <b>${esc(b.pk || "—")}</b></span><span>SIMUL <b>${esc(b.ls || "—")}</b></span><span>OFFLOAD <b>${esc(b.oc || "—")}</b></span><span>ELEV <b>${b.el ?? "—"}</b></span></div>
        ${mapInfoHTML(b)}
        ${b.rt ? `<div class="rt">Retardant: <b>${esc(b.rt)}</b></div>` : '<div class="rt" style="color:var(--muted)">Retardant: not listed in ATBD</div>'}
        <div class="meta">${b.rf ? "Ramp " + esc(b.rf) + " · " : ""}Dispatch: ${esc(b.d || "—")}</div>
        ${b.hz ? `<div class="hz">⚠ ${esc(b.hz)}</div>` : ""}
        <button class="etebtn" data-ete="${esc(b.c)}" aria-expanded="${eteOpen.has(b.c)}" aria-controls="ete-${esc(b.c)}">${eteOpen.has(b.c) ? "Hide ETE" : "ETE by tanker"}</button>
      </div>${eteOpen.has(b.c) ? eteHTML(b, r.d) : ""}</div>`;
  });
  if (res.length > n) h += `<button class="more" id="moreBtn">Show all ${res.length} bases</button>`;
  else if (showAll && res.length > 10) h += `<button class="more" id="moreBtn">Show top 10 only</button>`;
  list.innerHTML = h;
  const mb = document.getElementById("moreBtn");
  if (mb)
    mb.onclick = () => {
      showAll = !showAll;
      render();
    };
  drawMap(res);
}

const PRI: Record<Classif["code"], number> = { fire: 0, air: 1, gndoff: 2, base: 3, lastseen: 4, nosig: 5 };

function kindChip(fl: Tail): string {
  const k = kindOf(fl);
  if (k === "lead" && fl.role !== "hlco" && (fl.loose || !fl.pilotId)) return `<span class="t ${k}">Leadplane, no pilot</span>`;
  const label = k === "lead" ? (todayRole(fl) === "asm" ? "ASM" : todayRole(fl) === "training" ? "In training" : todayRole(fl) === "leadplane" ? "Leadplane" : "Lead or ASM not confirmed") : KIND_LABEL[k];
  return `<span class="t ${k}">${esc(label)}</span>`;
}

function crewBoxesHTML(kind: string, onboard: Record<string, string | string[]>): string {
  const spec = POSITIONS[kind === "vlat" ? "vlat" : kind] || [];
  return `<div class="crewgrid">${spec.map((pos) => {
    if (!pos.many) {
      const value = onboard[pos.key];
      return `<label>${esc(pos.label)}<input data-crew="${esc(pos.key)}" maxlength="3" value="${esc(Array.isArray(value) ? "" : String(value || ""))}"></label>`;
    }
    const list = Array.isArray(onboard[pos.key]) ? (onboard[pos.key] as string[]) : onboard[pos.key] ? [String(onboard[pos.key])] : [""];
    const boxes = (list.length ? list : [""]).slice(0, 4).map((value, index) => `<label>${esc(pos.label)}${index ? " " + (index + 1) : ""}<input data-crew="${esc(pos.key)}" data-crew-many="1" maxlength="3" value="${esc(value)}"></label>`).join("");
    return `${boxes}${list.length < 4 ? `<button type="button" class="edbtn" data-add-mech>Add mechanic</button>` : ""}`;
  }).join("")}</div>`;
}

function crewLine(kind: string, positions: Record<string, string | string[]> | undefined): string {
  const spec = POSITIONS[kind === "vlat" ? "vlat" : kind] || [];
  const bits: string[] = [];
  for (const pos of spec) {
    const value = positions?.[pos.key];
    const text = Array.isArray(value) ? value.filter(Boolean).join(", ") : value;
    if (text) bits.push(String(text));
  }
  return bits.join(" / ");
}

function nextCrewHTML(t: Tail): string {
  if (!t.nextCrew || !t.nextCrew.starts) return "";
  const line = crewLine(t.k, t.nextCrew.positions);
  return `<div class="ednote" id="edNextCrew">Next crew starts ${esc(monthDay(t.nextCrew.starts))}${line ? ": " + esc(line) : ""} <button type="button" class="edbtn" id="edCrewChange">Change</button> <button type="button" class="edbtn" id="edCrewDrop">Remove</button></div>`;
}

function saveButtons(_kind: "fleet" | "base"): string {
  return `<button type="button" class="edsave" id="edSave">Save</button>`;
}

function crewCardHTML(fl: Tail): string {
  const spec = POSITIONS[fl.k === "vlat" ? "vlat" : fl.k] || [];
  const onboard = fl.onboard || {};
  const bits = [];
  for (const pos of spec) {
    const value = onboard[pos.key];
    const text = Array.isArray(value) ? value.filter(Boolean).join(", ") : value;
    if (text) bits.push(`${pos.label}: ${text}`);
  }
  if (!bits.length && !fl.crewEntered) return "";
  const age = fl.crewEntered ? crewAgeText({ enteredDay: fl.crewEntered }) : "";
  return `<div class="aop"><b>Crew</b>${age ? " · " + esc(age) : ""}${bits.length ? "<br>" + esc(bits.join(" · ")) : ""}</div>`;
}

function leadFlagHTML(fl: Tail): string {
  if (aktpClears(fl)) return `<div class="leadnote">Non-IA PIC with AKTP on board — Lead/ASM not required</div>`;
  const need = leadNeed(fl);
  if (!need) return "";
  return `<div class="leadflag" title="${esc(LEAD_TIP[need])}">${esc(LEAD_LABEL[need])}</div>`;
}

function supervisionWhere(held: FleetState): { lat: number; lon: number; where: string; airborne: boolean } | null {
  const st = held.c.seen ? matchStates().find((row) => row.fl.id === held.fl.id) ?? held : held;
  const atBase = st.c.code === "base" && st.c.base ? st.c.base : null;
  const live = st.a && st.a.lat != null && st.a.lon != null;
  if (atBase) return { lat: atBase.la, lon: atBase.lo, where: `At ${atBase.n} (${atBase.c})`, airborne: false };
  if (!live) return null;
  const lat = st.a!.lat as number;
  const lon = st.a!.lon as number;
  if (st.a!.alt === "ground" || st.c.code === "gndoff") {
    const field = airportAt(lat, lon, AT_BASE_NM);
    return { lat, lon, where: field ? `On the ground at ${field}` : "On the ground", airborne: false };
  }
  return { lat, lon, where: "Airborne", airborne: true };
}

function tankerListedAsAvailable(fl: Tail): boolean {
  const st = matchStates().find((row) => row.fl.id === fl.id);
  const tz = st ? leadTimeZone(st) : null;
  return tankerAvailableForEte(fl, new Date(), tz);
}

function supervisionFixes(): SupFix[] {
  const out: SupFix[] = [];
  const when = new Date();
  for (const st of matchStates()) {
    const kind = supervisionKind(st.fl);
    if (!kind) continue;
    if (st.fl.leadMatch === false) continue;
    if (st.fl.k === "lead" && (st.fl.loose || !st.fl.pilotId) && st.fl.role !== "hlco") continue;
    if (st.fl.aircraftOff || st.fl.pilotOff) continue;
    if (st.fl.ms === "mech" || st.fl.ms === "ua" || st.fl.ms === "do" || st.fl.ms === "c") continue;
    const duty = leadDuty(st.fl, when, leadTimeZone(st));
    if (duty === "off" || isDayOffAt(st.fl, when, leadTimeZone(st))) continue;
    const place = supervisionWhere(st);
    if (!place) continue;
    const age = st.a ? st.a.age : null;
    if (place.airborne && (age == null || age > 600)) continue;
    const conflict = fire ? fireConflict(workingFirePlace(st), selectedPoint()) : "none";
    const otherFire = conflict === "different" || conflict === "unknown";
    const gs = st.a && typeof st.a.gs === "number" ? st.a.gs : null;
    const speed = typicalLeadSpeed(st.fl);
    out.push({
      id: st.fl.id,
      kind,
      where:
        place.where +
        (duty === "unknown" ? " · " + (contractCheck(st.fl, when, leadTimeZone(st)) || "duty status unknown") : "") +
        (place.airborne || age == null ? "" : st.c.seen ? " · last seen " + rowStamp(st.c.seen) : " · last seen " + fmtAge(age) + " ago") +
        (conflict === "different" ? " · working a different fire" : conflict === "unknown" ? " · fire assignment unknown" : "") +
        (speed?.typical ? " · typical speed" : ""),
      lat: place.lat,
      lon: place.lon,
      spd: speed ? speed.spd : null,
      gs: place.airborne ? gs : null,
      airborne: place.airborne,
      launchMin: place.airborne ? 0 : delayMinutes(st.fl),
    });
  }
  return out;
}

function supervisionKindLabel(kind: string): string {
  return kind === "ASM" ? "ASM" : kind === "Lead" ? "Lead" : "Air Attack";
}

function supervisionUnused(): string[] {
  const lines: string[] = [];
  for (const st of matchStates()) {
    const kind = supervisionKind(st.fl);
    if (!kind || kind === "HLCO") continue;
    if (st.fl.leadMatch === false) {
      lines.push(`${st.fl.id}: left out of matching`);
      continue;
    }
    const duty = leadDuty(st.fl, new Date(), leadTimeZone(st));
    if (duty === "off") {
      lines.push(`${st.fl.id}: day off or off MAP`);
      continue;
    }
    const place = supervisionWhere(st);
    if (!place) lines.push(`${st.fl.id}: no position`);
  }
  return lines;
}

function seatBrief(day: ReturnType<typeof seatLight>, now: number, arr: Date, from: Base, nm: number, kt: number) {
  const s = day && seatRow(day, { now: new Date(now), arr, from, nm, kt });
  return { day, noDrops: !!s?.stop, last: s?.last };
}

function briefingLight(): string[] {
  if (!fire) return [];
  const now = Date.now(), ak = inAlaska(fire[0], fire[1]);
  const seatDay = seatLight(B, fire, new Date(now), zone, inAlaska);
  const rows = lastRanked.slice(0, 10).flatMap(({ b, d }) => eteRowsFor([...ETE_MODELS, ...SEAT_ETE], b).filter((m) => !eteRefusal(m, b)).map((m) => ({ arr: new Date(now + ((d / m.fire) * 60 + ETE_ALLOW_MIN) * 60000), who: m.n, seat: m.needs === "s", ...(m.needs === "s" ? seatBrief(seatDay, now, new Date(now + ((d / m.fire) * 60 + ETE_ALLOW_MIN) * 60000), b, d, m.repo ?? m.fire) : {}) })));
  return lowLightText(lowLightFor(dayLight(solarTimes(fire[0], fire[1], new Date(now), zone(fire[0], fire[1])), ak), rows, { alaska: ak }));
}

function sunsetSupervisionHTML(boxKey: string, ll: LowLight, now: number): string {
  if (!fire) return "";
  const { rows: usable, none } = supervisionArrivals(supervisionFixes(), fire, now, ll);
  const open = supervisionListOpen.has(boxKey);
  const shown = open ? usable : usable.slice(0, 5);
  const shownIds = new Set(shown.map((row) => row.fix.id));
  const rows = shown
    .map((r) => {
      const delay = r.fix.airborne ? "no delay" : r.fix.launchMin == null ? "delay unknown" : r.fix.launchMin + " min delay";
      const ship = F.find((item) => item.id === r.fix.id);
      return `<div class="leadrow"><span class="mono">${esc(ship ? supervisionLabel(ship) : r.fix.id)}</span> · ${esc(r.fix.where)} · ${Math.round(r.dist)} NM · ${esc(delay)} · ETE ${fmtETE(r.eta)}<div class="${r.late ? "suplate" : "supat"}">${esc(r.note)}</div></div>`;
    })
    .join("");
  const unused = open
    ? supervisionUnused()
        .filter((line) => !shownIds.has(line.split(":")[0]))
        .map((line) => `<div class="leadamber">${esc(line)}</div>`)
        .join("")
    : "";
  const empty = none ? `<div class="leadhold">${NO_SUPERVISION}</div>` : "";
  const toggle = `<button type="button" class="leadmore" data-supall="${esc(boxKey)}">${open ? "Show fewer" : "Show all"}</button>`;
  return `<div class="leadbox"><h4>Closest aerial supervision</h4>${empty}${rows}${unused}${toggle}</div>`;
}

function selectedPoint(): { lat: number; lon: number; fire: { id: string | null; name: string | null; lat: number | null; lon: number | null } | null } {
  const lat = fire ? fire[0] : 0;
  const lon = fire ? fire[1] : 0;
  if (fireRef) return { lat, lon, fire: fireRef };
  if (fireName && fire) {
    const hit = fires.find((fr) => fr.n === fireName && Math.abs(fr.la - fire![0]) < 0.02 && Math.abs(fr.lo - fire![1]) < 0.02);
    if (hit) return { lat, lon, fire: { id: hit.irwin || fireKey(hit), name: hit.n, lat: hit.la, lon: hit.lo } };
    return { lat, lon, fire: { id: null, name: fireName, lat: fire[0], lon: fire[1] } };
  }
  return { lat, lon, fire: null };
}

function workingFirePlace(st: FleetState): { id: string | null; name: string | null; lat: number | null; lon: number | null } | null {
  if (st.c.code !== "fire" || !st.c.fire) return null;
  return { id: st.c.fire.irwin || fireKey(st.c.fire), name: st.c.fire.n, lat: st.c.fire.la, lon: st.c.fire.lo };
}

function leadTimeZone(st: FleetState): string | null {
  if (st.a && st.a.lat != null && st.a.lon != null) return shipZone(st.a.lat, st.a.lon);
  if (st.c.base) return zone(st.c.base.la, st.c.base.lo);
  return null;
}

function leadFixes(): LeadFix[] {
  const out: LeadFix[] = [];
  const selected = selectedPoint();
  for (const st of matchStates()) {
    if (kindOf(st.fl) !== "lead") continue;
    if (st.fl.loose || (st.fl.role !== "hlco" && !st.fl.pilotId)) continue;
    if (st.fl.aircraftOff || st.fl.pilotOff) continue;
    const atBase = st.c.code === "base" && st.c.base ? st.c.base : null;
    const live = st.a && st.a.lat != null && st.a.lon != null;
    const onRamp = !!(atBase || st.c.code === "gndoff" || st.a?.alt === "ground");
    const airborne = !!(live && st.a!.alt !== "ground" && !atBase && st.c.code !== "gndoff");
    let lat: number | null = null;
    let lon: number | null = null;
    let base = "";
    if (atBase) {
      lat = atBase.la;
      lon = atBase.lo;
      base = atBase.c;
    } else if (live) {
      lat = st.a!.lat;
      lon = st.a!.lon;
      base = st.c.nb?.item.c || "";
    }
    const workingFire = workingFirePlace(st);
    const match = assessLeadMatch(
      {
        id: st.fl.id,
        leadMatch: st.fl.leadMatch,
        r: st.fl.r,
        h: st.fl.h,
        mp: st.fl.mp,
        do: st.fl.do,
        wk: st.fl.wk,
        wkAdd: st.fl.wkAdd,
        wkSkip: st.fl.wkSkip,
        sc: st.fl.sc,
        staff7: st.fl.staff7,
        lat,
        lon,
        ageSec: st.a ? st.a.age : null,
        airborne,
        onRamp,
        tz: leadTimeZone(st),
        workingFire,
      },
      new Date(),
      { feedStale: acStale, selected },
    );
    if (!match.kept || !match.usePosition || lat == null || lon == null) continue;
    if (st.fl.ms === "mech" || st.fl.ms === "ua" || st.fl.ms === "do" || st.fl.ms === "c") continue;
    const speed = typicalLeadSpeed(st.fl);
    const reasons = [...match.reasons];
    if (speed?.typical) match.notes.push("typical speed");
    if (!delayIsStandard(st.fl)) match.notes.push(delayMinutes(st.fl) + " min delay");
    out.push({
      id: st.fl.id,
      base: base || "—",
      lat,
      lon,
      spd: speed ? speed.spd : null,
      launchMin: airborne ? 0 : delayMinutes(st.fl),
      airborne,
      canGreen: match.canGreen && !!speed && canBeGreen(st.fl) && st.fl.ms !== "tvl" && st.fl.ms !== "nr",
      speedTypical: !!speed?.typical,
      notes: match.notes,
      reasons,
    });
  }
  return out;
}

function leadMatchNotes(): string[] {
  const lines: string[] = [];
  const selected = selectedPoint();
  for (const st of matchStates()) {
    if (kindOf(st.fl) !== "lead") continue;
    if (st.fl.loose || (st.fl.role !== "hlco" && !st.fl.pilotId)) {
      lines.push((st.fl.r || st.fl.id) + ": No pilot entered, confirm with dispatch");
      continue;
    }
    if (st.fl.ms === "mech" || st.fl.ms === "ua" || st.fl.ms === "do" || st.fl.ms === "c") continue;
    const atBase = st.c.code === "base" && st.c.base ? st.c.base : null;
    const live = st.a && st.a.lat != null && st.a.lon != null;
    const onRamp = !!(atBase || st.c.code === "gndoff" || st.a?.alt === "ground");
    const airborne = !!(live && st.a!.alt !== "ground" && !atBase && st.c.code !== "gndoff");
    const lat = atBase ? atBase.la : live ? st.a!.lat : null;
    const lon = atBase ? atBase.lo : live ? st.a!.lon : null;
    const match = assessLeadMatch(
      {
        id: st.fl.id,
        leadMatch: st.fl.leadMatch,
        r: st.fl.r,
        h: st.fl.h,
        mp: st.fl.mp,
        do: st.fl.do,
        wk: st.fl.wk,
        wkAdd: st.fl.wkAdd,
        wkSkip: st.fl.wkSkip,
        sc: st.fl.sc,
        staff7: st.fl.staff7,
        lat,
        lon,
        ageSec: st.a ? st.a.age : null,
        airborne,
        onRamp,
        tz: leadTimeZone(st),
        workingFire: workingFirePlace(st),
      },
      new Date(),
      { feedStale: acStale, selected },
    );
    if (!match.listed) continue;
    const bits = [...match.notes, ...match.reasons.filter((r) => !match.notes.includes(r))];
    const speed = typicalLeadSpeed(st.fl);
    if (speed?.typical) bits.push("typical speed");
    if (!speed) bits.push("speed unknown");
    if (!delayIsStandard(st.fl)) bits.push(delayMinutes(st.fl) + " min delay");
    if (bits.length) lines.push(`${st.fl.id}: ${bits.join("; ")}`);
  }
  return lines;
}

function tankerLegMin(tail: Tail, distanceNm: number, modelSpd: number): number {
  const spd = tail.spd != null && tail.spd > 0 ? tail.spd : modelSpd;
  return (distanceNm / spd) * 60 + delayMinutes(tail);
}

function leadRowPanel(modelKey: string, ships: Tail[], distanceNm: number, modelSpd: number, boxKey: string): string {
  const legs = ships.map((tail) => ({ id: tail.id, min: tankerLegMin(tail, distanceNm, modelSpd) }));
  const earliest = legs.length ? Math.min(...legs.map((leg) => leg.min)) : (distanceNm / modelSpd) * 60 + ETE_ALLOW_MIN;
  if (modelKey === "dc10") return leadAsmPanel("vlat", earliest, boxKey, legs);
  if (modelKey === "maffs") return leadAsmPanel("maffs", earliest, boxKey, legs);
  const needs = ships.map(leadNeed).filter((n): n is LeadNeed => n != null);
  if (!needs.length) {
    if (ships.some(aktpClears)) return `<div class="leadnote">Non-IA PIC with AKTP on board — Lead/ASM not required</div>`;
    return "";
  }
  const need = needs.includes("vlat") ? "vlat" : needs.includes("maffs") ? "maffs" : "nia";
  return leadAsmPanel(need, earliest, boxKey, legs);
}

function leadTimingResult(need: LeadNeed, tankerMin: number, ranked: { fix: LeadFix; eta: number }[]): string {
  if (!ranked.length) return `<div class="leadamber">${esc(LEAD_UNKNOWN_TEXT)}</div>`;
  const best = earliestQualifiedLead(ranked);
  if (!best) return `<div class="leadamber">${esc(LEAD_UNKNOWN_TEXT)}</div>`;
  const tone = leadTimingTone(best.eta, tankerMin);
  if (tone === "hold") {
    const gap = best.eta - tankerMin;
    const when = gap > 0 ? `Lead/ASM arrives ${fmtHM(gap)} after airtanker` : "Lead/ASM is not estimated to arrive first";
    return `<div class="leadhold">${esc(HOLD_TEXT[need])}<div>${esc(when)}</div></div>`;
  }
  if (tone === "amber" || best.fix.canGreen === false || acStale) {
    if (tone === "amber" && best.fix.canGreen !== false && !acStale) return `<div class="leadamber">${esc(LEAD_AMBER_TEXT)}</div>`;
    return `<div class="leadamber">${esc(LEAD_UNKNOWN_TEXT)}</div>`;
  }
  return `<div class="leadok">${esc(LEAD_GREEN_TEXT)}</div>`;
}

function vlatOnSceneLine(): string {
  if (!fire) return "No lead seen on scene";
  for (const st of matchStates()) {
    if (kindOf(st.fl) !== "lead" || st.fl.leadMatch === false) continue;
    if (!st.a || st.a.lat == null || st.a.lon == null) continue;
    if (contractCheck(st.fl, new Date(), leadTimeZone(st))) continue;
    const airborne = !st.c.lastSeen && st.a.alt !== "ground" && st.c.code !== "base" && st.c.code !== "gndoff";
    if (leadOnSceneNow({ lat: st.a.lat, lon: st.a.lon, airborne, ageSec: st.a.age }, fire[0], fire[1], acStale)) {
      return "A lead appears to be on scene now";
    }
  }
  return "No lead seen on scene";
}

function leadTypeLabel(id: string): string {
  const tail = F.find((item) => item.id === id);
  return tail && leadRole(tail) === "asm" ? "ASM" : "Lead";
}

function leadAsmPanel(need: LeadNeed, tankerMin: number, boxKey: string, legs: { id: string; min: number }[] = []): string {
  if (!fire) return "";
  const fixes = leadFixes();
  const { ranked } = rankLeadAsm(fixes, fire[0], fire[1]);
  const differ = legs.some((leg) => Math.abs(leg.min - legs[0].min) > 0.05);
  const result = differ
    ? legs.map((leg) => `<div class="leadrow">${esc(leg.id)}</div>${leadTimingResult(need, leg.min, ranked)}`).join("")
    : leadTimingResult(need, tankerMin, ranked);
  const best = earliestQualifiedLead(ranked);
  const closest = best ? F.find((item) => item.id === best.fix.id) : null;
  const maffsNote = need === "maffs" && closest && !maffsQualified(closest) ? `<div class="leadamber">The closest Lead is not MAFFS qualified.</div>` : "";
  const open = leadListOpen.has(boxKey);
  const usable = ranked.filter((row) => row.eta != null);
  const soonest = usable.slice(0, 5);
  const shown = open ? usable : [...soonest];
  if (!open && best && !shown.some((row) => row.fix.id === best.fix.id)) shown.push(best);
  const shownIds = new Set(shown.map((row) => row.fix.id));
  const rows = shown
    .map((r) => {
      const delay = r.fix.airborne ? "no delay" : (r.fix.launchMin ?? 0) + " min delay";
      const ship = F.find((item) => item.id === r.fix.id);
      return `<div class="leadrow"><span class="mono">${esc(ship ? supervisionLabel(ship) : r.fix.id)}</span> · ${esc(r.fix.base)} · ${Math.round(r.dist)} NM · ${esc(delay)} · ETE ${fmtHM(r.eta)}${r.fix.speedTypical ? " · typical" : ""}${ship && todayRole(ship) === "training" ? " · " + esc(TRAINING_NOTE) : ""}${(r.fix.notes || []).filter((n) => n.endsWith("check availability")).map((n) => " · " + esc(n)).join("")}</div>`;
    })
    .join("");
  const unused = open
    ? leadMatchNotes()
        .filter((line) => !shownIds.has(line.split(":")[0]))
        .map((line) => `<div class="leadamber">${esc(line)}</div>`)
        .join("")
    : "";
  const toggle = `<button type="button" class="leadmore" data-leadall="${esc(boxKey)}">${open ? "Show fewer" : "Show all"}</button>`;
  const vlat = need === "vlat" ? `<div class="leadrow">${esc(VLAT_FS_LINE)}</div><div class="leadrow">${esc(VLAT_PMS_LINE)}</div><div class="leadrow">${esc(vlatOnSceneLine())}</div>` : "";
  return `<div class="leadbox"><h4>Closest Lead/ASM</h4>${result}${maffsNote}${vlat}${rows}${unused}${toggle}</div>`;
}

function renderFleetKindBar() {
  $("fleetKind").innerHTML = FLEET_FILTERS.map((f) => {
    const n = f.id === "all" ? F.length : f.id === "custom" ? customIds.size : F.filter((t) => kindOf(t) === f.id).length;
    return `<button type="button" data-ff="${f.id}" class="${fleetFilter === f.id ? "on" : ""}" aria-pressed="${fleetFilter === f.id}">${esc(f.label)} <span class="n">${n}</span></button>`;
  }).join("") + (fleetFilter === "all" && reconCount() ? `<button type="button" data-recon aria-pressed="${showRecon}">${reconButtonText(reconCount(), showRecon)}</button>` : "");
}

function renderCustomPanel() {
  const el = $("customPanel");
  const hint = $("fleetFilterHint");
  const shown = roster().length;
  if (fleetFilter === "all") {
    hint.textContent = `${shown < F.length ? `Showing ${shown} of ${F.length}` : `Tracking all ${F.length}`} aircraft. Star a ship to add it to Custom, or tap a type to hide the rest.`;
  } else if (fleetFilter === "custom") {
    hint.textContent = shown
      ? `Custom watchlist — ${shown} aircraft. Only these show on the map and board.`
      : "Custom watchlist is empty — check the aircraft you want to see.";
  } else {
    hint.textContent = `Showing ${shown} ${FLEET_FILTERS.find((f) => f.id === fleetFilter)?.label || ""} aircraft.`;
  }
  if (fleetFilter !== "custom" && !customOpen) {
    el.innerHTML = "";
    return;
  }
  const q = customQuery.trim().toLowerCase();
  let h = `<div class="custombox"><div class="customhead"><div class="ttl">Custom watchlist · ${customIds.size} selected</div>
    <div class="customacts">
      <button type="button" data-watchact="none">Clear</button>
      <button type="button" data-watchact="trackable">All with ADS-B</button>
      <button type="button" data-watchact="close">${customOpen ? "Hide picker" : "Edit list"}</button>
    </div></div>`;
  if (customOpen) {
    h += `<input class="customq" id="customQ" type="search" placeholder="Filter by callsign, N-number, type…" value="${esc(customQuery)}">`;
    for (const k of KIND_ORDER) {
      const group = F.filter((f) => kindOf(f) === k).sort((a, b) => compareIds(a.id, b.id));
      const vis = q
        ? group.filter((f) => (f.id + " " + f.r + " " + f.t + " " + f.o).toLowerCase().includes(q))
        : group;
      if (!vis.length) continue;
      const allOn = vis.every((f) => customIds.has(watchKey(f)) || customIds.has(f.id));
      h += `<div class="customgrp">${esc(KIND_GROUP[k])} <button type="button" data-watchgrp="${k}">${allOn ? "None" : "All"}</button></div>
        <div class="customgrid">`;
      for (const f of vis) {
        const on = customIds.has(watchKey(f)) || customIds.has(f.id);
        h += `<label class="customitem${hasHex(f) ? "" : " nohex"}"><input type="checkbox" data-watch="${esc(watchKey(f))}" ${on ? "checked" : ""}>
          <span><span class="cid">${esc(boardTitle(f))}</span>${f.r ? " · " + esc(f.r) : ""}
          <span class="csub">${esc(f.t)}${hasHex(f) ? "" : " · no tracking code"}</span></span></label>`;
      }
      h += `</div>`;
    }
  }
  h += `</div>`;
  el.innerHTML = h;
  const qel = document.getElementById("customQ") as HTMLInputElement | null;
  if (qel) {
    qel.oninput = () => {
      customQuery = qel.value;
      const pos = qel.selectionStart;
      renderCustomPanel();
      const again = document.getElementById("customQ") as HTMLInputElement | null;
      if (again) {
        again.focus();
        if (pos != null) again.setSelectionRange(pos, pos);
      }
    };
  }
  bindCustomPanel();
}

function bindCustomPanel() {
  $("customPanel").onclick = (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest("[data-watchact]") as HTMLElement | null;
    if (act) {
      const a = act.dataset.watchact;
      if (a === "none") customIds = new Set();
      if (a === "trackable") customIds = new Set(F.filter(hasHex).map((f) => watchKey(f)));
      if (a === "close") customOpen = !customOpen;
      persistWatch();
      render();
      return;
    }
    const g = t.closest("[data-watchgrp]") as HTMLElement | null;
    if (g) {
      const k = g.dataset.watchgrp as ReturnType<typeof kindOf>;
      const group = F.filter((f) => kindOf(f) === k).sort((a, b) => compareIds(a.id, b.id));
      const vis = customQuery.trim()
        ? group.filter((f) => (f.id + " " + f.r + " " + f.t + " " + f.o).toLowerCase().includes(customQuery.trim().toLowerCase()))
        : group;
      const allOn = vis.every((f) => customIds.has(watchKey(f)) || customIds.has(f.id));
      for (const f of vis) {
        if (allOn) {
          customIds.delete(watchKey(f));
          customIds.delete(f.id);
        } else customIds.add(watchKey(f));
      }
      persistWatch();
      render();
    }
  };
  $("customPanel").onchange = (e) => {
    const box = e.target as HTMLInputElement;
    if (!box.dataset.watch) return;
    if (box.checked) customIds.add(box.dataset.watch);
    else customIds.delete(box.dataset.watch);
    persistWatch();
    render();
  };
}

function bindBareLegs() {
  if (bareLegsBound) return;
  bareLegsBound = true;
  $("list").addEventListener("click", (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>("[data-pilot-legs]");
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    void showPilotHistory(btn.dataset.pilotLegs || "");
  });
}

function renderFleet() {
  bindBareLegs();
  renderFleetKindBar();
  renderCustomPanel();
  const states = shownStates();
  const cts = boardCounts(states);
  const hiddenRecon = fleetFilter === "all" && !showRecon ? reconCount() : 0;
  $("counts").innerHTML = `<span class="cnt fire"><b>${cts.fire}</b> on fires</span>
     <span class="cnt air"><b>${cts.air + cts.gndoff}</b> airborne/off-base</span>
     <span class="cnt base"><b>${cts.base}</b> at bases</span>
     <span class="cnt"><b>${cts.lastseen}</b> last seen</span>
     <span class="cnt"><b>${cts.nosig}</b> no signal</span>
     ${cts.untracked ? `<span class="cnt"><b>${cts.untracked}</b> can't be tracked</span>` : ""}
     ${hiddenRecon ? `<span class="cnt"><b>${hiddenRecon}</b> detection and recon hidden</span>` : ""}`;
  const pollSec = Math.max(1, Math.round(fleetPollMs / 1000));
  const feedEl = $("fleetFeed");
  if (feedEl) feedEl.textContent = acSource ? "Feed: " + acSource : "";
  const feedWarn = $("fleetFeedWarn");
  if (feedWarn) feedWarn.innerHTML = acFeedWarning ? `<div class="stalewarn">${esc(acFeedWarning)}</div>` : "";
  $("upd").textContent = lastUpdate
    ? "Updated " +
      localClock(lastUpdate) +
      " · fires " +
      (lastFireUpdate ? localClock(lastFireUpdate) : "—") +
      (acSource ? " · " + acSource : "") +
      " · auto every " +
      pollSec +
      " s"
    : "Not yet updated — press Refresh or wait for auto-poll (" + pollSec + " s).";
  const order = [...states].sort((a, b) => {
    const rank = (s: FleetState) => (hasHex(s.fl) ? PRI[s.c.code] : 9);
    const p = rank(a) - rank(b);
    if (p) return p;
    if (a.c.code === "lastseen" && b.c.code === "lastseen") return (b.c.seenAt || 0) - (a.c.seenAt || 0);
    const ka = KIND_ORDER.indexOf(kindOf(a.fl)) - KIND_ORDER.indexOf(kindOf(b.fl));
    if (ka) return ka;
    return compareIds(a.fl.id, b.fl.id);
  });
  let h = "",
    lastGrp = "";
  const GRP: Record<Classif["code"], string> = {
    fire: "Committed — working fires (inferred)",
    air: "Airborne / repositioning",
    gndoff: "Airborne / repositioning",
    base: "At bases",
    lastseen: "Last seen",
    nosig: "No signal",
  };
  if (!order.length) {
    h = `<div class="empty">${fleetFilter === "custom" ? "No aircraft on your custom list. Check the ones you want to track." : "No aircraft match this filter."}</div>`;
  }
  for (const s of order) {
    const untracked = !hasHex(s.fl);
    const g = untracked ? "Can't be tracked" : GRP[s.c.code];
    if (g !== lastGrp) {
      h += `<div class="grp">${g}</div>`;
      lastGrp = g;
    }
    const a = s.a;
    let det = "";
    const seenCard = s.c.lastSeen && a && a.lat != null && a.lon != null ? lastSeenCard(s.c.code === "base", a.lat, a.lon) : null;
    if (seenCard) det = seenCard.detail;
    else if (a && a.lat != null && a.lon != null) {
      const alt = a.alt === "ground" ? "GND" : a.alt != null ? mslText(a.alt) : "—";
      const gs = typeof a.gs === "number" ? Math.round(a.gs) + " kt" : "—";
      det = `${a.lat.toFixed(3)}, ${a.lon.toFixed(3)} · ${alt} · ${gs} · pos ${fmtAge(a.age)} ago`;
      if (s.c.code === "fire") {
        det += ` · ${s.c.d!.toFixed(1)} NM from incident`;
        if (s.c.fire && s.c.fire.irwin) det += ` · IRWIN ${esc(shortIrwin(s.c.fire.irwin))}`;
      }
      if (s.c.code === "air") {
        const dst = destETA(a, s.fl, s.fl.h);
        if (dst && dst.working) {
          det += ` · 🔴 working ${esc(dst.name)} fire · ${Math.round(dst.d)} NM${dst.irwin ? " · IRWIN " + esc(shortIrwin(dst.irwin)) : ""}`;
        } else if (dst) {
          det += ` · ${dst.lowConf ? "?" : "→"} ${dst.type === "base" ? dst.code + " " + esc(dst.name) : esc(dst.name) + " fire"} · ${Math.round(dst.d)} NM · ETA ${dst.etaLo}–${dst.etaHi} min (${dst.etaClock}${dst.etaZone ? " " + dst.etaZone : ""})${dst.lowConf ? " · low conf" : ""}`;
        } else {
          if (s.c.nf) det += ` · nearest fire ${esc(s.c.nf.item.n)} ${Math.round(s.c.nf.d)} NM`;
          if (s.c.nb) det += ` · nearest base ${s.c.nb.item.c} ${Math.round(s.c.nb.d)} NM`;
        }
      }
      if (s.c.code === "gndoff" && s.c.nb) det += ` · nearest base ${s.c.nb.item.c} ${Math.round(s.c.nb.d)} NM`;
    } else if (!hasHex(s.fl)) {
      det = "";
    } else det = "No signal recorded since we started tracking it. It may be shut down, blocked from public tracking, or out of coverage.";
    const watching = customIds.has(watchKey(s.fl)) || customIds.has(s.fl.id);
    h += `<div class="arow ${selHex === s.fl.h ? "sel" : ""}" data-h="${s.fl.h}" data-id="${esc(s.fl.id)}">
        <div class="tno"><div class="n">${esc(boardTitle(s.fl))}</div><div class="cls">${esc(classLine(s.fl))}</div>${sharedCrewHTML(s.fl)}
        ${fleetStatusText(s.fl, !!(s.a && s.a.alt !== "ground" && s.c.code !== "base" && s.c.code !== "gndoff")) ? `<div class="cls">${esc(fleetStatusText(s.fl, !!(s.a && s.a.alt !== "ground" && s.c.code !== "base" && s.c.code !== "gndoff")))}</div>` : ""}
        <button class="histbtn" data-hh="${s.fl.h || ""}" data-id="${esc(s.fl.id)}">HIST</button>
        <button class="watchbtn${watching ? " on" : ""}" data-watchrow="${esc(watchKey(s.fl))}" title="Add to custom watchlist">${watching ? "WATCHING" : "WATCH"}</button></div>
      <div class="amain">
        <div class="aline1">${seenCard ? seenCard.chips : `<span class="st ${s.c.code}">${untracked ? "NOT TRACKED" : s.c.code === "fire" ? "ON FIRE TRAFFIC" : s.c.code === "base" ? "AT BASE" : s.c.code === "air" ? "AIRBORNE" : s.c.code === "gndoff" ? "GND OFF-BASE" : "NO SIGNAL"}</span>`}
        ${kindChip(s.fl)}${tankerMapTag(s.fl, s.a)}<span class="where">${esc(untracked ? NO_TRACKING : s.c.label)}</span></div>
        <div class="adet">${det}</div>
        <div class="aop">${s.fl.r ? esc(s.fl.r) + " · " : ""}${esc(s.fl.t)} · ${esc(s.fl.o)}</div>
        ${offCardHTML(s.fl)}
        ${leadFlagHTML(s.fl)}
        ${crewCardHTML(s.fl)}
        ${tankerMapHTML(s.fl, s.a)}
      </div></div>`;
  }
  $("stat").innerHTML = "";
  const bare = rosterPilots.filter((p) => !p.r && !p.h);
  if ((fleetFilter === "lead" || fleetFilter === "all") && bare.length) {
    const bareNames = disambiguateNames(bare.map((p) => ({ name: p.leadShow || p.id, orgWord: orgWord(pilotOrg(p.id), p.id), initials: [p.first, p.last].filter(Boolean).join("") })));
    h += `<details class="barenote"><summary>Lead pilots with no aircraft (${bare.length})</summary>${bare.map((p, index) => `<div class="ednote">${esc(bareNames[index])} · ${esc([p.first, p.last].filter(Boolean).join(" ") || "no initials")} · ${esc(p.ms || "not set")} <button type="button" class="histbtn" data-pilot-legs="${esc(p.id)}">Legs</button></div>`).join("")}</details>`;
  }
  const bareWasOpen = !!document.querySelector<HTMLDetailsElement>("details.barenote")?.open || bareListOpen;
  $("list").innerHTML = h;
  const bareBox = document.querySelector<HTMLDetailsElement>("details.barenote");
  if (bareBox) {
    bareBox.open = bareWasOpen;
    bareBox.addEventListener("toggle", () => { bareListOpen = bareBox.open; });
  }
  document.querySelectorAll(".arow").forEach((el) => {
    (el as HTMLElement).onclick = () => {
      const hex = (el as HTMLElement).dataset.h || "";
      if (!hex) return;
      selHex = hex === selHex ? null : hex;
      selBase = null;
      render();
      if (selHex && mapReady && map) {
        const s = fleetStates().find((x) => x.fl.h === selHex);
        if (s && s.a && s.a.lat != null) map.panTo([s.a.lat, s.a.lon as number]);
      }
    };
  });
  document.querySelectorAll(".histbtn").forEach((b) => {
    if ((b as HTMLElement).dataset.pilotLegs) return;
    (b as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      const hex = (b as HTMLElement).dataset.hh as string;
      const id = (b as HTMLElement).dataset.id as string;
      showHistory(hex, id);
    };
  });
  document.querySelectorAll("[data-watchrow]").forEach((b) => {
    (b as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      toggleWatch((b as HTMLElement).dataset.watchrow as string);
    };
  });
  drawMap(null);
}

function tacWhere(st: FleetState): TacPlace {
  const c = st.c;
  if (c.seen) return tacLastSeenPlace(c.seen, c.code === "base" && c.base ? c.base : null, c.nb?.item ?? null);
  if (c.code === "base" && c.base) return { where: c.label, atBase: c.base.c, area: c.base.g, near: c.base.c };
  if (st.a && st.a.lat != null && st.a.lon != null) {
    const place = c.place ?? placeOf(st.a.lat, st.a.lon);
    const nb = place.near;
    if (!nb) return { where: c.label, atBase: null, area: place.region, near: place.code, outside: !place.region, worded: true };
    let where = c.label;
    if (c.code === "air" || c.code === "gndoff") where = `${c.label} · nearest ${nb.item.c} ${Math.round(nb.d)} NM`;
    const field = c.code === "gndoff" ? airportAt(st.a.lat, st.a.lon, AT_BASE_NM) : null;
    return { where, atBase: null, area: nb.item.g ?? null, near: field ?? nb.item.c };
  }
  const recorded = lastSeenFor(st.fl);
  if (recorded?.status === "never recorded") return tacLastSeenPlace(recorded, null, null);
  return { where: c.label, atBase: null, area: null, near: null };
}

function shipDuty(fl: Tail, a: AcRec | null) {
  const tz = a && a.lat != null && a.lon != null ? shipZone(a.lat, a.lon) : undefined;
  const d = dutyStatus(fl, new Date(), tz);
  const status = statusText(fl) || d.duty;
  const blocked = fl.ms === "mech" || fl.ms === "ua" || fl.ms === "do" || fl.ms === "c" || fl.ms === "tvl";
  return { daysOff: d.dayOff || blocked, duty: status, onMap: !blocked && !d.dayOff && d.federal === "open", onContract: !d.dayOff && d.states.length > 0 };
}

function tacRows(): { bases: TacBaseRow[]; ships: TacShip[] } {
  const now = new Date();
  const bases: TacBaseRow[] = B.map((b) => {
    const tz = zone(b.la, b.lo);
    const status = mapStatus(b, now, tz);
    return {
      code: b.c,
      name: b.n,
      gacc: b.g,
      status: status === "open" ? "open" : status === "closed" ? "closed" : status === "missing" ? "missing" : null,
      statusText: status === "missing" ? datesNotLoaded(now, tz) : null,
      map: mapDatesLabel(b, now, tz),
      seatOnly: seatOnly(b),
    };
  });
  const ships: TacShip[] = fleetStates().map((st) => {
    const place = tacWhere(st);
    const duty = shipDuty(st.fl, st.a);
    return {
      id: st.fl.id,
      label: boardTitle(st.fl),
      reg: st.fl.r,
      type: st.fl.t,
      daysOff: duty.daysOff,
      duty: duty.duty,
      onMap: duty.onMap,
      onContract: duty.onContract,
      ...place,
      kind: st.c.code === "lastseen" ? "nosig" : st.c.code,
      fleet: kindOf(st.fl),
      live: !st.c.lastSeen && !!st.a && st.a.lat != null && st.c.code !== "nosig",
    };
  });
  return { bases, ships };
}

function statusBits(status: TacBaseRow["status"]): { text: string; cls: string } {
  if (status === "open") return { text: "Open", cls: "open" };
  if (status === "closed") return { text: "Closed", cls: "shut" };
  if (status === "missing") return { text: datesNotLoaded(), cls: "muted" };
  return { text: "No MAP", cls: "muted" };
}

function tacShipLine(s: TacShip, airport: boolean): string {
  const fl = F.find((f) => f.id === s.id);
  return tacShipHTML(s, airport, (fl ? leadFlagHTML(fl) : "") + (fl ? offTagHTML(fl) : ""));
}

type LeadSeat = { id?: string; initials?: string; other?: boolean; known?: boolean; kind?: string };
type LeadCrew = { id?: string; setup?: number; seats?: Record<string, LeadSeat>; shown?: string; enteredDay?: string; members?: string[]; fromOld?: boolean };
type LeadPageData = {
  id: string;
  version: number;
  fleetVersion?: number;
  profile: Record<string, unknown>;
  crew: LeadCrew | null;
  suggested?: LeadCrew | null;
  oldCrew?: { pic?: string; aits?: string; instructor?: string; aitsTrainee?: string } | null;
  aits?: string[];
  fleet: { id: string; r?: string; h?: string; q?: Tail["q"]; trainFor?: string; leadShow?: string; withPilot?: string; leadTrainee?: boolean; org?: string; flyingFor?: string; first?: string; last?: string }[];
  planes?: { id: string; r: string; h?: string; t?: string; pilotId?: string; leadShow?: string; off?: boolean; offWhy?: string }[];
  qualsChanged?: string;
  row?: Tail;
};
let leadPageData: LeadPageData | null = null;
let leadLoading = "";
let leadMonth = phoneDay().slice(0, 7);
let leadStatusPick = "av";
let leadRangeStart = "";
let leadDays: Record<string, string> = {};
let leadBaseDays: Record<string, string> = {};
let leadUndo: Record<string, string>[] = [];
let leadRedo: Record<string, string>[] = [];
let leadSetupPick = 1;
let leadSeats: Record<string, LeadSeat> = {};
let leadShownPick = "";
let leadDetailsOpen = false;
let leadDetailsKey = "";
let rosterLogOpen = false;
let leadCrewBase = "";
let leadAskDays: string[] | null = null;

function leadOpen(): boolean {
  if (edPlane) return false;
  if (edKind === "pilots" && edDraft) return true;
  const row = edDraft && edKind === "fleet" ? (edDraft as Tail) : null;
  return !!row && isLeadPage(row);
}

function planeOpen(): boolean {
  return edKind === "fleet" && edPlane && !!edDraft;
}

function watchKey(fl: Tail): string {
  if (fl.k === "lead" && fl.role !== "hlco") return String(fl.aircraftId || fl.r || fl.id);
  return fl.id;
}

function spokenPilot(id: string): string {
  const pilot = rosterPilots.find((row) => row.id === id);
  return (pilot && pilot.leadShow) || leadShown({ id, k: "lead", leadRole: "leadplane" });
}

function historyFallback(fl: Tail): string {
  if (fl.k === "lead" && fl.role !== "hlco" && (fl.loose || !fl.pilotId)) return fl.r || fl.aircraftId || fl.id;
  return fl.id;
}

function sharedCrewHTML(fl: Tail): string {
  if (!fl.crewMate) return "";
  const mate = rosterPilots.find((row) => row.id === fl.crewMate);
  const mateWords = mate
    ? leadShown({ id: mate.id, k: "lead", leadRole: mate.leadTrainee ? "training" : "leadplane", leadTrainee: !!mate.leadTrainee, leadOrg: { org: mate.org, flyingFor: mate.flyingFor } })
    : fl.crewMate;
  return `<div class="cls">${esc(boardTitle(fl))} and ${esc(mateWords)}</div>`;
}

function pilotOrg(id: string) {
  const pilot = rosterPilots.find((row) => row.id === id);
  return { org: (pilot && pilot.org) || defaultOrg(id), flyingFor: pilot && pilot.flyingFor };
}

function clearMoveAsk() {
  leadMoveAsk = null;
  leadAirPick = "";
  planePilotPick = "";
}

function boardTitle(fl: Tail): string {
  if (fl.k === "lead" && fl.role !== "hlco") {
    if (fl.loose || !fl.pilotId) return fl.r || fl.id;
    const name = fl.leadShow || leadShown(fl);
    const twins = F.filter((row) => row.k === "lead" && row.role !== "hlco" && row.pilotId && !row.loose && (row.leadShow || leadShown(row)) === name);
    if (twins.length < 2) return name;
    const pilot = rosterPilots.find((row) => row.id === fl.pilotId);
    const org = orgWord({ org: pilot && pilot.org, flyingFor: pilot && pilot.flyingFor }, fl.pilotId || fl.id);
    return name + (org ? " · " + org : "");
  }
  return fl.k === "lead" ? leadShown(fl) : fl.id;
}

function migrateWatchIds(ids: Iterable<string>): Set<string> {
  const next = new Set<string>();
  for (const id of ids) {
    const byKey = F.find((row) => watchKey(row) === id || row.id === id);
    if (byKey) {
      next.add(watchKey(byKey));
      continue;
    }
    const byPilot = F.find((row) => row.pilotId === id || row.id === id);
    if (byPilot) {
      next.add(watchKey(byPilot));
      continue;
    }
    next.add(id);
  }
  return next;
}

async function loadLeadPage(id: string) {
  const r = await apiFetch("/api/lead?id=" + encodeURIComponent(id) + "&day=" + encodeURIComponent(phoneDay()), { cache: "no-store", headers: editorHeaders() });
  if (r.status === 401) {
    lockEditorSession();
    throw new Error("lead");
  }
  if (!r.ok) throw new Error("lead");
  const page = (await r.json()) as LeadPageData;
  if (planeOpen() || edKey !== id) return;
  leadPageData = page;
  const days = (page.profile.days || {}) as Record<string, string>;
  leadDays = { ...days };
  leadBaseDays = { ...days };
  leadUndo = [];
  leadRedo = [];
  leadRangeStart = "";
  leadAskDays = null;
  const startCrew = page.crew || page.suggested;
  leadSetupPick = startCrew && startCrew.setup ? startCrew.setup : page.oldCrew ? 0 : 1;
  leadSeats = startCrew && startCrew.seats ? structuredClone(startCrew.seats) : leadSetupPick ? defaultSeats(leadSetupPick, id, leadKind()) : {};
  const counted = startCrew ? countLead({ setup: leadSetupPick, seats: leadSeats }, Object.fromEntries((page.fleet || []).map((item) => [item.id, item]))) : { role: "" };
  leadShownPick = startCrew ? openShownPick((page.crew && page.crew.shown) || startCrew.shown || "", { setup: leadSetupPick, seats: leadSeats, shown: "" }, counted.role) : "";
  leadCrewBase = JSON.stringify({ setup: leadSetupPick, seats: leadSeats, shown: leadShownPick });
  leadMonth = phoneDay().slice(0, 7);
}

function leadChangedDays() {
  const keys = new Set([...Object.keys(leadDays), ...Object.keys(leadBaseDays)]);
  const rev = ((leadPageData && leadPageData.profile.dayRev) || {}) as Record<string, number>;
  const out = [];
  for (const day of keys) {
    if ((leadDays[day] || "") !== (leadBaseDays[day] || "")) out.push({ day, status: leadDays[day] || "", version: Number(rev[day] || 0) });
  }
  return out;
}

function leadKind(): "qualified" | "trainee" | "asmTrainee" {
  const row = (leadPageData && leadPageData.row) || (edDraft as Tail | null);
  const q = (row && row.q) || {};
  if (q.asmT && !q.asm && q.lead) return "asmTrainee";
  if ((q.leadT || q.training) && !q.lead) return "trainee";
  if (leadPageData && leadPageData.crew && traineeHere()) return "trainee";
  return "qualified";
}

function traineeHere() {
  const crew = leadPageData && leadPageData.crew;
  const id = edKey || "";
  if (!crew || !crew.setup || !crew.seats) return false;
  const spec = SETUPS.find((item) => item.id === crew.setup);
  return !!spec && spec.seats.some((seat) => seat.trainee && crew.seats && crew.seats[seat.key] && crew.seats[seat.key].id === id);
}

function leadChoices(): { setup: number; words: string }[] {
  const kind = leadKind();
  if (kind === "trainee") return [{ setup: 1, words: "No trainer with me today" }, { setup: 2, words: "I'm watching" }, { setup: 3, words: "I'm flying" }];
  if (kind === "asmTrainee") return [{ setup: 1, words: "Just me" }, { setup: 7, words: "ASM, I'm the pilot trainee" }];
  return SETUPS.map((item) => ({ setup: item.id, words: item.id + ". " + item.name }));
}

function leadEditorHTML(): string {
  const t = edDraft as Tail;
  if (edNew && !t.id) {
    return `<form class="edform" id="edRecord"><div class="edstick"><h2>New Lead pilot</h2><button type="button" class="edsave" id="edSave">Save</button><div id="edErr" class="ederr"></div></div>
      <div class="edbox"><span class="ednum">1</span><div><h3>My number</h3><input data-f="id" placeholder="Lead number"></div></div>
      <input type="hidden" data-f="k" value="lead"><input type="hidden" data-f="r" value=""><input type="hidden" data-f="h" value=""><input type="hidden" data-f="t" value=""><input type="hidden" data-f="o" value=""><input type="hidden" data-f="g" value="0">
    </form>`;
  }
  if (!leadPageData || leadPageData.id !== t.id) {
    if (leadLoading !== t.id) {
      leadLoading = t.id;
      void loadLeadPage(t.id).then(() => { leadLoading = ""; renderEditor(); }).catch(() => { leadLoading = ""; });
    }
    return `<form class="edform" id="edRecord"><div class="edstick"><h2>${esc(t.id)}</h2><div id="edErr" class="ederr"></div>${saveButtons("fleet")}</div><p class="ednote">Loading the Lead page…</p></form>`;
  }
  const profile = leadPageData.profile;
  const livePlane = F.find((item) => item.id === t.id || item.pilotId === t.id);
  const pilotNow = rosterPilots.find((item) => item.id === t.id);
  const sharedAir = livePlane && livePlane.withPilot ? (F.find((item) => item.pilotId === livePlane.withPilot || item.id === livePlane.withPilot) || null) : null;
  const row = livePlane
    ? { ...livePlane, r: livePlane.r || (pilotNow && pilotNow.r) || (sharedAir && sharedAir.r) || "", h: livePlane.h || (pilotNow && pilotNow.h) || (sharedAir && sharedAir.h) || "" }
    : { ...t, r: (pilotNow && pilotNow.r) || "", h: (pilotNow && pilotNow.h) || "", q: (pilotNow && pilotNow.q) || t.q, leadShow: (pilotNow && pilotNow.leadShow) || t.leadShow };
  const shown = leadShown(row);
  const org = String(profile.org || defaultOrg(t.id));
  const locMode = profile.locMode === "set" ? "set" : "auto";
  const locText = String(profile.locText || "");
  const seen = lastSeenFor(row);
  const track = seen ? lastSeenLabel(seen, seen.code ? (B.find((base) => base.c === seen.code) || {}).n : null) : "Tracking has no place yet.";
  const gaccMode = profile.gaccMode === "set" ? "set" : "auto";
  const autoGacc = autoGaccName(locMode === "set" ? locText : (seen && seen.code) || "");
  const spec = SETUPS.find((item) => item.id === leadSetupPick);
  const kind = leadKind();
  const trainerChooses = (leadSetupPick === 3 || leadSetupPick === 7) && (kind === "trainee" || kind === "asmTrainee");
  const qualified = spec ? qualifiedId(leadSetupPick, leadSeats) : t.id;
  const canChoose = (leadSetupPick === 3 || leadSetupPick === 7) && qualified === t.id;
  const pilots = [...leadPageData.fleet].sort((a, b) => compareLeadNumbers(a.id, b.id));
  const aits = leadPageData.aits || [];
  const seatHTML = spec ? spec.seats.map((seat) => {
    const who = leadSeats[seat.key] || {};
    const options = seat.kind === "pilot"
      ? `<option value="">Pick</option>${pilots.map((item, index) => `<option value="${esc(item.id)}"${who.id === item.id ? " selected" : ""}>${esc(seatPilotNames(pilots)[index])}</option>`).join("")}<option value="other"${who.other ? " selected" : ""}>Other</option>`
      : `<option value="">Pick</option>${aits.map((item) => `<option value="${esc(item)}"${who.initials === item && !who.other ? " selected" : ""}>${esc(item)}</option>`).join("")}<option value="other"${who.other ? " selected" : ""}>Other</option>`;
    return `<div class="leadseat"><label>${esc(seatLabel(leadSetupPick, seat.key))}<select data-seat="${seat.key}" data-kind="${seat.kind}">${options}</select></label><input data-seat-other="${seat.key}" maxlength="16" placeholder="Initials or a Lead number" value="${esc(who.other ? who.initials || who.id || "" : "")}" ${who.other ? "" : "hidden"}></div>`;
  }).join("") : "";
  const warn = seatWarning(leadSetupPick, leadSeats, Object.fromEntries(pilots.map((item) => [item.id, item])));
  const quals = QUAL_KEYS.filter((key) => row.q && row.q[key as keyof typeof row.q]).map((key) => `<span class="leadtag">${esc(QUAL_WORDS[key])}</span>`).join("") || "None entered";
  const train = row.trainFor === "asm" ? "ASM" : row.trainFor === "lead" ? "Leadplane" : "Not set";
  const withPilot = row.withPilot || (leadPageData.row && leadPageData.row.withPilot) || "";
  const other = withPilot ? (F.find((item) => item.id === withPilot) || null) : null;
  const statusWords = row.ms ? ((DAY_STATUS[row.ms] && DAY_STATUS[row.ms].words) || (STATUS[row.ms] && STATUS[row.ms].words) || row.ms) : "not set";
  const bases = [...B].sort((a, b) => a.n.localeCompare(b.n));
  const planes = [...(leadPageData.planes || [])];
  const planeChoices = planes.slice().sort((a, b) => Number(!!a.pilotId) - Number(!!b.pilotId) || String(a.r).localeCompare(String(b.r)));
  const currentAir = leadAirPick === "none" ? "" : (leadAirPick || row.r || "");
  const mate = row.crewMate || withPilot;
  const mateRow = mate ? F.find((item) => item.id === mate) || null : null;
  return `<form class="edform leadpage" id="edRecord">
    <div class="edstick">
      <div class="edtitle"><p id="leadBig">${esc(shown)}</p>
      <p class="ednote" id="leadSum">Today: ${esc(statusWords)} · ${esc(row.r || "no aircraft")} · ${esc(locMode === "set" ? locText : track)}${trainingFlight(leadSetupPick) ? " · Training" : ""}</p></div>
      <button type="button" class="edsave" id="edSave">Save</button>
      <div id="edErr" class="ederr"></div>
    </div>
    ${offSwitchHTML(row)}
    ${mate ? `<p class="ednote">${esc(mateRow ? leadShown(mateRow) : mate)} says you're flying together today. <button type="button" id="leadNotWith">Not with them</button></p>` : ""}
    ${leadPageData.oldCrew ? `<p class="ednote">Old crew: ${esc([leadPageData.oldCrew.pic, leadPageData.oldCrew.aits, leadPageData.oldCrew.instructor, leadPageData.oldCrew.aitsTrainee].filter(Boolean).join(", "))}. Pick a setup. Nobody was dropped.</p>` : ""}
    <div class="edcols"><div class="edcol">
    <div class="edbox"><span class="ednum">1</span><div><h3>My number</h3><div id="leadMine">${esc(boxOneOwn(t.id, row, shown))}${String(leadShownPick).split(":")[0] && String(leadShownPick).split(":")[0] !== t.id ? `<div class="ednote">Flying today as ${esc(shown)}</div>` : ""}</div><p class="ednote">Pick a different Lead from the list.</p></div></div>
    <div class="edbox"><span class="ednum">2</span><div><h3>Name</h3><div class="twoin"><input id="leadFirst" maxlength="1" aria-label="First" value="${esc(String(profile.first || ""))}"><input id="leadLast" maxlength="1" aria-label="Last" value="${esc(String(profile.last || ""))}"></div><p class="ednote">Initials only until logins are ready.</p></div></div>
    <div class="edbox"><span class="ednum">3</span><div><h3>Phone</h3><input disabled placeholder="Comes with logins"></div></div>
    <div class="edbox"><span class="ednum">4</span><div><h3>Email</h3><input disabled placeholder="Comes with logins"></div></div>
    <div class="edbox"><span class="ednum">5</span><div><h3>Organization or company</h3><select id="leadOrg">${Object.entries(ORGS).map(([key, item]) => `<option value="${key}"${org === key ? " selected" : ""}>${esc(item.words)}</option>`).join("")}</select>
      <div id="leadCo" ${org === "contract" ? "" : "hidden"}><input id="leadCompany" maxlength="60" aria-label="Company name" value="${esc(String(profile.company || ""))}"><label>Flying for<select id="leadFly">${["fs", "blm", "cal", "ak"].map((key) => `<option value="${key}"${(profile.flyingFor || "fs") === key ? " selected" : ""}>${esc(ORGS[key].words)}</option>`).join("")}</select></label></div></div></div>
    <div class="edbox"><span class="ednum">6</span><div><h3>Quals</h3>${qualsTableHTML(row.q || {})}<p class="ednote">${leadPageData.qualsChanged ? "Quals last changed " + esc(monthDay(leadPageData.qualsChanged)) + "." : ""}</p><label class="edcheck"><input type="checkbox" data-f="leadMatch"${t.leadMatch === false ? "" : " checked"}> Use in Lead/ASM matching</label></div></div>
    <div class="edbox"><span class="ednum">7</span><div><h3>Aircraft</h3><select id="leadAir"><option value="none"${!currentAir ? " selected" : ""}>No aircraft</option>${(() => {
      const holderNames = disambiguateNames(planeChoices.map((item) => ({ name: item.pilotId && item.pilotId !== t.id ? (item.leadShow || item.pilotId) : "", orgWord: orgWord(pilotOrg(item.pilotId || ""), item.pilotId || ""), initials: "" })));
      return planeChoices.map((item, index) => {
      const who = item.pilotId && item.pilotId !== t.id ? ("with " + (holderNames[index] || item.leadShow || item.pilotId)) : "free";
      const off = item.off ? " · Unavailable" : "";
      return `<option value="${esc(item.r)}"${item.r === currentAir ? " selected" : ""}>${esc(item.r)} · ${esc(item.t || "leadplane")} · ${esc(who)}${off}</option>`;
    }).join("");
    })()}<option value="other">Other</option></select><input id="leadAirOther" placeholder="Type the N-number" hidden>
    <div class="twoin airacts"><button type="button" id="leadNotFlying">Not flying it</button>${currentAir ? `<button type="button" id="leadOpenPlane">Open ${esc(currentAir)}'s page</button>` : ""}</div>
    <div id="leadMoveAsk" class="ednote" ${leadMoveAsk ? "" : "hidden"}>${leadMoveAsk ? esc(leadMoveAsk.error) + `<div class="twoin"><button type="button" id="leadMoveYes">${esc(leadMoveAsk.yes)}</button><button type="button" id="leadMoveNo">Cancel</button></div>` : ""}</div>
    <p class="ednote" id="leadAirHelp">The aircraft picked stays until you change it.</p></div></div>
    <div class="edbox"><span class="ednum">8</span><div><h3>Location</h3><select id="leadLoc"><option value="auto"${locMode === "auto" ? " selected" : ""}>Automatic</option>${bases.map((base) => `<option value="${esc(base.c)}"${locMode === "set" && locText === base.c ? " selected" : ""}>${esc(base.n)} (${esc(base.c)})</option>`).join("")}<option value="other"${locMode === "set" && locText && !bases.some((base) => base.c === locText) ? " selected" : ""}>Other</option></select><input id="leadLocOther" maxlength="40" value="${esc(locMode === "set" && locText && !bases.some((base) => base.c === locText) ? locText : "")}" ${locMode === "set" && locText && !bases.some((base) => base.c === locText) ? "" : "hidden"}><p class="ednote">A hand-set location is a note only. ${seen ? "Tracking says " + esc(track) + "." : "Tracking has no place yet."}</p></div></div>
    <div class="edbox"><span class="ednum">9</span><div><h3>Assigned GACC</h3><select id="leadGacc"><option value=""${gaccMode === "auto" ? " selected" : ""}>Automatic: ${esc(autoGacc)}</option>${GACCS.map((g) => `<option value="${esc(g.code)}"${gaccMode === "set" && profile.gacc === g.code ? " selected" : ""}>${esc(g.name)}</option>`).join("")}<option value="other"${gaccMode === "set" && profile.gacc === "other" ? " selected" : ""}>Other</option></select></div></div>
    </div><div class="edcol">
    <div class="edbox"><span class="ednum">10</span><div><h3>Who's on board</h3>
      <select id="leadSetup">${leadPageData.oldCrew && !leadSetupPick ? `<option value="" selected>Pick a setup</option>` : ""}${leadChoices().map((item) => `<option value="${item.setup}"${leadSetupPick === item.setup ? " selected" : ""}>${esc(item.words)}</option>`).join("")}</select>
      <div id="leadSeats">${seatHTML}</div>
      <p class="ednote" id="leadWarn">${esc(warn)}</p>
      <p class="ednote">An AITS picked from initials already in the app counts as qualified. An AITS typed through Other is not counted until someone else has saved them.</p>
      ${leadPageData.crew && leadPageData.crew.enteredDay ? `<p class="ednote">Crew entered ${esc(monthDay(leadPageData.crew.enteredDay))}.</p>` : ""}</div></div>
    <div class="edbox"><span class="ednum">11</span><div><h3>Number shown on the aircraft</h3><div id="leadWho">${kind === "qualified" ? pilotChoiceHTML(t.id) : `<span>${esc(shown)}</span>`}</div><p class="ednote">${trainerChooses || kind !== "qualified" ? "Your trainer chooses this." : "You choose what everyone sees."}</p></div></div>
    <div class="edbox full leaddays"><div class="edboxhead"><span class="ednum">12</span><h3>My days</h3></div><div>
      <div class="twoin" id="leadStatuses">${Object.entries(DAY_STATUS).map(([key, item]) => `<button type="button" class="leadst" data-dayst="${key}" aria-pressed="${leadStatusPick === key ? "true" : "false"}" style="background:${item.color};color:#fff">${esc(item.words)}</button>`).join("")}<button type="button" class="leadst" data-dayst="" aria-pressed="${leadStatusPick === "" ? "true" : "false"}" style="border:1px dashed var(--ink)">Erase days</button></div>
      <p id="leadTip" class="leadtip"></p>
      <div id="leadAsk" class="twoin" hidden><button type="button" id="leadYes">Yes, do it</button><button type="button" id="leadNo">Cancel</button></div>
      <div class="twoin"><button type="button" id="leadUndo">Undo</button><button type="button" id="leadRedo">Redo</button></div>
      <div class="leadmonthbar"><button type="button" id="leadYearBack" aria-label="Back a year">«</button><button type="button" id="leadMonthBack" aria-label="Back a month">‹</button><span id="leadMonth">${esc(monthTitle(leadMonth))}</span><button type="button" id="leadMonthNext" aria-label="Next month">›</button><button type="button" id="leadYearNext" aria-label="Next year">»</button></div>
      <div class="leadcal" id="leadCal"></div>
      <button type="button" id="leadToday" style="width:100%">Go to today</button>
      <p class="ednote" id="leadDayMsg">${leadChangedDays().length ? "Not saved yet" : ""}</p></div></div>
    <div class="edbox full"><div class="edboxhead"><span class="ednum">13</span><h3>Legs</h3></div><div id="leadLegs"><p class="ednote">Loading legs…</p></div></div>
    <input type="hidden" data-f="id" value="${esc(t.id)}">
    <input type="hidden" data-f="k" value="lead">
    <input type="hidden" data-f="t" value="${esc(t.t || "")}">
    <input type="hidden" data-f="sil" value="${esc(t.sil || "")}">
    <input type="hidden" data-f="o" value="${esc(t.o || "")}">
    <input type="hidden" data-f="h" value="${esc(t.h || "")}">
    <input type="hidden" data-f="spd" value="${t.spd != null ? esc(String(t.spd)) : ""}">
    </div></div>
    <div class="edend"><button type="button" class="edsave" id="edSaveBottom">Save</button><div id="edErrBottom" class="ederr"></div>${edNew ? "" : `<button type="button" class="edquiet" id="edRemove">Remove from Tanker TV</button>`}</div>
    <input type="hidden" data-f="r" value="${esc(t.r)}">
    <input type="hidden" data-f="g" value="${esc(String(t.g || 0))}">
    <input type="hidden" data-f="hb" value="${esc(t.hb || "")}">
    <input type="hidden" data-f="src" value="${esc(t.src || "")}">
  </form>`;
}

function offSwitchHTML(row: { off?: boolean; offWhy?: string; offUntil?: string }): string {
  return `<div class="edoff"><label class="edcheck"><input type="checkbox" id="edOff"${row.off ? " checked" : ""}> Unavailable</label>
    <div class="edwhy" id="edOffWhy" ${row.off ? "" : "hidden"}><label>Why? You can leave this blank.<textarea id="edOffText" maxlength="500">${esc(row.offWhy || edOffKept)}</textarea></label>
    <p class="ednote" id="edOffLeft"></p>
    <p class="ednote">Shows on the card until you uncheck the box. Everyone in Tanker TV can see it.</p>
    ${row.offUntil ? `<p class="ednote">Ends ${esc(monthDay(row.offUntil))}</p>` : ""}</div></div>`;
}

let edOffKept = "";
let saveFromBottom = false;

function qualsTableHTML(q: Tail["q"]): string {
  const rows: [string, string, string][] = [["lead", "Leadplane", "leadT"], ["asm", "ATP/ASM", "asmT"], ["maffs", "MAFFS", "maffsT"], ["evaluator", "Mission evaluator", "evaluatorT"], ["finalEvaluator", "Mission final evaluator", "finalEvaluatorT"]];
  const body = rows.map(([key, words, tkey]) => `<div class="qrow"><span>${esc(words)}</span><button type="button" data-q="${key}" data-qt="q" aria-pressed="${q && q[key as keyof typeof q] ? "true" : "false"}">Q</button><button type="button" data-q="${tkey}" data-qt="t" aria-pressed="${q && q[tkey as keyof typeof q] ? "true" : "false"}" aria-label="${esc(words)}, trainee">T</button></div>`).join("");
  const anyT = !!(q && (q.leadT || q.asmT || q.maffsT || q.evaluatorT || q.finalEvaluatorT));
  return `<div class="qtable"><div class="qrow qhead"><span></span><span>Qualified</span><span>Trainee</span></div>${body}</div>
    <div class="edchecks"><label class="edcheck"><input type="checkbox" data-f="q_stateInstructorOnly"${q && q.stateInstructorOnly ? " checked" : ""}> Instructor for state pilots only</label>
    <label class="edcheck"><input type="checkbox" data-f="q_training"${q && (q.training || anyT) ? " checked" : ""} ${anyT ? "disabled" : ""}> In training</label>
    <label class="edcheck"><input type="checkbox" data-f="q_recurrentDue"${q && q.recurrentDue ? " checked" : ""}> Recurrent training due</label></div>
    <p class="ednote">In training turns on by itself when any T is picked.</p>`;
}

function hyphenSpoken(id: string, row: Tail) {
  const num = id.replace(/^[A-Z]-/i, "");
  const spoken = num.length >= 2 ? num[0] + "-" + num.slice(1) : num;
  return "Lead " + spoken + (row.leadTrainee ? "T" : "");
}

function boxOneOwn(id: string, row: Tail, shown: string) {
  const own = hyphenSpoken(id, row);
  const shownId = String(leadShownPick || "").split(":")[0];
  if (shownId && shownId !== id) return own;
  return shown && shown !== own && !shown.endsWith("T") ? shown : own;
}

function leadProfiles() {
  const profiles: Record<string, { org?: string; flyingFor?: string }> = {};
  for (const item of leadPageData?.fleet || []) profiles[item.id] = { org: item.org || defaultOrg(item.id), flyingFor: item.flyingFor || "fs" };
  if (leadPageData) profiles[leadPageData.id] = { org: String(leadPageData.profile.org || defaultOrg(leadPageData.id)), flyingFor: String(leadPageData.profile.flyingFor || "fs") };
  const org = (document.getElementById("leadOrg") as HTMLSelectElement | null)?.value;
  const fly = (document.getElementById("leadFly") as HTMLSelectElement | null)?.value;
  if (leadPageData && org) profiles[leadPageData.id] = { org, flyingFor: fly || profiles[leadPageData.id].flyingFor || "fs" };
  return profiles;
}

function seatPilotName(item: { id: string; q?: Tail["q"]; leadTrainee?: boolean; first?: string; last?: string }) {
  const liveFirst = item.id === edKey ? (document.getElementById("leadFirst") as HTMLInputElement | null)?.value : "";
  const liveLast = item.id === edKey ? (document.getElementById("leadLast") as HTMLInputElement | null)?.value : "";
  const first = String(liveFirst || item.first || "").trim();
  const last = String(liveLast || item.last || "").trim();
  const trainee = !!(item.leadTrainee || (item.q && item.q.leadT && !item.q.lead));
  return seatListName(item.id, leadSetupPick || 1, leadProfiles()[item.id] || { org: defaultOrg(item.id) }, first + last, trainee);
}

function seatPilotNames(items: { id: string; q?: Tail["q"]; leadTrainee?: boolean; first?: string; last?: string; org?: string; flyingFor?: string }[]) {
  const raw = items.map((item) => seatPilotName(item));
  return disambiguateNames(items.map((item, index) => ({ name: raw[index], orgWord: orgWord({ org: item.org || defaultOrg(item.id), flyingFor: item.flyingFor }, item.id), initials: [item.first, item.last].filter(Boolean).join("") })));
}

function paintSeatNames() {
  if (!leadPageData) return;
  document.querySelectorAll<HTMLSelectElement>("[data-seat][data-kind=pilot]").forEach((sel) => {
    const picked = sel.value;
    const items = (leadPageData?.fleet || []).filter((row) => [...sel.options].some((option) => option.value === row.id));
    const names = seatPilotNames(items);
    [...sel.options].forEach((option) => {
      const index = items.findIndex((row) => row.id === option.value);
      if (index >= 0) option.textContent = names[index];
    });
    sel.value = picked;
  });
}

function previewCrew() {
  return { setup: leadSetupPick, seats: leadSeats, shown: leadShownPick };
}

function autoGaccName(code: string) {
  const base = B.find((item) => item.c === code);
  const gacc = base ? GACCS.find((item) => item.code === base.g) : null;
  return gacc ? gacc.name : "Not known";
}

function pilotChoiceHTML(id: string) {
  const crew = previewCrew();
  const choices = shownChoices(crew, leadProfiles());
  if (!choices.length) return `<span>${esc(leadShown({ id, k: "lead", leadRole: "leadplane" }))}</span>`;
  const counted = countLead(crew, Object.fromEntries((leadPageData?.fleet || []).map((item) => [item.id, item])));
  const auto = automaticShown(crew, counted.role);
  const pick = openShownPick(leadShownPick, crew, counted.role) || auto;
  return choices.map((row) => `<label class="edcheck"><input type="radio" name="leadShow" value="${esc(row.value)}"${pick === row.value ? " checked" : ""}> ${esc(row.words)}</label>`).join("");
}

function paintLeadTip() {
  const tip = document.getElementById("leadTip");
  if (!tip) return;
  const item = leadStatusPick ? DAY_STATUS[leadStatusPick] : null;
  tip.textContent = leadRangeStart ? ((item ? item.words : "Erase days") + " from " + dayWords(leadRangeStart) + ". Now tap the last day, or tap it again for just one day.") : ((item ? item.words : "Erase days") + ": tap the first day.");
  tip.style.background = item ? item.color : "transparent";
  tip.style.color = item ? "#fff" : "var(--ink)";
  document.querySelectorAll<HTMLButtonElement>("[data-dayst]").forEach((btn) => btn.setAttribute("aria-pressed", (btn.dataset.dayst || "") === leadStatusPick ? "true" : "false"));
}

function paintLeadCal() {
  const cal = document.getElementById("leadCal");
  if (!cal) return;
  const [year, month] = leadMonth.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let html = ["S", "M", "T", "W", "T", "F", "S"].map((d) => `<div>${d}</div>`).join("");
  for (let i = 0; i < first; i++) html += "<div></div>";
  const today = phoneDay();
  for (let dayNum = 1; dayNum <= count; dayNum++) {
    const iso = leadMonth + "-" + String(dayNum).padStart(2, "0");
    const status = leadDays[iso] || "";
    const item = DAY_STATUS[status];
    html += `<button type="button" class="${iso === today ? "today" : ""}" data-leadday="${iso}" style="background:${item ? item.color : "#fff"};color:${item ? "#fff" : "var(--ink)"};border:1px ${item ? "solid " + item.color : "dashed var(--line)"}"><span>${dayNum}</span><small>${iso === today ? "Today" : item ? item.code : ""}</small></button>`;
  }
  cal.innerHTML = html;
  const label = document.getElementById("leadMonth");
  if (label) label.textContent = monthTitle(leadMonth);
  const undo = document.getElementById("leadUndo");
  const redo = document.getElementById("leadRedo");
  if (undo) undo.textContent = "Undo" + (leadUndo.length ? " (" + leadUndo.length + ")" : "");
  if (redo) redo.textContent = "Redo" + (leadRedo.length ? " (" + leadRedo.length + ")" : "");
  cal.querySelectorAll<HTMLButtonElement>("[data-leadday]").forEach((btn) => {
    btn.onclick = () => tapLeadDay(btn.dataset.leadday || "");
  });
  paintLeadTip();
}

function pushLeadDays() {
  leadUndo.push({ ...leadDays });
  if (leadUndo.length > 50) leadUndo.shift();
  leadRedo = [];
  editorDirty = true;
  const msg = document.getElementById("leadDayMsg");
  if (msg) msg.textContent = leadChangedDays().length ? "Not saved yet" : "";
  paintLeadCal();
}

function tapLeadDay(day: string) {
  if (leadAskDays) return;
  if (!leadRangeStart) {
    leadRangeStart = day;
    paintLeadTip();
    return;
  }
  const days = eachDay(leadRangeStart, day);
  leadRangeStart = "";
  if (days.length > 31) {
    leadAskDays = days;
    const ask = document.getElementById("leadAsk");
    const tip = document.getElementById("leadTip");
    if (ask) ask.hidden = false;
    if (tip) tip.textContent = "That changes " + days.length + " days. Are you sure?";
    return;
  }
  applyLeadDays(days);
}

function applyLeadDays(days: string[]) {
  leadAskDays = null;
  const ask = document.getElementById("leadAsk");
  if (ask) ask.hidden = true;
  leadUndo.push({ ...leadDays });
  if (leadUndo.length > 50) leadUndo.shift();
  leadRedo = [];
  for (const day of days) {
    if (leadStatusPick) leadDays[day] = leadStatusPick;
    else delete leadDays[day];
  }
  editorDirty = true;
  const msg = document.getElementById("leadDayMsg");
  if (msg) msg.textContent = leadChangedDays().length ? "Not saved yet" : "";
  paintLeadCal();
}

function stepLeadDays(redo: boolean) {
  const from = redo ? leadRedo : leadUndo;
  const to = redo ? leadUndo : leadRedo;
  const last = from.pop();
  if (!last) return;
  to.push({ ...leadDays });
  leadDays = { ...last };
  editorDirty = true;
  paintLeadCal();
  const msg = document.getElementById("leadDayMsg");
  if (msg) msg.textContent = leadChangedDays().length ? "Not saved yet" : "";
}

function readLeadSeats() {
  document.querySelectorAll<HTMLSelectElement>("[data-seat]").forEach((sel) => {
    const key = sel.dataset.seat || "";
    const kind = sel.dataset.kind || "pilot";
    const other = document.querySelector<HTMLInputElement>(`[data-seat-other="${key}"]`);
    if (sel.value === "other") leadSeats[key] = { other: true, initials: (other && other.value) || "", kind };
    else if (kind === "aits") leadSeats[key] = { initials: sel.value, known: !!sel.value, kind: "aits" };
    else leadSeats[key] = { id: sel.value, kind: "pilot" };
    if (sel.value === "other" && other && other.value) {
      const parsed = parseTypedNumber(other.value, F.filter((row) => row.k === "lead"));
      if (parsed.id && kind === "pilot") leadSeats[key] = { id: parsed.id, kind: "pilot", other: !!parsed.unknown, initials: parsed.unknown ? parsed.id : "" };
      else if (parsed.initials) leadSeats[key] = { other: true, initials: parsed.initials, kind };
    }
    if (other) other.hidden = sel.value !== "other";
  });
}

function previewLeadNow() {
  if (planeOpen() || !document.getElementById("leadBig") || !leadPageData) return;
  readLeadSeats();
  const org = (document.getElementById("leadOrg") as HTMLSelectElement | null)?.value || defaultOrg(edKey || "");
  const fly = (document.getElementById("leadFly") as HTMLSelectElement | null)?.value || "fs";
  const profiles = leadProfiles();
  profiles[edKey || ""] = { org, flyingFor: fly };
  const crew = previewCrew();
  const roster = Object.fromEntries((leadPageData.fleet || []).map((item) => [item.id, { ...item, q: item.id === edKey ? readQualButtons() : item.q }]));
  const counted = countLead(crew, roster);
  if (!leadShownPick) leadShownPick = automaticShown(crew, counted.role);
  const shownIdNow = String(leadShownPick).split(":")[0] || edKey || "";
  const words = shownCall({ ...crew, shown: leadShownPick }, shownIdNow, profiles, counted.role);
  const big = document.getElementById("leadBig");
  if (big) big.textContent = words;
  const mine = document.getElementById("leadMine");
  if (mine && edKey) {
    const own = boxOneOwn(edKey, { leadTrainee: false } as Tail, words);
    mine.innerHTML = esc(own) + (shownIdNow !== edKey ? `<div class="ednote">Flying today as ${esc(words)}</div>` : "");
  }
  const who = document.getElementById("leadWho");
  if (who && leadKind() === "qualified") who.innerHTML = pilotChoiceHTML(edKey || "");
  paintSeatNames();
  const call = document.getElementById("leadCallSign");
  if (call) call.textContent = words;
  const warn = document.getElementById("leadWarn");
  if (warn) warn.textContent = seatWarning(leadSetupPick, leadSeats, roster);
  const sum = document.getElementById("leadSum");
  if (sum) sum.textContent = sum.textContent.replace(/ · Training$/, "") + (trainingFlight(leadSetupPick) ? " · Training" : "");
}

function bindEditorLook() {
  const off = document.getElementById("edOff") as HTMLInputElement | null;
  const why = document.getElementById("edOffWhy");
  const text = document.getElementById("edOffText") as HTMLTextAreaElement | null;
  const left = document.getElementById("edOffLeft");
  const paintLeft = () => {
    if (!left || !text) return;
    const remain = 500 - text.value.length;
    left.textContent = remain <= 80 ? remain + " characters left" : "";
  };
  if (text) {
    if (text.value) edOffKept = text.value;
    text.oninput = () => { edOffKept = text.value; paintLeft(); editorDirty = true; };
    paintLeft();
  }
  if (off && why) off.onchange = () => {
    why.hidden = !off.checked;
    if (off.checked && text && !text.value && edOffKept) text.value = edOffKept;
    editorDirty = true;
  };
  document.querySelectorAll<HTMLButtonElement>("#edForm [data-q]").forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.q || "";
      const on = btn.getAttribute("aria-pressed") === "true";
      const row = btn.parentElement;
      row?.querySelectorAll("button").forEach((other) => other.setAttribute("aria-pressed", "false"));
      btn.setAttribute("aria-pressed", on ? "false" : "true");
      const anyT = [...document.querySelectorAll<HTMLButtonElement>("#edForm [data-qt=t]")].some((item) => item.getAttribute("aria-pressed") === "true");
      const training = document.querySelector('#edForm [data-f="q_training"]') as HTMLInputElement | null;
      if (training) {
        if (anyT) training.checked = true;
        training.disabled = anyT;
      }
      editorDirty = true;
      previewLeadNow();
      void key;
    };
  });
  const idBox = document.querySelector('#edForm [data-f="id"]') as HTMLInputElement | null;
  if (idBox) idBox.onblur = () => {
    const kind = fieldVal("k") || ((edDraft as Tail | null)?.k || "");
    if (kind === "lead" || isLeadPage(edDraft as Tail)) {
      const parsed = parseTypedNumber(idBox.value, F.filter((row) => row.k === "lead"));
      if (parsed.choices && parsed.choices.length > 1) {
        const pick = window.prompt("Which Lead? " + parsed.choices.join(", "), parsed.choices[0]);
        if (pick) idBox.value = pick;
      } else if (parsed.id) idBox.value = parsed.id;
      const taken = F.some((row) => row.id === idBox.value && row.id !== edKey);
      if (taken) showEdErr(idBox.value + " is already on the roster.");
    } else idBox.value = tidyCallSign(idBox.value, kind === "aa" ? "aa" : "tail");
  };
  const nBox = document.querySelector('#edForm [data-f="r"]') as HTMLInputElement | null;
  if (nBox) nBox.onblur = () => {
    nBox.value = tidyCallSign(nBox.value, "n");
    applyKnownTail();
    if (nBox.value) void lookupReg();
    else paintCruiseNote();
  };
  document.querySelectorAll<HTMLInputElement>("[data-seat-other]").forEach((box) => {
    box.onblur = () => {
      const parsed = parseTypedNumber(box.value, F.filter((row) => row.k === "lead"));
      if (parsed.choices && parsed.choices.length > 1) {
        const pick = window.prompt("Which Lead? " + parsed.choices.join(", "), parsed.choices[0]);
        if (pick) box.value = pick;
      } else if (parsed.id) box.value = parsed.id;
      readLeadSeats();
      const key = box.dataset.seatOther || "";
      const seat = leadSeats[key];
      if (seat && seat.id && !seat.other) {
        const sel = document.querySelector<HTMLSelectElement>(`[data-seat="${key}"]`);
        if (sel) sel.value = seat.id;
        box.hidden = true;
        box.value = "";
      }
      leadShownPick = "";
      previewLeadNow();
    };
  });
  const fly = document.getElementById("leadFly");
  if (fly) fly.addEventListener("change", () => previewLeadNow());
  const undo = document.getElementById("edUndoMove");
  if (undo) undo.onclick = () => undoBaseEditorMove();
  for (const name of ["la", "lo"]) {
    const box = document.querySelector(`#edForm [data-f="${name}"]`) as HTMLInputElement | null;
    if (box) box.onchange = () => {
      noteBaseEditorTyped();
      const faa = document.querySelector('#edForm [data-f="bf"]') as HTMLInputElement | null;
      if (faa) faa.checked = false;
      const note = document.getElementById("edFaaNote");
      if (note) note.classList.add("on");
    };
  }
  document.querySelectorAll<HTMLInputElement>("[data-jala],[data-jalo]").forEach((box) => {
    box.onchange = () => syncBaseEditorMapFromTyped();
  });
  previewLeadNow();
}

function bindLeadPage() {
  if (document.getElementById("leadLegs") && edKey) void loadLeadLegs(edKey);
  if (document.getElementById("planeLegs")) void loadPlaneLegs();
  if (!document.getElementById("leadSetup")) return;
  paintLeadCal();
  const org = document.getElementById("leadOrg") as HTMLSelectElement | null;
  const co = document.getElementById("leadCo");
  if (org && co) org.onchange = () => { co.hidden = org.value !== "contract"; editorDirty = true; previewLeadNow(); };
  const details = document.querySelector("details.leaddetails") as HTMLDetailsElement | null;
  if (details) details.addEventListener("toggle", () => { leadDetailsOpen = details.open; leadDetailsKey = edKey || ""; });
  const setup = document.getElementById("leadSetup") as HTMLSelectElement | null;
  if (setup) setup.onchange = () => {
    rememberLeadTyping();
    leadSetupPick = Number(setup.value) || 1;
    leadSeats = defaultSeats(leadSetupPick, edKey || "", leadKind());
    leadShownPick = "";
    editorDirty = true;
    renderEditor();
  };
  document.querySelectorAll<HTMLSelectElement>("[data-seat]").forEach((sel) => {
    sel.onchange = () => { rememberLeadTyping(); readLeadSeats(); leadShownPick = ""; editorDirty = true; renderEditor(); };
  });
  const loc = document.getElementById("leadLoc") as HTMLSelectElement | null;
  const locOther = document.getElementById("leadLocOther") as HTMLInputElement | null;
  if (loc && locOther) loc.onchange = () => { locOther.hidden = loc.value !== "other"; editorDirty = true; };
  const air = document.getElementById("leadAir") as HTMLSelectElement | null;
  const airOther = document.getElementById("leadAirOther") as HTMLInputElement | null;
  if (air && airOther) air.onchange = () => { airOther.hidden = air.value !== "other"; leadAirPick = air.value; editorDirty = true; };
  const notFlying = document.getElementById("leadNotFlying");
  if (notFlying) notFlying.onclick = () => { if (air) air.value = "none"; editorDirty = true; };
  const openPlane = document.getElementById("leadOpenPlane");
  if (openPlane) openPlane.onclick = () => {
    const tail = (air && air.value && air.value !== "none" && air.value !== "other") ? air.value : ((edDraft as Tail).r || "");
    if (!tail) return;
    edKind = "fleet";
    edPlane = true;
    edKey = tail;
    const found = F.find((row) => row.aircraftId === tail || row.r === tail);
    edDraft = found ? structuredClone(found) : ({ id: tail, r: tail, k: "lead", loose: true } as Tail);
    planePageData = null;
    leadPageData = null;
    editorDirty = false;
    clearMoveAsk();
    render();
  };
  const moveYes = document.getElementById("leadMoveYes");
  const moveNo = document.getElementById("leadMoveNo");
  if (moveYes) moveYes.onclick = () => {
    if (!leadMoveAsk || leadMoveAsk.page !== (edKey || "")) { clearMoveAsk(); renderEditor(); return; }
    leadMoveAsk = null;
    void saveLeadEditor(editorName() || "", undefined, true);
  };
  if (moveNo) moveNo.onclick = () => { clearMoveAsk(); renderEditor(); };
  const who = document.getElementById("leadWho");
  if (who) who.onchange = (event) => {
    const radio = (event.target as HTMLElement | null)?.closest?.("input[name=leadShow]") as HTMLInputElement | null;
    if (!radio || !radio.checked) return;
    rememberLeadTyping();
    leadShownPick = radio.value;
    editorDirty = true;
    previewLeadNow();
  };
  document.querySelectorAll<HTMLButtonElement>("[data-dayst]").forEach((btn) => {
    btn.onclick = () => { leadStatusPick = btn.dataset.dayst || ""; leadRangeStart = ""; paintLeadTip(); };
  });
  const shift = (months: number) => {
    const [y, m] = leadMonth.split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1 + months, 1));
    leadMonth = next.toISOString().slice(0, 7);
    paintLeadCal();
  };
  const backY = document.getElementById("leadYearBack");
  const backM = document.getElementById("leadMonthBack");
  const nextM = document.getElementById("leadMonthNext");
  const nextY = document.getElementById("leadYearNext");
  if (backY) backY.onclick = () => shift(-12);
  if (backM) backM.onclick = () => shift(-1);
  if (nextM) nextM.onclick = () => shift(1);
  if (nextY) nextY.onclick = () => shift(12);
  const todayBtn = document.getElementById("leadToday");
  if (todayBtn) todayBtn.onclick = () => { leadMonth = phoneDay().slice(0, 7); paintLeadCal(); };
  const undo = document.getElementById("leadUndo");
  const redo = document.getElementById("leadRedo");
  if (undo) undo.onclick = () => stepLeadDays(false);
  if (redo) redo.onclick = () => stepLeadDays(true);
  const yes = document.getElementById("leadYes");
  const no = document.getElementById("leadNo");
  if (yes) yes.onclick = () => { if (leadAskDays) applyLeadDays(leadAskDays); };
  if (no) no.onclick = () => { leadAskDays = null; const ask = document.getElementById("leadAsk"); if (ask) ask.hidden = true; paintLeadTip(); };
  const notWith = document.getElementById("leadNotWith");
  if (notWith) notWith.onclick = () => void endLeadCrew();
}

async function endLeadCrew() {
  if (!leadPageData || !edKey) return;
  const result = await postRoster("/api/roster/lead", { key: edKey, version: leadPageData.version, name: editorName() || "Z", day: phoneDay(), notWithThem: true });
  if (result.status !== 200) {
    showEdErr(String(result.body.error || "Not saved."));
    return;
  }
  leadPageData = null;
  await loadSharedRoster();
  await loadLeadPage(edKey);
  renderEditor();
}

function leadSaveBody(name: string, moveTail = false, confirmJoin = false) {
  readLeadSeats();
  const loc = (document.getElementById("leadLoc") as HTMLSelectElement).value;
  const locOther = (document.getElementById("leadLocOther") as HTMLInputElement).value;
  const gacc = (document.getElementById("leadGacc") as HTMLSelectElement).value;
  const air = (document.getElementById("leadAir") as HTMLSelectElement).value;
  const row = edDraft as Tail;
  const seen = lastSeenFor(row);
  return {
    key: edKey,
    version: leadPageData ? leadPageData.version : 0,
    name,
    day: phoneDay(),
    first: (document.getElementById("leadFirst") as HTMLInputElement).value,
    last: (document.getElementById("leadLast") as HTMLInputElement).value,
    org: (document.getElementById("leadOrg") as HTMLSelectElement).value,
    company: (document.getElementById("leadCompany") as HTMLInputElement | null)?.value || "",
    flyingFor: (document.getElementById("leadFly") as HTMLSelectElement | null)?.value || "fs",
    aircraft: air,
    otherTail: (document.getElementById("leadAirOther") as HTMLInputElement).value,
    locMode: loc === "auto" ? "auto" : "set",
    locText: loc === "other" ? locOther : loc === "auto" ? "" : loc,
    locSeen: seen ? String(seen.code || seen.place || "") : "",
    gaccMode: gacc ? "set" : "auto",
    gacc,
    ...(leadSetupPick && JSON.stringify({ setup: leadSetupPick, seats: leadSeats, shown: leadShownPick }) !== leadCrewBase ? { crew: { id: leadPageData && leadPageData.crew && leadPageData.crew.id, setup: leadSetupPick, seats: leadSeats, shown: leadKind() === "trainee" || leadKind() === "asmTrainee" ? "" : leadShownPick, confirmJoin } } : {}),
    days: leadChangedDays(),
    moveTail,
    add: edNew,
  };
}

function renderTac() {
  const rows = tacRows();
  const built = buildTacReport(tacScope, rows.bases, rows.ships);
  const asOf = lastUpdate ? localClock(lastUpdate) : null;
  $("stat").innerHTML = "";
  $("list").innerHTML = "";
  $("tacStat").innerHTML = `<b>${built.openCount}</b> open · <b>${built.closedCount}</b> closed · <b>${built.notLoadedCount}</b> not loaded · <b>${built.unmarkedCount}</b> no MAP · <b>${built.onMapCount}</b> on MAP · <b>${built.contractCount}</b> state contract · <b>${built.daysOffCount}</b> day off · <b>${built.shipCount}</b> aircraft · <b>${built.liveCount}</b> live now · <b>${built.lastSeenCount}</b> last seen${asOf ? " · positions " + esc(asOf) : " · no ADS-B snapshot yet"}`;
  const regions: string[] = [];
  for (const g of built.groups) {
    const baseRow = (row: (typeof g.bases)[number]) => {
      const st = row.base.statusText ? { text: row.base.statusText, cls: "muted" } : statusBits(row.base.status);
      const open = tacExpanded.has(row.base.code);
      const plus = row.ships.length
        ? `<button type="button" class="tacplus" data-tacplus="${esc(row.base.code)}" aria-expanded="${open ? "true" : "false"}" aria-label="${open ? "Hide" : "Show"} tankers at ${esc(row.base.code)}">${open ? "−" : "+"}</button>`
        : `<span class="tacplus blank" aria-hidden="true"></span>`;
      const ships = open ? `<ul class="tacships">${row.ships.map((s) => tacShipLine(s, false)).join("")}</ul>` : "";
      const liveBase = B.find((item) => item.c === row.base.code);
      return `<div class="tacbase"><div class="tacbaserow">${plus}<button type="button" class="sheetbase" data-tacbase="${esc(row.base.code)}">${esc(row.base.name)}</button><span class="mono">${esc(row.base.code)}</span>${liveBase ? offTagHTML(liveBase) : ""}<span class="${st.cls}">${st.text}</span><span class="taccounts">${esc(presentCountText(row.ships))}</span></div>${ships}</div>`;
    };
    const bases = g.bases.map(baseRow);
    const seatsOpen = tacSeats.get(g.gacc) ?? g.seatsOpen;
    const seats = g.seats.length
      ? `<details class="tacseats" data-seats="${esc(g.gacc)}"${seatsOpen ? " open" : ""}><summary>SEAT bases (${g.seats.length})</summary>${g.seats.map(baseRow).join("")}</details>`
      : "";
    const loose = g.loose.length
      ? `<div class="tacloose"><div class="tacloosehd">In the region, not at a base</div><ul>${g.loose.map((s) => tacShipLine(s, true)).join("")}</ul></div>`
      : "";
    regions.push(`<section class="tacreg"><h3 class="tacreghd">${esc(g.name)}<span class="cnt">${g.aircraft} aircraft</span></h3>${bases.join("")}${seats}${loose}</section>`);
  }
  const unassigned = built.unassigned.length
    ? `<section class="tacreg"><h3 class="tacreghd">Not in a region<span class="cnt">${built.unassigned.length} aircraft</span></h3><div class="tacloose"><ul>${built.unassigned.map((s) => tacShipLine(s, true)).join("")}</ul></div></section>`
    : "";
  const outside = built.outside.length
    ? `<section class="tacreg tacout"><h3 class="tacreghd">Outside our regions<span class="cnt">${built.outside.length} aircraft</span></h3><div class="tacloose"><ul>${built.outside.map((s) => tacShipLine(s, true)).join("")}</ul></div></section>`
    : "";
  const quietOpen = !!(document.querySelector(".tacquiet") as HTMLDetailsElement | null)?.open;
  const quiet = built.quiet.length
    ? `<details class="tacquiet"${quietOpen ? " open" : ""}><summary>Not seen in 30 days or never recorded (${built.quiet.length})</summary><ul>${built.quiet.map((s) => `<li><span class="mono tacid">${esc(s.id)}</span><span>${esc(s.where)}</span></li>`).join("")}</ul></details>`
    : "";
  const scrolled = document.querySelector(".tacrep")?.scrollTop || 0;
  $("tacList").innerHTML = `<div class="tacrep">${regions.join("")}${outside}${unassigned}${quiet}</div>`;
  const rep = document.querySelector(".tacrep");
  if (rep && scrolled) rep.scrollTop = scrolled;
  document.querySelectorAll<HTMLDetailsElement>("[data-seats]").forEach((el) => {
    el.querySelector("summary")?.addEventListener("click", () => tacSeats.set(el.dataset.seats || "", !el.open));
  });
  const errEl = $("tacErr");
  errEl.innerHTML = lastFeedMsg;
  drawMap(null);
}

function writeURL() {
  const q = shareQuery({
    mode,
    fire,
    fireName,
    cls,
    reqHL,
    reqFL,
    reqM,
    fleetFilter,
    customIds,
    gacc: mode === "tac" ? tacScope : null,
  });
  const next = q ? "?" + q : location.pathname;
  if (location.search.replace(/^\?/, "") === q) return;
  history.replaceState(null, "", next);
}

function edToast(msg: string) {
  const el = $("edToast");
  el.textContent = msg;
  if (msg.startsWith("Not saved")) return;
  window.setTimeout(() => {
    if (el.textContent === msg) el.textContent = "";
  }, 2500);
}

function setSaveButtons(disabled: boolean) {
  for (const id of ["edSave", "edSaveBottom", "edRemove"]) {
    const btn = document.getElementById(id) as HTMLButtonElement | null;
    if (btn) btn.disabled = disabled;
  }
}

const ROSTER_CACHE_KEY = "atv_roster_cache";
const EDITOR_NAME_KEY = "atv_editor_name";
let rosterRev = 0;
let rosterSeen = "";
let rosterVersions: { fleet: Record<string, number>; bases: Record<string, number> } = { fleet: {}, bases: {} };
let rosterReady = false;
let rosterSavingOn = true;
let rosterBanner = "";
let rosterConflict = "";
let editorDirty = false;
let rosterPoll = 0;
let openVersion = 0;
type LogRow = { id: string; at: number; name: string; summary: string; key?: string; group?: { key?: string; text: string }[] };
let rosterLogRows: LogRow[] = [];
let rosterLogMore = false;
let seenVersions: { fleet: Record<string, number>; bases: Record<string, number> } = { fleet: {}, bases: {} };

function rememberRosterCache() {
  localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify({ at: Date.now(), rev: rosterRev, bases: B, fleet: F, versions: rosterVersions }));
}

let quietApply = false;

function applySavedRoster(body: Record<string, unknown>) {
  applyRoster(body.bases as Base[], body.fleet as Tail[], body.versions as { fleet: Record<string, number>; bases: Record<string, number> }, Number(body.rev), body.assigns as typeof rosterAssigns, typeof body.daySig === "string" ? body.daySig : undefined, Array.isArray(body.pilots) ? body.pilots as typeof rosterPilots : undefined);
}

function applyRoster(bases: Base[], fleet: Tail[], versions?: { fleet: Record<string, number>; bases: Record<string, number> }, rev?: number, assigns?: typeof rosterAssigns, daySig?: string, pilots?: typeof rosterPilots) {
  if (pilots) rosterPilots = pilots;
  if (typeof daySig === "string") rosterSeen = daySig;
  if (assigns) rosterAssigns = assigns;
  const openKey = edKey;
  const openKind = edKind;
  const changed = rosterReady && typeof rev === "number" && rev !== rosterRev;
  forgetPlaces();
  if (changed) reloadLastSeen();
  replaceAll(B, bases);
  replaceAll(F, fleet);
  customIds = migrateWatchIds(customIds);
  persistWatch();
  if (versions) rosterVersions = versions;
  if (versions && !quietApply) seenVersions = { fleet: { ...versions.fleet }, bases: { ...versions.bases } };
  if (typeof rev === "number") rosterRev = rev;
  rosterReady = true;
  rememberRosterCache();
  if (mode === "editor" && openKey && editorDirty) {
    const still = openKind === "fleet" ? F.find((row) => row.id === openKey) : B.find((row) => row.c === openKey);
    const before = openKind === "fleet" ? (edDraft as Tail | null)?.id : (edDraft as Base | null)?.c;
    if (still && before === openKey) {
      const clock = localClock(Date.now());
      rosterConflict = `Someone else changed this at ${clock}`;
    }
  }
}

function loadCachedRoster() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROSTER_CACHE_KEY) || "null");
    if (!saved || !Array.isArray(saved.bases) || !Array.isArray(saved.fleet)) return false;
    replaceAll(B, saved.bases);
    replaceAll(F, saved.fleet);
    rosterVersions = saved.versions || { fleet: {}, bases: {} };
    rosterRev = saved.rev || 0;
    const when = localClock(saved.at || Date.now());
    rosterBanner = `Showing the roster from ${when}`;
    rosterReady = false;
    return true;
  } catch {
    return false;
  }
}

async function loadSharedRoster(quiet = false) {
  try {
    const day = encodeURIComponent(phoneDay());
    const query = quiet && rosterRev && rosterSeen ? `?rev=${rosterRev}&day=${day}&seen=${encodeURIComponent(rosterSeen)}` : `?day=${day}`;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), quiet ? 15000 : 10000);
    const r = await apiFetch("/api/roster" + query, { cache: "no-store", signal: ctrl.signal }).finally(() => window.clearTimeout(timer));
    if (!r.ok) throw new Error("roster");
    const body = await r.json();
    if (body.unchanged) {
      rosterBanner = body.warning || "";
      rosterSavingOn = body.saving !== false;
      return;
    }
    if (!Array.isArray(body.bases) || !Array.isArray(body.fleet)) throw new Error("roster");
    const scroll = window.scrollY;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusId = active?.id || "";
    quietApply = quiet;
    applyRoster(body.bases, body.fleet, body.versions, body.rev, body.assigns, typeof body.daySig === "string" ? body.daySig : undefined, Array.isArray(body.pilots) ? body.pilots : undefined);
    quietApply = false;
    rosterBanner = body.warning || "";
    rosterSavingOn = body.saving !== false;
    if (quiet) {
      if (mode === "editor" && edDraft && edKey && !editorDirty) {
        const liveVersion = recordVersion(edKind === "fleet" ? "fleet" : "base", edKey);
        if (liveVersion !== openVersion) {
          const found = edKind === "fleet" ? F.find((row) => row.id === edKey) : B.find((row) => row.c === edKey);
          if (found) {
            edDraft = structuredClone(found);
            openVersion = liveVersion;
            if (edKind === "fleet") loadDaysOffEditor(found as Tail);
          }
        }
        if (leadOpen()) {
          leadPageData = null;
          void loadLeadPage(edKey).then(() => renderEditor());
        }
      }
      render();
      if (mode === "editor") void paintRosterLog(true);
      window.scrollTo(0, scroll);
      if (focusId) document.getElementById(focusId)?.focus();
    }
  } catch {
    if (!quiet) {
      if (!loadCachedRoster()) {
        replaceAll(B, structuredClone(BUNDLED_B));
        replaceAll(F, structuredClone(BUNDLED_F));
        rosterBanner = "The shared roster could not be loaded. Showing the original roster.";
        rosterReady = false;
      }
    }
  }
}

function editorName() {
  const input = document.getElementById("edName") as HTMLInputElement | null;
  const typed = (input?.value || localStorage.getItem(EDITOR_NAME_KEY) || "").trim();
  return typed.slice(0, 40);
}

function withoutOffFlags(record: Record<string, unknown>) {
  const next = { ...record };
  for (const key of ["nia", "aktp", "mf", "staff7"]) {
    if (next[key] == null || next[key] === "" || next[key] === false) delete next[key];
  }
  return next;
}

function reallyEdited(kind: "fleet" | "base", key: string | null) {
  if (!key) return false;
  if (kind === "fleet") {
    const live = F.find((row) => row.id === key);
    const bundled = BUNDLED_F.find((row) => row.id === key);
    return !!live && (!bundled || stableValue(withoutOffFlags(live as unknown as Record<string, unknown>)) !== stableValue(withoutOffFlags(bundled as unknown as Record<string, unknown>)));
  }
  const live = B.find((row) => row.c === key);
  const bundled = BUNDLED_B.find((row) => row.c === key);
  return !!live && (!bundled || stableValue(live) !== stableValue(bundled));
}

function reloadOpenEditor() {
  if (!edKey || edNew) return;
  const found = edKind === "fleet" ? F.find((row) => row.id === edKey) : B.find((row) => row.c === edKey);
  edDraft = found ? structuredClone(found) : null;
  openVersion = recordVersion(edKind === "fleet" ? "fleet" : "base", edKey);
  editorDirty = false;
  rosterConflict = "";
  if (edKind === "fleet" && found) loadDaysOffEditor(found as Tail);
}

function recordVersion(kind: "fleet" | "base", key: string | null) {
  if (!key) return 0;
  return kind === "fleet" ? rosterVersions.fleet[key] || 0 : rosterVersions.bases[key] || 0;
}

function note(text: string): string {
  return `<span class="ednote">${text}</span>`;
}

function mapRows(ranges: [string, string][] | undefined): string {
  const rows = ranges?.length ? ranges : [];
  return rows
    .map(
      (r) =>
        `<div class="mprow" data-mp><input type="date" data-mpfrom value="${esc(r[0])}" aria-label="MAP start"><input type="date" data-mpto value="${esc(r[1])}" aria-label="MAP end"><button type="button" class="edbtn" data-mpdel>Remove</button></div>`,
    )
    .join("");
}

function readMapRanges(keepEmpty = false): { ranges: [string, string][] } | { error: string } {
  const ranges: [string, string][] = [];
  for (const row of document.querySelectorAll<HTMLElement>("#edForm [data-mp]")) {
    const from = (row.querySelector("[data-mpfrom]") as HTMLInputElement).value;
    const to = (row.querySelector("[data-mpto]") as HTMLInputElement).value;
    if (!from && !to) {
      if (keepEmpty) ranges.push(["", ""]);
      continue;
    }
    if (!from || !to) return { error: "Each MAP window needs a start and an end." };
    ranges.push([from, to]);
  }
  return { ranges };
}

function scRow(c: StateContract): string {
  const opts = Object.entries(STATES).map(([k, n]) => `<option value="${k}"${k === c.st ? " selected" : ""}>${k} · ${esc(n)}</option>`).join("");
  return `<div class="mprow scrow" data-sc><select data-scst aria-label="Contract state"><option value="">State</option>${opts}</select><input type="date" data-scfrom value="${esc(c.from)}" aria-label="Contract start"><input type="date" data-scto value="${esc(c.to)}" aria-label="Contract end"><button type="button" class="edbtn" data-scdel>Remove</button></div>`;
}

function readContracts(keepEmpty = false): StateContract[] {
  const out: StateContract[] = [];
  for (const row of document.querySelectorAll<HTMLElement>("#edForm [data-sc]")) {
    const v = (k: string) => row.querySelector<HTMLInputElement>(`[data-sc${k}]`)!.value;
    const c = { st: v("st"), from: v("from"), to: v("to") };
    if (keepEmpty || c.st || c.from || c.to) out.push(c);
  }
  return out;
}

function editorContracts(): StateContract[] | undefined {
  if (document.getElementById("edContracts")) {
    const list = readContracts().filter((c) => c.st && c.from && c.to);
    return list.length ? list : undefined;
  }
  return (edDraft as Tail | null)?.sc;
}

function fieldVal(name: string): string {
  const el = document.querySelector(`#edForm [data-f="${name}"]`) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
  return el ? el.value.trim() : "";
}

function fieldOn(name: string): boolean {
  const el = document.querySelector(`#edForm [data-f="${name}"]`) as HTMLInputElement | null;
  return !!el?.checked;
}

function applyKnownTail() {
  const box = document.querySelector('#edForm [data-f="r"]') as HTMLInputElement | null;
  const current = edDraft as Tail | null;
  if (!box || !current || edKind !== "fleet") return;
  const n = box.value.trim().toUpperCase();
  if (!n || n === String(current.r || "").toUpperCase()) return;
  const known = F.find((row) => row.id !== current.id && String(row.r || "").toUpperCase() === n);
  const set = (name: string, value: string) => {
    const el = document.querySelector(`#edForm [data-f="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
    if (el) el.value = value;
  };
  if (known) {
    set("t", known.t || "");
    set("sil", known.sil || "");
    set("o", known.o || "");
    set("h", known.h || hexForNNumber(n) || "");
    set("g", known.g != null ? String(known.g) : "");
    set("spd", known.spd != null ? String(known.spd) : "");
    set("delay", known.delay != null ? String(known.delay) : "");
  } else {
    set("t", "");
    set("sil", "");
    set("o", "");
    set("spd", "");
    set("delay", "");
    set("h", hexForNNumber(n) || "");
  }
  paintSilPreview();
}

async function removeNextCrew() {
  const tail = edDraft as Tail | null;
  if (!tail || !tail.nextCrew || !edKey) return;
  const versions = rosterVersions as { onboard?: Record<string, number> };
  const result = await postRoster("/api/roster/save", {
    kind: "fleet",
    key: edKey,
    version: openVersion,
    record: tail,
    name: editorName(),
    q: tail.q,
    day: phoneDay(),
    crewRemove: tail.nextCrew.starts,
    crewVersion: versions.onboard?.[edKey] || 0,
  });
  if (result.status !== 200 || result.body.ok !== true) {
    showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
    return;
  }
  applySavedRoster(result.body);
  const savedTail = F.find((row) => row.id === edKey) || tail;
  edDraft = structuredClone(savedTail);
  openVersion = recordVersion("fleet", edKey);
  editorDirty = false;
  edToast("Saved for everyone.");
  void paintRosterLog(true);
  render();
}

function readTail(keepEmpty = false): { tail: Tail } | { error: string } {
  const maps = readMapRanges(keepEmpty);
  if ("error" in maps) return maps;
  const staff7 = edStaff7;
  const g = Number(fieldVal("g"));
  const k = fieldVal("k") as Tail["k"];
  const tail: Tail = {
    id: fieldVal("id"),
    r: fieldVal("r").toUpperCase(),
    h: fieldVal("h").toLowerCase(),
    t: fieldVal("t"),
    o: fieldVal("o"),
    g,
    v: k === "vlat" || fieldOn("v"),
    k,
  };
  const sil = fieldVal("sil");
  if (sil) tail.sil = sil;
  if (fieldVal("hb")) tail.hb = fieldVal("hb");
  if (fieldVal("src")) tail.src = fieldVal("src");
  if (k === "lat" || k === "vlat") {
    if (k === "lat" && fieldOn("mf")) tail.mf = true;
    const locked = k === "vlat" || !!tail.mf;
    if (!locked && fieldOn("nia")) tail.nia = true;
    if (tail.nia && fieldOn("aktp")) tail.aktp = true;
  }
  const spdRaw = fieldVal("spd").trim();
  const ete = eteRowFor({ k, t: fieldVal("t") });
  const typical = typicalCruiseKt(fieldVal("t"));
  if (spdRaw && Number.isFinite(Number(spdRaw)) && !(typical != null && spdRaw === String(typical) && (edDraft as Tail).spd == null)) tail.spd = Number(spdRaw);
  const delayRaw = fieldVal("delay").trim();
  if (delayRaw) tail.delay = Number(delayRaw);
  if (k === "lead") {
    tail.leadMatch = fieldOn("leadMatch");
    tail.q = readQualButtons();
    tail.trainFor = "";
  }
  const off = readOff();
  tail.off = off.off;
  tail.offWhy = off.offWhy;
  if ((edDraft as Tail).offSince) tail.offSince = (edDraft as Tail).offSince;
  if ((edDraft as Tail).offUntil) tail.offUntil = (edDraft as Tail).offUntil;
  if (maps.ranges.length) tail.mp = maps.ranges;
  const sc = readContracts(keepEmpty);
  if (sc.length) tail.sc = sc;
  dropStaleFirstDaySkips(maps.ranges);
  writeDaysOff(tail, staff7);
  return { tail };
}

function writeDaysOff(tail: Tail, staff7: boolean) {
  delete tail.do;
  delete tail.wk;
  delete tail.wkAdd;
  delete tail.wkSkip;
  delete tail.staff7;
  if (staff7) {
    tail.staff7 = true;
    return;
  }
  if (edLegacyDates && !edWeekChosen) {
    if (edLegacyDates.length) tail.do = [...edLegacyDates];
    return;
  }
  if (edPatternDates) {
    const days = daysOffToSave(edPatternDates, false);
    if (days.do) tail.do = days.do;
    return;
  }
  if (!edWeekChosen) return;
  tail.wk = edWeekRows.map((row) => ({ days: [...row.days].sort((a, b) => a - b), ...(row.from ? { from: row.from } : {}) }));
  if (edWkAdd.size) tail.wkAdd = [...edWkAdd].sort();
  if (edWkSkip.size) tail.wkSkip = [...edWkSkip].sort();
}

function readBase(keepEmpty = false): { base: Base } | { error: string } {
  const maps = readMapRanges(keepEmpty);
  if ("error" in maps) return maps;
  const base: Base = {
    n: fieldVal("n"),
    c: fieldVal("c").toUpperCase(),
    g: fieldVal("g"),
    la: fieldVal("la") ? Number(fieldVal("la")) : Number.NaN,
    lo: fieldVal("lo") ? westLon(Number(fieldVal("lo"))) : Number.NaN,
    el: Number(fieldVal("el")),
    v: fieldOn("v"),
    l: fieldOn("l"),
    m: fieldOn("m"),
    p: fieldVal("p"),
    pk: fieldVal("pk"),
    ls: fieldVal("ls"),
    oc: fieldVal("oc"),
    hl: fieldOn("hl"),
    fl: fieldOn("fl"),
    hr: fieldOn("hr"),
    rt: fieldVal("rt"),
    rf: fieldVal("rf"),
    d: fieldVal("d"),
    hz: fieldVal("hz"),
    bf: fieldOn("bf"),
  };
  if (maps.ranges.length) base.mp = maps.ranges;
  if (fieldOn("s")) base.s = true;
  if (fieldOn("s2")) base.s2 = true;
  const src = fieldVal("src");
  if (src) base.src = src;
  const ja = readJettison(false);
  if (ja.length) base.ja = ja;
  if (baseMapMovedByHand()) base.bf = false;
  const off = readOff();
  base.off = off.off;
  base.offWhy = off.offWhy;
  if ((edDraft as Base).offSince) base.offSince = (edDraft as Base).offSince;
  return { base };
}

function readQualButtons(): Tail["q"] {
  const q: Record<string, boolean> = {};
  for (const key of QUAL_KEYS) q[key] = false;
  document.querySelectorAll<HTMLButtonElement>("#edForm [data-q]").forEach((btn) => {
    if (btn.getAttribute("aria-pressed") === "true" && btn.dataset.q) q[btn.dataset.q] = true;
  });
  q.training = fieldOn("q_training") || !!(q.leadT || q.asmT || q.maffsT || q.evaluatorT || q.finalEvaluatorT);
  q.recurrentDue = fieldOn("q_recurrentDue");
  q.stateInstructorOnly = fieldOn("q_stateInstructorOnly");
  q.contractAtp = false;
  return q as Tail["q"];
}

function readOff(): { off: boolean; offWhy: string } {
  const on = !!(document.getElementById("edOff") as HTMLInputElement | null)?.checked;
  const why = ((document.getElementById("edOffText") as HTMLTextAreaElement | null)?.value || edOffKept).slice(0, 500);
  return { off: on, offWhy: on ? why : "" };
}

let jaFarOk = false;
function jaRow(p: { la: number; lo: number }): string {
  const v = (n: number) => (Number.isFinite(n) ? String(n) : "");
  const n = document.querySelectorAll("#edForm [data-ja]").length + 1;
  return `<div class="mprow" data-ja><span class="janum">${n}</span><input data-jala inputmode="decimal" placeholder="Latitude" aria-label="Jettison latitude" value="${v(p.la)}"><input data-jalo inputmode="decimal" placeholder="Longitude" aria-label="Jettison longitude" value="${v(p.lo)}"><button type="button" data-jadel>Remove</button></div>`;
}
function readJettison(keepEmpty: boolean): { la: number; lo: number }[] {
  const out: { la: number; lo: number }[] = [];
  for (const row of document.querySelectorAll<HTMLElement>("#edForm [data-ja]")) {
    const la = row.querySelector<HTMLInputElement>("[data-jala]")!.value.trim();
    const lo = row.querySelector<HTMLInputElement>("[data-jalo]")!.value.trim();
    if (!la && !lo && !keepEmpty) continue;
    out.push({ la: la ? Number(la) : Number.NaN, lo: lo ? westLon(Number(lo)) : Number.NaN });
  }
  return out;
}
function jaFarHTML(b: { la: number; lo: number; ja?: { la: number; lo: number }[] }): string {
  const d = farJettisonNm(b);
  return d == null ? "" : `<label class="edcheck"><input type="checkbox" id="jaFar"${jaFarOk ? " checked" : ""}> This point is ${d.toFixed(1)} NM from the base. I checked it.</label>`;
}
function paintJaFar() {
  const box = document.getElementById("edJaFar");
  if (box) box.innerHTML = jaFarHTML({ la: Number(fieldVal("la")), lo: westLon(Number(fieldVal("lo"))), ja: readJettison(false) });
}

let edOffDates = new Set<string>();
let edStaff7 = false;
let edWeekRows: WeekRow[] = [{ days: [] }];
let edWkAdd = new Set<string>();
let edWkSkip = new Set<string>();
let edFirstDaySkips = new Set<string>();
let edLegacyDates: string[] | null = null;
let edWeekChosen = false;
let edPatternDates: string[] | null = null;
let edCalMonth = ymdNowMonth();
let edMissingOnly = false;
function savedNowLabel(dates: string[]): string {
  const year = dates[0]?.slice(0, 4) || "";
  const days = new Set(dates.map((day) => new Date(day + "T12:00:00Z").getUTCDay()));
  if (days.size === 1 && dates.length > 1) {
    const name = weekdayWords([...days]);
    return `Saved now: ${name}s in ${year}`;
  }
  return `Saved now: ${dates.length} single dates in ${year}`;
}

function weekWordsNow(): string {
  if (edStaff7) return "7 day staffing";
  if (edLegacyDates && !edWeekChosen) return savedNowLabel(edLegacyDates);
  if (edPatternDates) return "Plain dates from the pattern. The weekday is off.";
  if (!edWeekChosen) return "Days off not entered";
  return weekdayRowsWords({ wk: edWeekRows, mp: (edDraft as Tail | null)?.mp, sc: editorContracts() }) || "Days off not entered";
}

function captureEditorForm() {
  if (!edDraft || !document.getElementById("edRecord")) return;
  const draft = edDraft as unknown as Record<string, unknown>;
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("#edForm [data-f]").forEach((el) => {
    const name = el.dataset.f;
    if (!name) return;
    if (el instanceof HTMLInputElement && el.type === "checkbox") draft[name] = el.checked;
    else if ((name === "g" && edKind === "fleet") || name === "spd" || name === "delay" || name === "la" || name === "lo" || name === "el") {
      const raw = el.value.trim();
      draft[name] = raw === "" ? "" : Number(raw);
    } else draft[name] = el.value;
  });
  const ranges: [string, string][] = [];
  for (const row of document.querySelectorAll<HTMLElement>("#edForm [data-mp]")) {
    const from = (row.querySelector("[data-mpfrom]") as HTMLInputElement).value;
    const to = (row.querySelector("[data-mpto]") as HTMLInputElement).value;
    ranges.push([from, to]);
  }
  if (ranges.length) (edDraft as Tail | Base).mp = ranges;
  else delete (edDraft as Tail | Base).mp;
  if (edKind === "base") (edDraft as Base).ja = readJettison(true);
  else (edDraft as Tail).sc = readContracts(true);
}

function paintDaysOffWarn() {
  const warn = document.getElementById("edOffWarn");
  if (!warn) return;
  const typed = readMapRanges(true);
  const sc = editorContracts() || [];
  const outside = daysOffOutsideMap([...edOffDates], [...("error" in typed ? [] : typed.ranges), ...sc.map((c): [string, string] => [c.from, c.to])]);
  warn.textContent = outside.length
    ? (sc.length ? "Outside the MAP and contracts: " : "Outside the MAP: ") + outside.join(", ")
    : edStaff7
      ? "7 day staffing"
      : edOffDates.size
        ? edOffDates.size + " days off"
        : "Days off not entered";
}

async function saveTailRecord(tail: Tail) {
  const name = editorName();
  if (!name) {
    edToast("Type your name before the first save.");
    return;
  }
  const version = edKey === tail.id ? openVersion : seenVersions.fleet[tail.id] || 0;
  const result = await postRoster("/api/roster/save", { kind: "fleet", key: tail.id, version, record: tail, name });
  if (result.status === 409) {
    pendingConflict = { kind: "fleet", key: tail.id, record: tail, version: Number(result.body.version || 0), current: (result.body.current as Tail) || null };
    showEdErr("Someone else changed this. Choose Keep theirs or Save mine anyway.");
    render();
    return;
  }
  if (result.status !== 200 || result.body.ok !== true) {
    edToast("Not saved. " + String(result.body.error || "The server did not save it."));
    return;
  }
  applySavedRoster(result.body);
  edToast("Saved for everyone.");
  void paintRosterLog(true);
}

/** Update only the open aircraft's days off. Leave the other typed fields alone. */
function refreshOpenDaysOff(tail: Tail) {
  loadDaysOffEditor(tail);
  const draft = edDraft as Tail;
  if (tail.do) draft.do = [...tail.do];
  else delete draft.do;
  if (tail.wk) draft.wk = tail.wk.map((row) => ({ days: [...row.days], ...(row.from ? { from: row.from } : {}) }));
  else delete draft.wk;
  if (tail.wkAdd) draft.wkAdd = [...tail.wkAdd];
  else delete draft.wkAdd;
  if (tail.wkSkip) draft.wkSkip = [...tail.wkSkip];
  else delete draft.wkSkip;
  if (tail.staff7) draft.staff7 = true;
  else delete draft.staff7;
  const cal = document.getElementById("edCal");
  const label = document.getElementById("edCalLabel");
  if (cal) cal.innerHTML = monthCalendarHTML();
  if (label) label.textContent = calMonthLabel(edCalMonth);
  const seven = document.querySelector<HTMLElement>("#edForm [data-staff7]");
  if (seven) {
    seven.classList.toggle("on", edStaff7);
    seven.setAttribute("aria-pressed", String(edStaff7));
  }
  paintDaysOffWarn();
}

function loadDaysOffEditor(t: Tail) {
  edOffDates = new Set(cleanDaysOff(t.do));
  edStaff7 = !!t.staff7;
  edWkAdd = new Set(t.wkAdd || []);
  edWkSkip = new Set(t.wkSkip || []);
  edFirstDaySkips = new Set((t.wkSkip || []).filter((day) => (t.mp || []).some((range) => range[0] === day) || (t.sc || []).some((c) => c.from === day)));
  edWeekChosen = !!t.wk;
  edPatternDates = null;
  edLegacyDates = !t.wk && !t.staff7 && t.do?.length ? [...t.do] : null;
  edWeekRows = t.wk?.length ? t.wk.map((row) => ({ days: [...row.days], ...(row.from ? { from: row.from } : {}) })) : [{ days: [] }];
  const nowMonth = ymdNowMonth();
  const mapMonth = (t.mp || []).map((range) => range[0].slice(0, 7)).sort()[0] || "";
  edCalMonth = mapMonth && mapMonth > nowMonth ? mapMonth : nowMonth;
}

function weekButtons(row: number, days: number[]): string {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name, day) => {
    const on = days.includes(day);
    return `<button type="button" class="weekday${on ? " on" : ""}" data-wk="${row}" data-wkday="${day}" aria-pressed="${on}">${name}</button>`;
  }).join("");
}

function ymdNowMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function calMonthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1, 12)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function daysOffEditorHTML(t: Tail): string {
  const extra = edWeekRows.slice(1).map((row, index) => `<div class="weekchange">
      <label>Starts<br><input type="date" data-wkfrom="${index + 1}" value="${esc(row.from || "")}"></label>
      <div class="weekdays">${weekButtons(index + 1, row.days)}</div>
      <button type="button" class="edbtn" data-wkremove="${index + 1}">Remove</button>
    </div>`).join("");
  return `<div class="weekdays">${weekButtons(0, edStaff7 ? [] : edWeekRows[0]?.days || [])}</div>
    <button type="button" class="staff7${edStaff7 ? " on" : ""}" data-staff7 aria-pressed="${edStaff7}">7 day staffing</button>
    <div id="edFirstDayNotes">${firstDayNotesHTML()}</div>
    <div class="ednote" id="edWeekWords">${esc(weekWordsNow())}</div>
    ${extra}
    <button type="button" class="linkish" data-wkaddrow>Changes partway through the season</button>
    <details class="otherdates">
      <summary>Other dates</summary>
      <div class="sharebar">
        <button type="button" data-cal="-1">Previous month</button>
        <b id="edCalLabel">${esc(calMonthLabel(edCalMonth))}</b>
        <button type="button" data-cal="1">Next month</button>
      </div>
      <div class="cal" id="edCal">${monthCalendarHTML()}</div>
      <div class="edgrid" style="margin-top:8px">
        <label>Pattern start<br><input id="edPatStart" type="date" value="${esc(edCalMonth)}-01"></label>
        <label>Pattern end<br><input id="edPatEnd" type="date" value="${esc(edCalMonth)}-28"></label>
        <label>Days on<br><input id="edPatOn" inputmode="numeric" value="12"></label>
        <label>Days off<br><input id="edPatOff" inputmode="numeric" value="2"></label>
      </div>
      <div class="sharebar"><button type="button" id="edPatPreview">Show pattern dates</button><button type="button" id="edPatApply">Use these dates</button></div>
      <div class="ednote" id="edPatOut">The pattern saves plain dates and turns the weekday off.</div>
    </details>`;
}

function editorMapCal(): { sc?: StateContract[]; mp?: [string, string][]; wk: WeekRow[]; wkAdd: string[]; wkSkip: string[]; staff7?: boolean } {
  return { sc: editorContracts(), mp: (edDraft as Tail | null)?.mp, wk: edWeekRows, wkAdd: [...edWkAdd], wkSkip: [...edWkSkip], staff7: edStaff7 || undefined };
}

function firstDayNotesHTML(): string {
  if (!edWeekChosen || edStaff7 || edPatternDates) return "";
  return mapFirstDayNotes(editorMapCal()).map((note) => `<div class="ednote" data-firstday="${esc(note.day)}">${esc(note.text)} <button type="button" data-workday="${esc(note.day)}">Work that day</button></div>`).join("");
}

function paintFirstDayNotes() {
  const box = document.getElementById("edFirstDayNotes");
  if (box) box.innerHTML = firstDayNotesHTML();
}

function contractsEdited() {
  const typed = readMapRanges(true);
  if (!("error" in typed)) dropStaleFirstDaySkips(typed.ranges);
  paintDaysOffWarn();
  paintFirstDayNotes();
  const cal = document.getElementById("edCal");
  if (cal) cal.innerHTML = monthCalendarHTML();
}

function dropStaleFirstDaySkips(ranges: [string, string][]) {
  const stale = staleFirstDaySkips([...edFirstDaySkips], [...ranges.map((range) => range[0]), ...readContracts().map((c) => c.from)].filter(Boolean));
  for (const day of stale) {
    edWkSkip.delete(day);
    edFirstDaySkips.delete(day);
  }
}

function calendarDayOn(iso: string): boolean {
  if (edStaff7) return false;
  if (edLegacyDates && !edWeekChosen && !edPatternDates) return edOffDates.has(iso);
  if (edPatternDates) return edPatternDates.includes(iso);
  return isDayOff({ sc: editorContracts(), mp: (edDraft as Tail | null)?.mp, wk: edWeekRows, wkAdd: [...edWkAdd], wkSkip: [...edWkSkip] }, new Date(iso + "T12:00:00Z"));
}

function monthCalendarHTML(): string {
  const [y, m] = edCalMonth.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1, 12));
  const startPad = first.getUTCDay();
  const last = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const cells = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<span class="calh">${d}</span>`);
  for (let i = 0; i < startPad; i++) cells.push("<span></span>");
  for (let d = 1; d <= last; d++) {
    const iso = `${edCalMonth}-${String(d).padStart(2, "0")}`;
    const on = calendarDayOn(iso);
    cells.push(`<button type="button" class="calday${on ? " on" : ""}" data-day="${iso}" aria-pressed="${on}">${d}</button>`);
  }
  return cells.join("");
}

function shiftCalMonth(delta: number) {
  const [y, m] = edCalMonth.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1, 12));
  edCalMonth = dt.toISOString().slice(0, 7);
}

function input(name: string, label: string, value: string, extra = "", wide = false): string {
  return `<label class="${wide ? "wide" : ""}">${label}${extra ? "<br>" + extra : ""}<input data-f="${name}" value="${esc(value)}"></label>`;
}

function renderEditor(keepForm = false) {
  $("deckPanel").innerHTML = "";
  $("list").innerHTML = "";
  $("stat").innerHTML = "";
  $("edFleet").classList.toggle("on", edKind === "fleet");
  $("edBases").classList.toggle("on", edKind === "base");
  const pilotsBtn = document.getElementById("edPilots");
  if (pilotsBtn) pilotsBtn.classList.toggle("on", edKind === "pilots");
  ($("edQ") as HTMLInputElement).value = edQuery;
  const q = edQuery.trim().toLowerCase();
  const aircraftRows = F.filter((t) => !(t.k === "lead" && t.role !== "hlco" && t.withPilot) && matchTail(edQuery, t) && (!edMissingOnly || (!(t.k === "lead" && t.role !== "hlco") && missingThisYear(t, new Date())))).sort((a, b) => {
    if (a.k === "lead" && b.k === "lead") return String(a.r || a.id).localeCompare(String(b.r || b.id));
    return compareIds(a.id, b.id);
  });
  const pilotRows = [...rosterPilots].filter((p) => {
    if (!q) return true;
    const bits = [p.id, p.leadShow, p.first, p.last, p.r, p.aircraftId].join(" ").toLowerCase();
    return bits.includes(q) || leadSearchBits(p.id, p.leadShow).some((bit) => bit.toLowerCase().includes(q));
  }).sort((a, b) => compareLeadNumbers(a.id, b.id));
  const baseRows = B.filter((b) => matchBase(edQuery, b) && (!edMissingOnly || missingThisYear(b, new Date(), zone(b.la, b.lo)))).sort((a, b) => a.n.localeCompare(b.n));
  const missingCount = edKind === "fleet"
    ? F.filter((t) => !(t.k === "lead" && t.role !== "hlco") && missingThisYear(t, new Date())).length
    : B.filter((b) => missingThisYear(b, new Date(), zone(b.la, b.lo))).length;
  const missingBtn = document.getElementById("edMissing");
  if (missingBtn) missingBtn.textContent = `Missing this year's dates (${missingCount})`;
  const missingNote = document.getElementById("edMissingCount");
  if (missingNote) missingNote.textContent = edMissingOnly ? `${missingCount} missing this year's dates.` : "";
  let otherMatch = "";
  if (q && edKind === "pilots" && aircraftRows.length) otherMatch = `<button type="button" class="editem" data-edjump="fleet">${aircraftRows.length} match${aircraftRows.length === 1 ? "" : "es"} in Aircraft</button>`;
  if (q && edKind === "fleet" && pilotRows.length) otherMatch = `<button type="button" class="editem" data-edjump="pilots">${pilotRows.length} match${pilotRows.length === 1 ? "" : "es"} in Lead pilots</button>`;
  const items =
    edKind === "pilots"
      ? (() => {
          const names = disambiguateNames(pilotRows.map((p) => ({ name: p.leadShow || p.id, orgWord: orgWord(pilotOrg(p.id), p.id), initials: [p.first, p.last].filter(Boolean).join("") })));
          return pilotRows.map((p, index) => `<button type="button" class="editem${edKey === p.id && !edNew ? " on" : ""}" data-edkey="${esc(p.id)}"><b>${esc(names[index])}</b><small>${esc([p.first, p.last].filter(Boolean).join(" ") || "no initials")} · ${esc(p.r || "No aircraft")}</small></button>`);
        })()
      : edKind === "fleet"
      ? (() => {
          const shown = disambiguateNames(aircraftRows.map((t) => ({ name: t.k === "lead" && t.role !== "hlco" && !t.loose && t.pilotId ? (t.leadShow || t.id) : "", orgWord: orgWord(pilotOrg(t.pilotId || t.id), t.pilotId || t.id), initials: "" })));
          return aircraftRows.map(
          (t, index) =>
            `<button type="button" class="editem${(edKey === t.id || edKey === t.aircraftId || edKey === t.r) && !edNew ? " on" : ""}" data-edkey="${esc(t.k === "lead" && t.role !== "hlco" ? (t.aircraftId || t.r || t.id) : t.id)}"><b>${esc(t.k === "lead" && t.role !== "hlco" ? (t.r || t.id) : t.id)}</b><small>${esc(t.k === "lead" && t.role !== "hlco" ? ((t.t || "leadplane") + " · " + (t.loose || !t.pilotId ? "No pilot" : (shown[index] || t.leadShow || t.id))) : ((t.r || "no N-number") + " · " + (t.t || t.k) + " · " + (KIND_LABEL[t.k] || t.k)))}</small></button>`,
        );
        })()
      : baseRows.map(
          (b) =>
            `<button type="button" class="editem${edKey === b.c && !edNew ? " on" : ""}" data-edkey="${esc(b.c)}"><b>${esc(b.n)}</b><small>${esc(b.c)} · ${esc(b.g)}</small></button>`,
        );
  $("edList").innerHTML = (otherMatch + (items.length ? items.join("") : `<div class="edempty">Nothing matches.</div>`));
    if (!keepForm || !document.getElementById("edRecord")) {
    const openDetails = document.querySelector("details.leaddetails") as HTMLDetailsElement | null;
    if (openDetails && leadDetailsKey === (edKey || "")) leadDetailsOpen = openDetails.open;
    else if (leadDetailsKey !== (edKey || "")) leadDetailsOpen = false;
    leadDetailsKey = edKey || "";
    destroyBaseEditorMap();
    $("edForm").innerHTML = edFormHTML();
    paintSilPreview();
    rememberShape();
    bindLeadPage();
    bindEditorLook();
    if (edKind === "base") mountBaseEditorMap();
  } else if (edKind === "fleet" && edDraft) {
    const line = document.getElementById("edUpdated");
    if (line) line.outerHTML = updatedLine(edDraft as Tail) || `<div id="edUpdated"></div>`;
  }
  loadSuggestions();
}

function updatedLine(t: Tail): string {
  const touch = rosterLogRows.find((row) => row.key === t.id || (row.group || []).some((item) => item.key === t.id));
  if (!touch) return "";
  const when = new Date(touch.at);
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(when);
  const clock = localClock(when.getTime());
  return `<div class="ednote" id="edUpdated">Last updated ${esc(day)}, ${esc(clock)}, by ${esc((touch.name || "").slice(0, 1))}</div>`;
}

function readCrewBoxes(): Record<string, string | string[]> {
  const positions: Record<string, string | string[]> = {};
  document.querySelectorAll<HTMLInputElement>("#edForm [data-crew]").forEach((input) => {
    const key = input.dataset.crew || "";
    if (input.dataset.crewMany) {
      const list = Array.isArray(positions[key]) ? (positions[key] as string[]) : [];
      if (input.value.trim()) list.push(input.value);
      positions[key] = list;
    } else positions[key] = input.value;
  });
  return positions;
}

function crewChanged(tail: Tail): boolean {
  const now = readCrewBoxes();
  const was = tail.onboard || {};
  const keys = new Set([...Object.keys(now), ...Object.keys(was)]);
  for (const key of keys) {
    const left = Array.isArray(now[key]) ? (now[key] as string[]).map((item) => item.trim()).filter(Boolean).join("|") : String(now[key] || "").trim();
    const right = Array.isArray(was[key]) ? (was[key] as string[]).filter(Boolean).join("|") : String(was[key] || "").trim();
    if (left.toUpperCase() !== right.toUpperCase()) return true;
  }
  const starts = (document.querySelector("#edForm [data-crew-starts]") as HTMLInputElement | null)?.value || "";
  return !!starts && starts !== phoneDay();
}

function fleetSaveBody(key: string, tail: Tail, name: string, version: number) {
  const versions = rosterVersions as { onboard?: Record<string, number> };
  const status = (document.querySelector("#edForm [data-status]") as HTMLSelectElement | null)?.value || "";
  const until = (document.querySelector("#edForm [data-until]") as HTMLInputElement | null)?.value || "";
  const body: Record<string, unknown> = { kind: "fleet", key, version, record: tail, name, q: tail.q, day: phoneDay(), status: { status, until } };
  const draft = edDraft as Tail | null;
  if (draft && crewChanged(draft)) {
    body.crew = { positions: readCrewBoxes(), starts: (document.querySelector("#edForm [data-crew-starts]") as HTMLInputElement | null)?.value || phoneDay() };
    body.crewVersion = versions.onboard?.[key] || 0;
  }
  return body;
}

function offCardHTML(row: { off?: boolean; offWhy?: string; offSince?: string; ms?: string; pilotOff?: boolean; pilotOffWhy?: string; aircraftOff?: boolean; aircraftOffWhy?: string; leadShow?: string; r?: string; id?: string }): string {
  const bits: string[] = [];
  if (row.pilotOff) bits.push(`<div class="offcard"><b>${esc(row.leadShow || row.id || "Pilot")} is unavailable</b>${row.pilotOffWhy ? esc(row.pilotOffWhy) : ""}</div>`);
  if (row.aircraftOff) bits.push(`<div class="offcard"><b>${esc(row.r || "Aircraft")} is unavailable</b>${row.aircraftOffWhy ? esc(row.aircraftOffWhy) : ""}</div>`);
  if (bits.length) return bits.join("");
  if (!row.off && row.ms !== "ua") return "";
  const why = row.off ? String(row.offWhy || "").trim() : "";
  const since = row.offSince ? "Since " + monthDay(row.offSince) : "";
  return `<div class="offcard"><b>Unavailable</b>${why ? esc(why) : ""}${since ? `<small>${esc(since)}</small>` : ""}</div>`;
}

function offTagHTML(row: { off?: boolean; offWhy?: string; ms?: string }): string {
  if (!row.off && row.ms !== "ua") return "";
  const why = String(row.offWhy || "").trim();
  return `<details class="offtag"><summary>Unavailable</summary>${why ? `<div>${esc(why)}</div>` : ""}</details>`;
}

function fleetStatusText(fl: Tail, flying = false): string {
  if (fl.off || fl.ms === "ua") return flying ? "Unavailable, but it's flying now" : "";
  return statusText(fl, flying);
}

function statusText(fl: Tail, flying = false): string {
  if (!fl.ms) return "";
  const words = fl.ms === "tvl" ? "Traveling" : (STATUS[fl.ms] || {}).words || "";
  let text = words;
  if (fl.statusSince && fl.ms !== "av" && fl.ms !== "a" && fl.ms !== "ana" && fl.ms !== "nr") text += " since " + monthDay(fl.statusSince);
  if (fl.statusUntil) text += " until " + monthDay(fl.statusUntil);
  if (flying && (fl.ms === "do" || fl.ms === "mech" || fl.ms === "ua")) text += ", but it's flying now";
  return text;
}

function statusChoices(t: Tail): string {
  const codes = STATUS_ORDER.filter((code) => code !== "ua");
  return [["", "Automatic (from MAP and days off)"], ...codes.map((code) => [code, code === "tvl" ? "Travel" : STATUS[code].words])].map(([code, words]) => `<option value="${code}"${(t.ms === "ua" ? "" : t.ms || "") === code ? " selected" : ""}>${esc(words)}</option>`).join("");
}

function edEndHTML(): string {
  return `<div class="edend"><button type="button" class="edsave" id="edSaveBottom">Save</button><div id="edErrBottom" class="ederr"></div>${edNew ? "" : `<button type="button" class="edquiet" id="edRemove">Remove from Tanker TV</button>`}</div>`;
}

function planeEditorHTML(): string {
  leadPageData = null;
  const t = edDraft as Tail;
  const key = t.aircraftId || t.r || t.id;
  if (!edNew && (!planePageData || planePageData.id !== key)) {
    void loadPlanePage(key).then(() => renderEditor()).catch(() => undefined);
    return `<form class="edform" id="edRecord"><div class="edstick"><h2>${esc(t.r || key)}</h2><div id="edErr" class="ederr"></div></div><p class="ednote">Loading the leadplane page…</p></form>`;
  }
  const row = (planePageData && planePageData.row) || { r: t.r, h: t.h, t: t.t, sil: t.sil, o: t.o, spd: t.spd, color: t.color, off: t.off, offWhy: t.offWhy, pilotId: "", leadShow: "" };
  const pilotId = planePilotPick || String(row.pilotId || "");
  const flying = row.pilotId ? (String(row.leadShow || row.pilotId) + " is flying it") : "No pilot";
  const hist = (planePageData && planePageData.history) || [];
  const shownHist = hist.slice(0, planeHistShown);
  const pilots = [...((planePageData && planePageData.pilots) || rosterPilots)].sort((a, b) => compareLeadNumbers(a.id, b.id));
  const names = disambiguateNames(pilots.map((item) => ({ name: item.leadShow || item.id, orgWord: orgWord({ org: item.org, flyingFor: item.flyingFor }, item.id), initials: [item.first, item.last].filter(Boolean).join("") })));
  return `<form class="edform leadpage" id="edRecord">
    <div class="edstick">
      <div class="edtitle"><p id="leadBig">${esc(String(row.r || t.r || key))}</p>
      <p class="ednote">${esc(flying)}</p></div>
      <button type="button" class="edsave" id="edSave">Save</button>
      <div id="edErr" class="ederr"></div>
    </div>
    ${offSwitchHTML({ off: !!row.off, offWhy: String(row.offWhy || "") })}
    <div class="edcols"><div class="edcol">
    <div class="edbox"><span class="ednum">1</span><div><h3>Aircraft details</h3>
      <div class="edgrid">
        <label class="wide">N-number<span class="nlook"><input data-f="r" value="${esc(String(row.r || ""))}"><button type="button" id="edLookup">Look up</button></span></label>
        ${input("t", "Make and model", String(row.t || ""), "", true)}
        <label class="wide">Silhouette<span class="silrow"><select data-f="sil">${silOptions(String(row.sil || ""))}</select><span id="edSilPrev"></span></span></label>
        ${input("color", "Color", String(row.color || ""), "", true)}
        ${input("o", "Owner", String(row.o || ""), "", true)}
        <label>Cruise speed (kts TAS)<span id="edSpdNote" class="ednote"></span><input data-f="spd" value="${row.spd != null ? esc(String(row.spd)) : ""}"></label>
        ${input("h", "ADS-B hex", String(row.h || ""), note("Matches the live feed. Blank means no position."))}
      </div>
    </div></div>
    </div><div class="edcol">
    <div class="edbox"><span class="ednum">2</span><div><h3>Pilot</h3>
      <select id="planePilot"><option value="">No pilot</option>${pilots.map((item, index) => `<option value="${esc(item.id)}"${item.id === pilotId ? " selected" : ""}>${esc(names[index])}${item.r && item.id !== pilotId ? " · has " + esc(item.r) : ""}</option>`).join("")}</select>
      ${row.pilotId ? `<button type="button" class="airacts" id="planeTakeOff">Take ${esc(String(row.leadShow || row.pilotId))} off</button>` : ""}
      <div id="leadMoveAsk" class="ednote" ${leadMoveAsk ? "" : "hidden"}>${leadMoveAsk ? esc(leadMoveAsk.error) + `<div class="twoin"><button type="button" id="leadMoveYes">${esc(leadMoveAsk.yes)}</button><button type="button" id="leadMoveNo">Cancel</button></div>` : ""}</div>
    </div></div>
    <div class="edbox"><span class="ednum">3</span><div><h3>Who has had it</h3>
      ${shownHist.map((item) => {
        const fromWords = item.from === "2000-01-01" ? "Before Tanker TV" : monthDay(item.from);
        const toWords = item.to ? monthDay(item.to) : "now";
        const when = item.to && item.from === item.to ? fromWords : `${fromWords} to ${toWords}`;
        return `<p class="ednote">${esc(item.leadShow || item.cs)}, ${esc(when)}</p>`;
      }).join("") || `<p class="ednote">Nobody yet.</p>`}
      ${hist.length > planeHistShown ? `<button type="button" id="planeHistMore">Show more</button>` : ""}
    </div></div>
    <div class="edbox"><span class="ednum">4</span><div><h3>Legs</h3><div id="planeLegs"><p class="ednote">Loading legs…</p></div></div></div>
    </div></div>
    <div class="edend"><button type="button" class="edsave" id="edSaveBottom">Save</button><div id="edErrBottom" class="ederr"></div>${edNew ? "" : `<button type="button" class="edquiet" id="edRemove">Remove from Tanker TV</button>`}</div>
    <input type="hidden" data-f="id" value="${esc(key)}">
    <input type="hidden" data-f="k" value="lead">
    <input type="hidden" data-f="g" value="0">
  </form>`;
}

async function loadPlanePage(id: string) {
  const r = await apiFetch("/api/plane?id=" + encodeURIComponent(id), { cache: "no-store", headers: editorHeaders() });
  if (!r.ok) throw new Error("plane");
  planePageData = await r.json();
}

function edFormHTML(): string {
  if (addAsk) {
    return `<div class="edform"><p>What do you want to add?</p><div class="twoin"><button type="button" data-addkind="pilot">Lead pilot</button><button type="button" data-addkind="plane">Leadplane</button><button type="button" data-addkind="other">Other aircraft</button></div></div>`;
  }
  if (!edDraft) return `<div class="edform edempty">Pick a row, or add one.</div>`;
  if (planeOpen() || (edNew && edKind === "fleet" && (edDraft as Tail).k === "lead" && edPlane)) return planeEditorHTML();
  if (edKind === "pilots" || leadOpen()) return leadEditorHTML();
  if (edKind === "fleet") {
    const t = edDraft as Tail;
    if (isLeadPage(t) && !edNew) return leadEditorHTML();
    const tailKind = t.k === "lead" || t.k === "aa";
    const crewOn = !!(POSITIONS[t.k] || t.k === "vlat");
    return `<form class="edform" id="edRecord">
      <div class="edstick">
        <div class="edtitle"><h2>${esc(edNew ? "New aircraft" : (t.k === "lead" ? leadShown(t) : t.id))}</h2>
        ${updatedLine(t) || `<div id="edUpdated"></div>`}</div>
        <button type="button" class="edsave" id="edSave">Save</button>
        <div id="edErr" class="ederr"></div>
      </div>
      ${offSwitchHTML(t)}
      <div class="edcols"><div class="edcol">
      <div class="edbox"><span class="ednum">1</span><div><h3>Aircraft details</h3>
      <div class="edgrid">
        ${input("id", t.k === "aa" ? "Air attack number" : "Tanker number", t.id)}
        <label class="wide">N-number<span class="nlook"><input data-f="r" value="${esc(t.r)}"><button type="button" id="edLookup">Look up</button></span></label>
        ${input("t", "Make and model", t.t, "", true)}
        <label class="wide">Silhouette<span class="silrow"><select data-f="sil">${silOptions(t.sil)}</select><span id="edSilPrev"></span></span></label>
        ${input("o", "Owner", t.o, "", true)}
        <label>Kind<select data-f="k">${KIND_ORDER.map((k) => `<option value="${k}"${t.k === k ? " selected" : ""}>${esc(KIND_LABEL[k as Tail["k"]])}</option>`).join("")}</select></label>
        <label class="edcheck"><input type="checkbox" data-f="v"${t.v ? " checked" : ""}> VLAT flag</label>
      </div>
      <div id="edMaffs" class="edchecks"${t.k === "lat" ? "" : " hidden"}>
        <label class="edcheck wide"><input type="checkbox" data-f="mf"${t.mf ? " checked" : ""}> MAFFS</label>
      </div>
      <div id="edLock" class="ednote"${t.k === "vlat" || t.mf ? "" : " hidden"}>Lead/ASM is required for every ${t.k === "vlat" ? "VLAT" : "MAFFS"} drop. The Non-IA toggles stay off.</div>
      <div id="edNia" class="edchecks"${t.k === "lat" && !t.mf ? "" : " hidden"}>
        <label class="edcheck wide"><input type="checkbox" data-f="nia"${t.nia ? " checked" : ""}> Non-IA Rated Airtanker (Lead/ASM Required)</label>
        <label class="edcheck wide" id="edAktp"${t.nia ? "" : " hidden"}><input type="checkbox" data-f="aktp"${t.aktp ? " checked" : ""}> AKTP on board (right seat)</label>
      </div>
      <div id="edSpd">
        <label>Cruise speed (kts TAS)<input data-f="spd" value="${t.spd != null ? esc(String(t.spd)) : ""}"><span id="edSpdNote" class="ednote"></span></label>
      </div>
      <div id="edLead"${t.k === "lead" ? "" : " hidden"}>${qualsTableHTML(t.q || {})}<label class="edcheck"><input type="checkbox" data-f="leadMatch"${t.leadMatch === false ? "" : " checked"}> Use in Lead/ASM matching</label></div>
      <div class="edgrid">
        ${input("h", "ADS-B hex", t.h, note("Matches the live feed. Blank means no position."))}
        ${input("g", "Gallons", String(t.g), note("Used on ETE and the ramp line."))}
      </div>
      <input type="hidden" data-f="hb" value="${esc(t.hb || "")}">
      <input type="hidden" data-f="src" value="${esc(t.src || "")}">
      <input type="hidden" data-f="delay" value="${t.delay != null ? esc(String(t.delay)) : ""}">
      </div></div>
      <div id="edCrew" class="edbox full"${crewOn ? "" : " hidden"}><div class="edboxhead"><span class="ednum">2</span><h3>Crew</h3></div>
        <div class="ednote">Initials only. Leave a box empty if you do not know.</div>
        ${crewBoxesHTML(t.k, t.onboard || {})}
        <label>Starts on<input data-crew-starts type="date" value="${esc(phoneDay())}"></label>
        ${nextCrewHTML(t)}
        <button type="button" id="edCrewClear">Clear all</button>
      </div>
      </div><div class="edcol">
      <div class="edbox"><span class="ednum">${crewOn ? "3" : "2"}</span><div><h3>MAP and days off</h3>
        <div class="edsub">Federal MAP</div>
        <div class="ednote">MAP windows decide On MAP and Off MAP.</div>
        <div id="edMaps">${mapRows(t.mp)}</div>
        <button type="button" data-mpadd>Add MAP window</button>
        <div class="edsub">State contract</div>
        <div id="edContracts">${(t.sc || []).map(scRow).join("")}</div>
        <button type="button" data-scadd>Add state contract</button>
        <div class="edsub">Days off</div>
        ${daysOffEditorHTML(t)}
      </div></div>
      <div class="edbox full"><div class="edboxhead"><span class="ednum">${crewOn ? "4" : "3"}</span><h3>Status</h3></div>
        <label>Status<select data-status>${statusChoices(t)}</select></label>
        <label>Until<input data-until type="date" value="${esc(t.statusUntil || "")}"></label>
      </div>
      </div></div>
      ${edEndHTML()}
    </form>`;
  }
  const b = edDraft as Base;
  const checks: [string, string, boolean, string][] = [
    ["v", "VLAT capable", b.v, "Shown as a tag and used by the VLAT filter."],
    ["l", "LAT capable", b.l, "Shown as a tag."],
    ["m", "MAFFS", b.m, "Shown as a tag and used by the MAFFS filter."],
    ["s", "Takes SEATs", !!b.s, "Shown as a tag and used by the SEAT filter."],
    ["s2", "Takes S-2Ts", !!b.s2, "S-2Ts can use this base even without LAT."],
    ["hl", "Hot loading", b.hl, "Shown as a tag and used by the hot-load filter."],
    ["fl", "Fuel and load", b.fl, "Shown as a tag and used by the fuel-and-load filter."],
    ["hr", "HR flag", b.hr, "Stored on the base. The board does not show it."],
    ["bf", "FAA coordinates", b.bf, "Shown as a tag when the point was backfilled from FAA data."],
  ];
  const ja = (b.ja || []).map((p, i) => `<div class="mprow" data-ja><span class="janum">${i + 1}</span><input data-jala inputmode="decimal" placeholder="Latitude" aria-label="Jettison latitude" value="${Number.isFinite(p.la) ? String(p.la) : ""}"><input data-jalo inputmode="decimal" placeholder="Longitude" aria-label="Jettison longitude" value="${Number.isFinite(p.lo) ? String(p.lo) : ""}"><button type="button" data-jadel>Remove</button></div>`).join("");
  return `<form class="edform" id="edRecord">
    <div class="edstick">
      <div class="edtitle"><h2>${esc(edNew ? "New base" : b.c)}</h2><p class="ednote">${esc(b.n || "")}</p></div>
      <button type="button" class="edsave" id="edSave">Save</button>
      <div id="edErr" class="ederr"></div>
    </div>
    ${offSwitchHTML(b)}
    <div class="edcols"><div class="edcol">
    <div class="edbox"><span class="ednum">1</span><div><h3>Name and place</h3><div class="edgrid">
      ${input("n", "Name", b.n, "", true)}
      ${input("c", "Code", b.c)}
      <label class="wide">Region<select data-f="g">${GACCS.map((g) => `<option value="${g.code}"${b.g === g.code ? " selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>
      ${input("el", "Elevation, ft", Number.isFinite(b.el) ? String(b.el) : "")}
      <div class="latlon">${input("la", "Latitude", Number.isFinite(b.la) ? String(b.la) : "")}${input("lo", "Longitude", Number.isFinite(b.lo) ? String(b.lo) : "")}</div>
    </div>
    <div id="edBaseMap" class="edmap" role="application" aria-label="Base map"></div>
    <div class="edmapbar"><p class="ednote">${esc(L.Browser.mobile ? "One finger scrolls the page. Two fingers move the map. One finger on a marker drags it." : "Drag the house to the base, or tap the spot. Drag a number to move a jettison area.")}</p><button type="button" id="edUndoMove">Undo move</button></div>
    <p class="ednote edslot" id="edElevNote">Check the elevation too</p>
    <p class="ednote edslot" id="edFaaNote">FAA coordinates turned off because the house was set by hand.</p>
    <div class="edsub">Retardant jettison areas</div>
    <div class="ednote">Up to 5 points. West longitude can be typed without a minus sign.</div>
    <div id="edJa">${ja}</div>
    <button type="button" data-jaadd>Add jettison area</button>
    <div id="edJaFar">${jaFarHTML(b)}</div>
    <label class="wide">Source<input data-f="src" maxlength="80" value="${esc(b.src || "")}">${note("Where the data came from and its date.")}</label>
    </div></div>
    </div><div class="edcol">
    <div class="edbox"><span class="ednum">2</span><div><h3>MAP</h3>
      <div class="ednote">Open or closed on the Tac Report comes from these dates.</div>
      <div id="edMaps">${mapRows(b.mp)}</div>
      <button type="button" data-mpadd>Add MAP window</button>
    </div></div>
    <div class="edbox"><span class="ednum">3</span><div><h3>Capabilities</h3>
      <div class="edsub">What the base can do</div>
      <div class="edchecks">${checks.map(([name, label, on, hint]) => `<label class="edcheck"><input type="checkbox" data-f="${name}"${on ? " checked" : ""}>${label}<span class="ednote">${hint}</span></label>`).join("")}</div>
      <div class="edsub">Ramp</div>
      <div class="edgrid">
      ${input("p", "Pits", b.p)}
      ${input("pk", "Parking", b.pk)}
      ${input("ls", "Simultaneous loads", b.ls)}
      ${input("oc", "Offload", b.oc)}
      ${input("rt", "Retardant", b.rt, "", true)}
      ${input("rf", "Ramp frequency", b.rf)}
      ${input("d", "Dispatch", b.d, "", true)}
      ${input("hz", "Hazards", b.hz, "", true)}
      </div>
    </div></div>
    </div></div>
    ${edEndHTML()}
  </form>`;
}

function silOptions(selected: string | undefined): string {
  const cur = selected || "";
  const opts = [`<option value="">Match the make and model</option>`];
  for (const s of shapeChoices()) {
    opts.push(`<option value="${esc(s.key)}"${cur === s.key ? " selected" : ""}>${esc(s.name)}</option>`);
  }
  opts.push(`<option value="GENERIC"${cur === "GENERIC" ? " selected" : ""}>Chevron (unknown)</option>`);
  return opts.join("");
}

function paintSilPreview() {
  const el = document.getElementById("edSilPrev");
  if (!el) return;
  const sil = fieldVal("sil");
  const type = fieldVal("t");
  const key = shapeKey(type, "", sil, fieldVal("k") === "scooper");
  el.innerHTML = svg(key, { color: "#20558A", heading: 0, size: 44 });
}

/** Shape whose typical cruise is currently in the box, so a later pick can replace only that number. */
let edCruiseSil = "";

function shapeNow(): string {
  const sil = fieldVal("sil");
  return shapeKey(fieldVal("t"), "", sil, fieldVal("k") === "scooper");
}

function paintCruiseNote() {
  const note = document.getElementById("edSpdNote");
  const box = document.querySelector('#edForm [data-f="spd"]') as HTMLInputElement | null;
  if (!note) return;
  const typed = fieldVal("spd").trim();
  const typical = typicalCruiseKt(fieldVal("t"));
  const ete = eteRowFor({ k: fieldVal("k") as Tail["k"], t: fieldVal("t") });
  if (!fieldVal("r") && !fieldVal("t")) {
    note.textContent = "Add an N-number to fill this in";
    if (box && !typed) box.value = "";
    return;
  }
  if (ete && !typed) {
    note.textContent = "Filled in from the model";
    if (box) box.value = `${ete.fire} loaded, ${ete.repo == null ? "no unloaded" : ete.repo + " unloaded"}`;
    return;
  }
  if (typed && typical != null && typed === String(typical)) note.textContent = "Typical for this model";
  else if (typed && !/loaded/i.test(typed)) note.textContent = "Entered by hand";
  else if (typical != null) {
    note.textContent = "Typical for this model";
    if (box && !typed) box.value = String(typical);
  } else if (ete) note.textContent = "Filled in from the model";
  else note.textContent = "Lookup failed or the model is not known. Speed left blank.";
}

function rememberShape() {
  if (!document.getElementById("edSpdNote")) return;
  edCruiseSil = shapeNow();
  paintCruiseNote();
}

function onSilhouetteChange() {
  const box = document.querySelector('#edForm [data-f="spd"]') as HTMLInputElement | null;
  const next = shapeNow();
  if (box) {
    const typical = typicalCruiseKt(fieldVal("t")) ?? cruiseTas(next);
    const prev = cruiseTas(edCruiseSil);
    const cur = box.value.trim();
    if (!cur || (prev != null && cur === String(prev))) box.value = typical != null ? String(typical) : "";
  }
  edCruiseSil = next;
  paintCruiseNote();
}

async function lookupReg() {
  const n = fieldVal("r").trim();
  const errEl = document.getElementById("edErr");
  if (!n) {
    if (errEl) errEl.textContent = "Enter an N-number.";
    return;
  }
  const btn = document.getElementById("edLookup") as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  try {
    const r = await apiFetch("/api/reg?n=" + encodeURIComponent(n), { cache: "no-store" });
    const j = await r.json();
    if (!j || !j.ok) {
      if (errEl) errEl.textContent = (j && j.error) || "Registry lookup failed.";
      return;
    }
    const fill = registryFill(j);
    const typeEl = document.querySelector('#edForm [data-f="t"]') as HTMLInputElement | null;
    const silEl = document.querySelector('#edForm [data-f="sil"]') as HTMLSelectElement | null;
    const hexEl = document.querySelector('#edForm [data-f="h"]') as HTMLInputElement | null;
    if (typeEl && fill.label) typeEl.value = fill.label;
    if (silEl) silEl.value = fill.sil;
    let note = "";
    if (hexEl && fill.hex) {
      const cur = hexEl.value.trim().toLowerCase();
      if (!cur) hexEl.value = fill.hex;
      else if (cur !== fill.hex) note = `Registry hex is ${fill.hex}. This form still has ${cur}.`;
    }
    const spdEl = document.querySelector('#edForm [data-f="spd"]') as HTMLInputElement | null;
    if (fill.spd == null) {
      const kind = fieldVal("k") as Tail["k"];
      const ete = eteRowFor({ k: kind, t: fill.label }) || eteRowFor({ k: kind, t: fieldVal("t") });
      if (!ete && spdEl && !(edDraft as Tail | null)?.spd) spdEl.value = "";
      const miss = ete ? "" : "Lookup failed or the model is not known. Speed left blank.";
      note = note ? note + " " + miss : miss;
    } else if (spdEl) {
      const typed = spdEl.value.trim();
      const hand = typed && typed !== String(fill.spd) && !/loaded/i.test(typed) && (edDraft as Tail | null)?.spd != null;
      if (!hand) spdEl.value = String(fill.spd);
    }
    if (errEl) errEl.textContent = note;
    paintSilPreview();
    edCruiseSil = shapeNow();
    paintCruiseNote();
  } catch {
    if (errEl) errEl.textContent = "Registry lookup failed.";
  } finally {
    if (btn) btn.disabled = false;
  }
}

function showEdErr(msg: string) {
  const errEl = document.getElementById("edErr");
  if (errEl) errEl.textContent = msg;
  const bottom = document.getElementById("edErrBottom");
  if (bottom) bottom.textContent = saveFromBottom ? msg : "";
  edToast(msg);
}

let saveBusy = false;
let pendingConflict: { kind: "fleet" | "base"; key: string; record: Tail | Base; version: number; current: Tail | Base | null; undoId?: string; remove?: boolean } | null = null;

async function postRoster(path: string, body: Record<string, unknown>) {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...editorHeaders() },
      body: JSON.stringify({ ...body, pilotsPlanes: 1 }),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: "The server did not save it." };
    }
    return { status: r.status, body: parsed };
  } catch (err) {
    const reason = err instanceof Error && err.name === "AbortError" ? "The server took too long." : "The network request failed.";
    return { status: 0, body: { error: reason } };
  } finally {
    window.clearTimeout(timer);
  }
}

function saveVersion(kind: "fleet" | "base", key: string | null, adding: boolean) {
  if (!adding) return openVersion;
  return recordVersion(kind, key);
}

function rememberLeadTyping() {
  if (!leadPageData || !document.getElementById("leadFirst")) return;
  const profile = leadPageData.profile;
  profile.first = (document.getElementById("leadFirst") as HTMLInputElement).value;
  profile.last = (document.getElementById("leadLast") as HTMLInputElement).value;
  profile.org = (document.getElementById("leadOrg") as HTMLSelectElement).value;
  profile.company = (document.getElementById("leadCompany") as HTMLInputElement | null)?.value || "";
  profile.flyingFor = (document.getElementById("leadFly") as HTMLSelectElement | null)?.value || "fs";
  const loc = (document.getElementById("leadLoc") as HTMLSelectElement).value;
  profile.locMode = loc === "auto" ? "auto" : "set";
  profile.locText = loc === "other" ? (document.getElementById("leadLocOther") as HTMLInputElement).value : loc === "auto" ? "" : loc;
  const gacc = (document.getElementById("leadGacc") as HTMLSelectElement).value;
  profile.gaccMode = gacc ? "set" : "auto";
  profile.gacc = gacc;
  readLeadSeats();
}

async function saveLeadEditor(name: string, forcedVersion?: number, moveTail = false, confirmJoin = false) {
  if (edNew && !edKey) {
    const typed = fieldVal("id").toUpperCase();
    if (!/^[A-Z]-\d+$/.test(typed)) {
      showEdErr("Type a Lead number.");
      return;
    }
    edKey = typed;
    (edDraft as Tail).id = typed;
  }
  if (!edNew && (!leadPageData || !edKey)) {
    showEdErr("Not saved. The Lead page is still loading.");
    return;
  }
  if (edNew && !leadPageData) {
    const result = await postRoster("/api/roster/lead", { key: edKey, name, day: phoneDay(), add: true, first: "", last: "", org: "fs", aircraft: "none", record: { id: edKey, k: "lead", r: "", h: "", t: "", o: "", g: 0, v: false } });
    if (result.status !== 200 || result.body.ok !== true) {
      showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
      return;
    }
    edNew = false;
    await loadSharedRoster();
    leadPageData = null;
    await loadLeadPage(edKey || "");
    renderEditor();
    return;
  }
  const read = readTail();
  if ("error" in read) {
    showEdErr(read.error);
    return;
  }
  const draft = edDraft as Tail;
  read.tail.mp = draft.mp;
  read.tail.do = draft.do;
  read.tail.wk = draft.wk;
  read.tail.wkAdd = draft.wkAdd;
  read.tail.wkSkip = draft.wkSkip;
  read.tail.staff7 = draft.staff7;
  read.tail.sc = draft.sc;
  const body = { ...leadSaveBody(name, moveTail, confirmJoin), record: read.tail, q: read.tail.q, trainFor: read.tail.trainFor || "", version: forcedVersion ?? (leadPageData ? leadPageData.version : 0) };
  saveBusy = true;
  setSaveButtons(true);
  let result = await postRoster("/api/roster/lead", body);
  if (result.status === 409 && result.body.moveTail) {
    saveBusy = false;
    setSaveButtons(false);
    rememberLeadTyping();
    leadAirPick = String(body.aircraft || "");
    leadMoveAsk = { error: String(result.body.error || "Give this aircraft to this pilot?"), yes: "Yes, give it to " + String((edDraft as Tail).leadShow || leadShown(edDraft as Tail) || "this pilot"), page: edKey || "" };
    renderEditor();
    return;
  }
  if (result.status === 409 && String(result.body.error || "").includes("Refresh the page")) {
    showEdErr("Tanker TV was updated. Refresh the page.");
    saveBusy = false;
    setSaveButtons(false);
    return;
  }
  if (result.status === 409 && result.body.joinCrew) {
    if (!window.confirm(String(result.body.error || "That pilot is already in a crew. End the old crew?"))) {
      saveBusy = false;
      setSaveButtons(false);
      return;
    }
    result = await postRoster("/api/roster/lead", { ...body, crew: { ...(body.crew as object), confirmJoin: true }, moveTail: true });
  }
  saveBusy = false;
  setSaveButtons(false);
  if (result.status === 409) {
    showEdErr("Someone else changed this Lead first. What you typed is still here.");
    return;
  }
  if (result.status !== 200 || result.body.ok !== true) {
    showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
    return;
  }
  editorDirty = false;
  leadAirPick = "";
  await loadSharedRoster();
  leadPageData = null;
  await loadLeadPage(edKey || "");
  const saved = F.find((row) => row.id === edKey || row.pilotId === edKey);
  if (saved) edDraft = structuredClone(saved);
  else {
    const pilot = rosterPilots.find((row) => row.id === edKey);
    if (pilot) edDraft = { id: pilot.id, r: pilot.r || "", h: pilot.h || "", t: "", o: "", g: 0, v: false, k: "lead", q: pilot.q, leadShow: pilot.leadShow } as Tail;
  }
  edToast("Saved for everyone.");
  renderEditor();
  void paintRosterLog(true);
}

async function savePlaneEditor(name: string, extra: Record<string, unknown> = {}) {
  const t = edDraft as Tail;
  const key = edKey || t.aircraftId || t.r || t.id;
  const record = {
    r: fieldVal("r").toUpperCase(),
    h: fieldVal("h").toLowerCase(),
    t: fieldVal("t"),
    sil: fieldVal("sil"),
    o: fieldVal("o"),
    spd: fieldVal("spd"),
    color: fieldVal("color"),
    off: !!(document.getElementById("edOff") as HTMLInputElement | null)?.checked,
    offWhy: ((document.getElementById("edOffText") as HTMLTextAreaElement | null)?.value || "").trim(),
  };
  const pilotId = (document.getElementById("planePilot") as HTMLSelectElement | null)?.value || "";
  saveBusy = true;
  setSaveButtons(true);
  let result = await postRoster("/api/roster/plane", { key, name, day: phoneDay(), record, pilotId: pilotId || undefined, add: edNew, ...extra });
  if (result.status === 409 && (result.body.moveTail || result.body.movePilot)) {
    saveBusy = false;
    setSaveButtons(false);
    planePilotPick = pilotId;
    leadMoveAsk = { error: String(result.body.error || ""), yes: result.body.movePilot ? "Yes, move them" : "Yes, give it to " + String(result.body.to ? spokenPilot(String(result.body.to)) : "this pilot"), page: edKey || "" };
    renderEditor();
    return;
  }
  saveBusy = false;
  setSaveButtons(false);
  if (result.status !== 200 || result.body.ok !== true) {
    showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
    return;
  }
  editorDirty = false;
  edNew = false;
  planePilotPick = "";
  await loadSharedRoster();
  planePageData = null;
  leadPageData = null;
  edKey = record.r || key;
  const found = F.find((row) => row.aircraftId === edKey || row.r === edKey);
  if (found) edDraft = structuredClone(found);
  edToast("Saved for everyone.");
  renderEditor();
  void paintRosterLog(true);
}

async function saveEditor(forcedVersion?: number) {
  if (saveBusy) return;
  if (!rosterReady || !rosterSavingOn) {
    showEdErr("Not saved. The shared roster is not ready.");
    return;
  }
  const name = editorName();
  if (!name) {
    showEdErr("Type your name before the first save.");
    return;
  }
  localStorage.setItem(EDITOR_NAME_KEY, name);
    if (leadOpen()) {
      await saveLeadEditor(name, forcedVersion);
      return;
    }
    if (planeOpen()) {
      await savePlaneEditor(name);
      return;
    }
    if (edKind === "fleet") {
    applyKnownTail();
    const read = readTail();
    if ("error" in read) {
      showEdErr(read.error);
      return;
    }
    const others = F.filter((t) => (edNew || t.id !== edKey) && !((read.tail.k === "lead" || read.tail.k === "aa") && t.h && t.h === read.tail.h && (t.k === "lead" || t.k === "aa")));
    const err = tailError(read.tail, others);
    if (err) {
      showEdErr(err);
      return;
    }
    if (edLegacyDates && edWeekChosen) {
      const today = new Date().toLocaleDateString("en-CA");
      if (edLegacyDates.some((day) => day >= today) && !window.confirm("Replace the saved days off? Some of those dates are today or later.")) return;
    }
    saveBusy = true;
    setSaveButtons(true);
    edToast("Saving...");
    if (read.tail.r) {
      const looked = hexForNNumber(read.tail.r);
      if (looked) read.tail.h = looked;
    }
    const key = edNew ? read.tail.id : edKey || read.tail.id;
    let result: { status: number; body: Record<string, unknown> };
    try {
      result = await postRoster("/api/roster/save", fleetSaveBody(key, read.tail, name, forcedVersion ?? saveVersion("fleet", key, edNew)));
        if (result.status === 409 && result.body.moveTail) {
        const from = String(result.body.from || "");
        const to = String(result.body.to || key);
        const tailName = String(result.body.tail || read.tail.r || "");
        if (!window.confirm(`Move ${tailName} from ${from} to ${to}? ${from} will have no aircraft.`)) {
          saveBusy = false;
          setSaveButtons(false);
          return;
        }
        result = await postRoster("/api/roster/save", { ...fleetSaveBody(key, read.tail, name, forcedVersion ?? saveVersion("fleet", key, edNew)), moveTail: true });
      }
    } finally {
      saveBusy = false;
      setSaveButtons(false);
    }
    if (result.status === 409) {
      pendingConflict = { kind: "fleet", key, record: read.tail, version: Number(result.body.version || 0), current: (result.body.current as Tail) || null };
      edDraft = structuredClone(read.tail);
      showEdErr("Someone else changed this. Choose Keep theirs or Save mine anyway.");
      render();
      return;
    }
    if (result.status !== 200 || result.body.ok !== true) {
      showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
      return;
    }
    applySavedRoster(result.body);
    editorDirty = false;
    rosterConflict = "";
    edKey = read.tail.id;
    const savedTail = F.find((row) => row.id === edKey) || read.tail;
    edDraft = structuredClone(savedTail);
    loadDaysOffEditor(savedTail);
    openVersion = recordVersion("fleet", edKey);
  } else {
    const read = readBase();
    if ("error" in read) {
      showEdErr(read.error);
      return;
    }
    const others = B.filter((b) => edNew || b.c !== edKey);
    const err = baseError(read.base, others) || jettisonFarError(read.base, jaFarOk);
    if (err) {
      showEdErr(err);
      return;
    }
    saveBusy = true;
    setSaveButtons(true);
    edToast("Saving...");
    const key = edNew ? read.base.c : edKey || read.base.c;
    const savedBase = edNew ? null : B.find((row) => row.c === edKey);
    let confirmMove = false;
    if (savedBase && Number.isFinite(savedBase.la) && Number.isFinite(read.base.la)) {
      const moved = distNM(savedBase.la, savedBase.lo, read.base.la, read.base.lo);
      if (moved > 1) {
        if (!window.confirm(`This moves ${read.base.c} ${moved.toFixed(1)} NM. Tanker ETAs and distances to every fire will change. Save it?`)) return;
        confirmMove = true;
        const elev = document.getElementById("edElevNote");
        if (elev) elev.classList.add("on");
      }
    }
    let result: { status: number; body: Record<string, unknown> };
    try {
      result = await postRoster("/api/roster/save", { kind: "base", key, version: forcedVersion ?? saveVersion("base", key, edNew), record: read.base, name, confirmMove, ...(jaFarOk ? { jaFar: true } : {}) });
      if (result.status === 409 && result.body.confirmMove) {
        if (!window.confirm(String(result.body.error || "Save this move?"))) {
          saveBusy = false;
          setSaveButtons(false);
          return;
        }
        result = await postRoster("/api/roster/save", { kind: "base", key, version: forcedVersion ?? saveVersion("base", key, edNew), record: read.base, name, confirmMove: true, ...(jaFarOk ? { jaFar: true } : {}) });
      }
    } finally {
      saveBusy = false;
      setSaveButtons(false);
    }
    if (result.status === 409) {
      pendingConflict = { kind: "base", key, record: read.base, version: Number(result.body.version || 0), current: (result.body.current as Base) || null };
      edDraft = structuredClone(read.base);
      showEdErr("Someone else changed this. Choose Keep theirs or Save mine anyway.");
      render();
      return;
    }
    if (result.status !== 200 || result.body.ok !== true) {
      showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
      return;
    }
    applySavedRoster(result.body);
    editorDirty = false;
    rosterConflict = "";
    edKey = read.base.c;
    edDraft = structuredClone(read.base);
    openVersion = recordVersion("base", edKey);
  }
  edNew = false;
  edQuery = "";
  jaFarOk = false;
  const starts = (document.querySelector("#edForm [data-crew-starts]") as HTMLInputElement | null)?.value || "";
  edToast(starts && starts > phoneDay() ? "Saved. New crew starts " + monthDay(starts) + "." : "Saved for everyone.");
  void paintRosterLog(true);
  render();
}

let rosterLogOffset = 0;
async function paintRosterLog(reset = false) {
  const box = document.getElementById("rosterLog");
  if (!box || !editorUnlocked()) return;
  if (reset) {
    rosterLogOffset = 0;
    rosterLogRows = [];
  }
  const r = await apiFetch(`/api/roster/log?offset=${rosterLogOffset}&limit=50`, { cache: "no-store", headers: editorHeaders() });
  if (!r.ok) return;
  const body = await r.json();
  const incoming = (body.rows || []) as LogRow[];
  const seen = new Set(rosterLogRows.map((row) => row.id));
  for (const row of incoming) if (!seen.has(row.id)) rosterLogRows.push(row);
  rosterLogMore = !!body.more;
  const rows = rosterLogRows.map((row) => {
    const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(row.at));
    if (row.group) return `<div class="ednote">${logGroupHTML(`${esc(when)} · ${esc(row.name)} · ${esc(row.summary)}`, row.group, `<button type="button" data-undo="${esc(row.id)}">Undo</button>`)}</div>`;
    return `<div class="ednote">${esc(when)} · ${esc(row.name)} · ${esc(row.summary)} <button type="button" data-undo="${esc(row.id)}">Undo</button></div>`;
  }).join("");
  box.innerHTML = `<details id="rosterLogBox"${rosterLogOpen ? " open" : ""}><summary aria-expanded="${rosterLogOpen ? "true" : "false"}">Recent changes</summary><div id="rosterLogList">${rows || `<div class="ednote">No changes yet.</div>`}${rosterLogMore ? `<button type="button" id="rosterMore">Show more</button>` : ""}</div></details>`;
  const logBox = document.getElementById("rosterLogBox") as HTMLDetailsElement | null;
  if (logBox) logBox.addEventListener("toggle", () => {
    rosterLogOpen = logBox.open;
    logBox.querySelector("summary")?.setAttribute("aria-expanded", logBox.open ? "true" : "false");
  });
  if (mode === "editor" && !editorDirty && document.getElementById("edRecord")) renderEditor(true);
}

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map((item) => stableValue(item)).sort().join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value as object).sort().map((key) => key + ":" + stableValue((value as Record<string, unknown>)[key])).join(",") + "}";
  }
  return JSON.stringify(value ?? null);
}

const FIELD_WORDS: Record<string, string> = {
  id: "tanker number",
  r: "N-number",
  h: "hex",
  t: "type",
  o: "owner",
  g: "gallons",
  v: "VLAT",
  k: "kind",
  nia: "Non-IA",
  aktp: "AKTP",
  mf: "MAFFS",
  role: "role",
  spd: "cruise speed",
  delay: "delay",
  mp: "MAP dates",
  do: "days off",
  wk: "days off",
  wkAdd: "added days off",
  wkSkip: "skipped days off",
  staff7: "7 day staffing",
  leadMatch: "Lead/ASM matching",
  sil: "silhouette",
  n: "name",
  c: "code",
  la: "latitude",
  lo: "longitude",
  el: "elevation",
  p: "pits",
  pk: "park",
  ls: "simul",
  oc: "offload",
  rt: "retardant",
  rf: "ramp",
  d: "dispatch",
  hz: "hazards",
  s: "takes SEATs",
  s2: "takes S-2Ts",
  ja: "jettison area",
  src: "source",
  hb: "home base",
  sc: "state contract",
};

function plainField(value: unknown, key = ""): string {
  if (key === "k" && value) return kindWord(value);
  if (key === "sc") return contractLogText(value);
  if (["s", "s2", "ja", "src"].includes(key)) return baseValueText(key, value);
  if (value === true) return "Yes";
  if (value == null || value === "" || value === false) return value === false ? "No" : "blank";
  if (Array.isArray(value) && value.length && Array.isArray(value[0])) return (value as string[][]).map((range) => range.join(" - ")).join(", ");
  if (Array.isArray(value)) return value.join(", ") || "blank";
  return String(value);
}

function sameFlag(key: string, left: unknown, right: unknown) {
  if (key !== "s" && key !== "s2" && key !== "nia" && key !== "aktp" && key !== "mf" && key !== "staff7" && key !== "v") return false;
  const off = (value: unknown) => value == null || value === "" || value === false;
  return off(left) && off(right);
}

function conflictHTML() {
  if (!pendingConflict) return "";
  const current = pendingConflict.current || {};
  const mine = pendingConflict.record as unknown as Record<string, unknown>;
  const theirs = current as unknown as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].filter((key) => {
    if (key === "wk" || key === "do" || key === "wkAdd" || key === "wkSkip") return false;
    return !sameFlag(key, mine[key], theirs[key]) && stableValue(mine[key]) !== stableValue(theirs[key]);
  });
  const daysLine = daysOffConflictText(theirs, mine, !!pendingConflict.undoId);
  const conflictLine = (key: string, left: unknown, right: unknown, leftLabel: string, rightLabel: string) => {
    return `<div>${esc(FIELD_WORDS[key] || key)}: ${leftLabel} ${esc(plainField(left, key))}, ${rightLabel} ${esc(plainField(right, key))}</div>`;
  };
  const rows = `${daysLine ? `<div>${esc(daysLine)}</div>` : ""}${keys.map((key) => conflictLine(key, theirs[key], mine[key], "theirs", "yours")).join("")}`;
  const mineLabel = pendingConflict.undoId ? "Undo anyway" : "Save mine anyway";
  const mineHead = pendingConflict.undoId ? "undo would put back" : "yours";
  const undoRows = pendingConflict.undoId
    ? `${daysLine ? `<div>${esc(daysLine)}</div>` : ""}${keys.map((key) => conflictLine(key, theirs[key], mine[key], "now", mineHead)).join("")}`
    : rows;
  return `<div class="stalewarn">${undoRows}<button type="button" id="keepTheirs">Keep theirs</button> <button type="button" id="saveMine">${mineLabel}</button></div>`;
}

let groupUndo: { id: string; changed: string[]; rest: number } | null = null;
function groupUndoHTML(): string {
  if (!groupUndo) return "";
  const list = esc(groupUndo.changed.join(", "));
  return groupUndo.rest
    ? `<div class="stalewarn">These changed since: ${list}. Undo the other ${groupUndo.rest} and leave these alone? <button type="button" id="groupUndoYes">Undo the rest</button> <button type="button" id="groupUndoNo">Cancel</button></div>`
    : `<div class="stalewarn">Everything in this group changed since (${list}), so nothing can be undone. <button type="button" id="groupUndoNo">OK</button></div>`;
}
function afterGroupSave(body: Record<string, unknown>, message: string) {
  applySavedRoster(body);
  reloadOpenEditor();
  if (!edDraft && !edNew) edKey = null;
  edToast(message);
  void paintRosterLog(true);
  render();
}

let crewImportBusy = false;
async function previewCrewFile() {
  const input = $("edCrewFile") as HTMLInputElement;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file || crewImportBusy) return;
  crewImportBusy = true;
  try {
  await previewCrewFileNow(file);
  } finally {
    crewImportBusy = false;
  }
}

async function previewCrewFileNow(file: File) {
  const text = await file.text();
  const preview = await postRoster("/api/roster/import-crews-preview", { file: text });
  if (preview.status !== 200) {
    edToast(String(preview.body.error || "That file could not be read."));
    return;
  }
  const plan = preview.body.plan as { added: unknown[]; changed: unknown[]; same: unknown[]; problems: { reason: string }[]; moves?: { tail: string; from: string; to: string }[] };
  const moves = (plan.moves || []).map((move) => `${move.tail} moves from ${move.from} to ${move.to}`).join("; ");
  const ok = window.confirm(`Import crews? New ${plan.added.length}, changed ${plan.changed.length}, unchanged ${plan.same.length}, problems ${plan.problems.length}.${moves ? " " + moves : ""}`);
  if (!ok) return;
  const name = editorName();
  if (!name) {
    edToast("Type your name before the first save.");
    return;
  }
  const saved = await postRoster("/api/roster/import-crews", { file: text, name });
  if (saved.status !== 200) {
    edToast(String(saved.body.error || "Not saved."));
    return;
  }
  applySavedRoster(saved.body);
  edToast("Crews imported");
  void paintRosterLog(true);
  render();
}

function render() {
  fleetStateCache = null;
  $("baseCount").textContent = baseCountText(B);
  jettison.sync(mode === "editor" ? null : B.find((b) => b.c === selBase));
  const notes = document.getElementById("rosterNotes");
  if (notes && mode === "editor") {
    const nameBox = document.getElementById("edName") as HTMLInputElement | null;
    if (nameBox && !nameBox.value) nameBox.value = localStorage.getItem(EDITOR_NAME_KEY) || "";
    notes.innerHTML = `${rosterBanner ? `<div class="stalewarn">${esc(rosterBanner)}</div>` : ""}${rosterConflict ? `<div class="stalewarn">${esc(rosterConflict)}</div>` : ""}${pendingConflict ? conflictHTML() : ""}${groupUndoHTML()}`;
  }
  $("deckPanel").innerHTML = deckHTML();
  if (mode === "finder") renderFinder();
  else if (mode === "fleet") renderFleet();
  else if (mode === "tac") renderTac();
  else renderEditor(mode === "editor" && editorDirty && !!document.getElementById("edRecord"));
  writeURL();
}

const TRACE_HOSTS = ["https://globe.adsb.lol", "https://globe.adsb.fi", "https://globe.adsb.one"];
const histCache: Record<string, unknown> = {};
function utcDay(off: number) {
  const d = new Date(Date.now() - off * 86400000);
  return { y: d.getUTCFullYear(), m: String(d.getUTCMonth() + 1).padStart(2, "0"), dd: String(d.getUTCDate()).padStart(2, "0") };
}

async function fetchTraceDay(hex: string, off: number, onStatus?: (s: string) => void) {
  const key = hex + "_" + off + "_" + utcDay(0).dd;
  if (key in histCache) return histCache[key] as { timestamp: number; trace: unknown[] } | null;
  if (onStatus) onStatus("proxy…");
  try {
    const r = await apiFetch(`/api/trace?hex=${hex}&off=${off}`, { cache: "no-store" });
    const j = await r.json();
    if (!j || !j.ok || !Array.isArray(j.trace)) throw new Error("no trace");
    histCache[key] = j;
    return j;
  } catch {
    histCache[key] = null;
    return null;
  }
}

function isGndPt(p: { alt: unknown }) {
  return p.alt === "ground";
}

let sampleDirty = 0;
function recSample(h: string, r: AcRec) {
  if (!r || r.lat == null || r.lon == null) return;
  const arr = samples[h] || (samples[h] = []);
  const tt = Math.round((Date.now() - (r.age || 0) * 1000) / 1000);
  const alt = r.alt === "ground" ? -1 : typeof r.alt === "number" ? Math.round(r.alt) : null;
  const last = arr[arr.length - 1];
  if (last) {
    if (tt - last[0] < 25) return;
    const moved = distNM(last[1], last[2], r.lat, r.lon);
    if (moved < 0.3 && last[3] === -1 === (alt === -1) && tt - last[0] < 600) return;
  }
  arr.push([tt, +r.lat.toFixed(4), +r.lon.toFixed(4), alt, r.gs != null ? Math.round(r.gs) : null]);
  const cutoff = Date.now() / 1000 - 4 * 86400;
  while (arr.length && arr[0][0] < cutoff) arr.shift();
  if (arr.length > 2500) arr.splice(0, arr.length - 2500);
  if (++sampleDirty >= 20) {
    sampleDirty = 0;
    try {
      localStorage.setItem("tb_samples", JSON.stringify(samples));
    } catch {
      /* ignore */
    }
  }
}
function recordedDay(hex: string, off: number) {
  const arr = samples[hex] || [];
  const d = new Date(Date.now() - off * 86400000);
  const s = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000,
    e = s + 86400;
  const pts = arr.filter((p) => p[0] >= s && p[0] < e);
  if (!pts.length) return null;
  return {
    timestamp: 0,
    recorded: true,
    trace: pts.map((p) => [p[0], p[1], p[2], p[3] === -1 ? "ground" : p[3], p[4]]),
  };
}

type HistPt = { t: number; lat: number; lon: number; alt: unknown; gs: unknown };
type HistLeg = { start: HistPt; origin: HistPt | null; pts: HistPt[]; last: HistPt; end: HistPt; gap?: boolean; open?: boolean };

function buildLegs(dayJsons: Array<{ timestamp: number; trace: unknown[] } | null>) {
  const pts: HistPt[] = [];
  for (const j of dayJsons) {
    if (!j) continue;
    for (const raw of j.trace) {
      const p = raw as [number, number, number, unknown, unknown];
      if (p[1] == null || p[2] == null) continue;
      pts.push({ t: j.timestamp + p[0], lat: p[1], lon: p[2], alt: p[3], gs: p[4] });
    }
  }
  pts.sort((a, b) => a.t - b.t);
  const legs: HistLeg[] = [];
  let cur: HistLeg | null = null,
    lastGndPt: HistPt | null = null;
  for (const p of pts) {
    const gnd = isGndPt(p);
    if (cur && p.t - cur.last.t > 45 * 60) {
      cur.end = cur.last;
      cur.gap = true;
      legs.push(cur);
      cur = null;
    }
    if (!cur) {
      if (!gnd) cur = { start: p, origin: lastGndPt, pts: [p], last: p, end: p };
    } else {
      cur.pts.push(p);
      cur.last = p;
      if (gnd) {
        cur.end = p;
        legs.push(cur);
        cur = null;
      }
    }
    if (gnd) lastGndPt = p;
  }
  if (cur) {
    cur.end = cur.last;
    cur.open = true;
    legs.push(cur);
  }
  return legs.filter((L) => L.end.t - L.start.t >= 3 * 60);
}
function legFireDwell(leg: HistLeg) {
  if (!fires.length) return [] as { n: string; min: number }[];
  let la1 = 90,
    la2 = -90,
    lo1 = 180,
    lo2 = -180;
  for (const p of leg.pts) {
    la1 = Math.min(la1, p.lat);
    la2 = Math.max(la2, p.lat);
    lo1 = Math.min(lo1, p.lon);
    lo2 = Math.max(lo2, p.lon);
  }
  const cand = fires.filter((f) => f.la >= la1 - 0.3 && f.la <= la2 + 0.3 && f.lo >= lo1 - 0.4 && f.lo <= lo2 + 0.4);
  if (!cand.length) return [];
  const dwell = new Map<string, number>();
  for (let i = 0; i < leg.pts.length; i++) {
    const p = leg.pts[i];
    const dt = Math.min(i + 1 < leg.pts.length ? leg.pts[i + 1].t - p.t : 30, 60);
    const nf = nearest(p.lat, p.lon, cand, (f) => f.la, (f) => f.lo);
    if (nf && nf.d <= 8) dwell.set(nf.item.n, (dwell.get(nf.item.n) || 0) + dt);
  }
  return [...dwell.entries()]
    .filter(([, s]) => s >= 8 * 60)
    .sort((a, b) => b[1] - a[1])
    .map(([n, s]) => ({ n, min: Math.round(s / 60) }));
}
function histPlace(p: HistPt | null) {
  if (!p) return "coverage start";
  const nb = nearest(p.lat, p.lon, B, (b) => b.la, (b) => b.lo);
  if (nb && nb.d <= 4) return nb.item.c + " " + esc(nb.item.n);
  const nf = fires.length ? nearest(p.lat, p.lon, fires, (f) => f.la, (f) => f.lo) : null;
  if (nf && nf.d <= 8) return esc(nf.item.n) + " fire area";
  return p.lat.toFixed(2) + ", " + p.lon.toFixed(2) + (nb ? ` (${Math.round(nb.d)} NM from ${nb.item.c})` : "");
}
const hhmm = (t: number) => localClock(t * 1000);
const dayLbl = (t: number) => new Date(t * 1000).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
function durStr(s: number) {
  const h = Math.floor(s / 3600),
    m = Math.round((s % 3600) / 60);
  return h ? h + "h" + String(m).padStart(2, "0") : m + " min";
}
type HistState = {
  hex: string;
  id: string;
  reg: string;
  shown: number;
  open: string | null;
  days: Record<string, { loading?: boolean; error?: boolean; html?: string; summary?: string; starts?: number[] }>;
  zone?: string;
  showAll: Record<string, boolean>;
  firstRecorded: number | null;
  recordingStarted: string | null;
  limits: HistoryLimits;
};

let histState: HistState | null = null;

function histLimits(raw?: Partial<HistoryLimits> | null): HistoryLimits {
  return {
    baseNearNm: raw?.baseNearNm ?? 3,
    airportNearNm: raw?.airportNearNm ?? 3,
    airborneNowMs: raw?.airborneNowMs ?? 600000,
      legGapMs: raw?.legGapMs ?? 2700000,
    parkNearNm: raw?.parkNearNm ?? 1.6,
    parkMaxKt: raw?.parkMaxKt ?? 40,
    parkMinMs: raw?.parkMinMs ?? 120000,
    takeoffNearNm: raw?.takeoffNearNm ?? 10,
    takeoffMaxKt: raw?.takeoffMaxKt ?? 450,
  };
}

function recentDayKeys(count: number, tz = histState?.zone || "America/Denver") {
  const keys: string[] = [];
  const today = Date.parse(localDayKey(Date.now(), tz) + "T12:00:00Z");
  for (let i = 0; i < count; i++) keys.push(new Date(today - i * 86400000).toISOString().slice(0, 10));
  return keys;
}

function dayBounds(dayKey: string) {
  const start = Date.parse(dayKey + "T00:00:00-07:00");
  return { from: start - 86400000, to: start + 2 * 86400000 };
}

function minuteLabel(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? h + "h" + String(m).padStart(2, "0") : m + " min";
}

function daySummary(day: { legs?: number; groundMoves?: number; possibleMoves?: number; minutes?: number }) {
  return historyDaySummary(day);
}

function whoHTML(item: Record<string, unknown>) {
  if (!item.who) return "";
  const people = Array.isArray(item.people) ? item.people as { id?: string; name?: string; trainee?: boolean }[] : [];
  if (!people.length) return `<span class="histwho">${esc(String(item.who))}</span>`;
  const ordered = people.slice().sort((a, b) => Number(!!b.trainee) - Number(!!a.trainee) || String(a.name || "").localeCompare(String(b.name || "")));
  const names = ordered.map((person, index) => `${index ? " with " : ""}<button type="button" data-pilot-hist="${esc(person.id || "")}">${esc(person.name || person.id || "")}</button>`).join("");
  return `<span class="histwho">${names}${item.training ? " · Training" : ""}</span>`;
}

function itemHtml(item: Record<string, unknown>, showAll: boolean) {
  if (item.kind === "leg") {
    const start = String(item.start || item.t || "");
    const on = trackSession.picked() === "leg:" + start ? " on" : "";
    const hex = item.hex ? ` data-hex="${esc(String(item.hex))}"` : "";
    const tail = item.r ? ` · ${esc(String(item.r))}` : "";
    const note = item.noteWords ? `<div class="ednote">${esc(String(item.noteWords))}</div>` : "";
    return `<div class="histlegrow"><button type="button" class="histpick histleg${on}" data-kind="leg" data-start="${esc(start)}"${hex}>${esc(histItemLine(item)).replace(/\n/g, "<br>")}${tail}${fireLineHTML(item.fire as LegFire)}</button>${whoHTML(item)}${note}</div>`;
  }
  if (item.kind === "unseen") {
    return `<div class="histleg">${esc(histItemLine(item))}</div>`;
  }
  if (item.kind === "ground") {
    const about = item.aboutStart ? "about " : "";
    const start = String(item.start || item.t || "");
    const on = trackSession.picked() === "ground:" + start ? " on" : "";
    const other = item.dayCross && item.altStartClock && item.altEndClock && item.altZoneShort ? `\n${String(item.altStartClock)} to ${String(item.altEndClock)} ${String(item.altZoneShort)}` : "";
    const text = item.unknownTime
      ? `Ground move · ${String(item.place)} · exact time unknown (between ${String(item.startClock)} and ${String(item.endClock)} ${String(item.zoneShort)})`
      : `Ground move · ${about}${String(item.startClock)} to ${String(item.endClock)} ${String(item.zoneShort)}${other} · ${String(item.place)} · ${String(item.feet)} ft`;
    return `<button type="button" class="histpick histmove${on}" data-kind="ground" data-start="${esc(start)}">${esc(text).replace(/\n/g, "<br>")}</button>`;
  }
  if (item.kind === "possible" && !showAll) return "";
  return `<div class="histmaybe">Possible move · ${esc(String(item.startClock))} to ${esc(String(item.endClock))} ${esc(String(item.zoneShort))} · ${esc(String(item.place))} · ${esc(String(item.feet))} ft</div>`;
}

const FIRE_RECHECK_MS = 3000;
const FIRE_RECHECKS = 60;
let trackFireTimer = 0;
let trackFireTries = 0;

async function loadHistoryDays(start: string, count: number, tries = 0) {
  if (!histState) return;
  const state = histState;
  try {
    const r = await apiFetch(`/api/legs?hex=${state.hex}&days=${count}&start=${start}`, { cache: "no-store" });
    const j = await r.json();
    if (!r.ok || !j || !j.ok || !Array.isArray(j.days)) throw new Error("legs");
    for (const day of j.days) {
      const items = Array.isArray(day.items) ? day.items : [];
      if (tries < FIRE_RECHECKS && items.some((item: { fire?: unknown }) => item.fire === "checking")) {
        window.setTimeout(() => { if (histState === state) void loadHistoryDays(day.day, 1, tries + 1); }, FIRE_RECHECK_MS);
      }
      let html = "";
      if (!items.length) html = `<div class="hint">${esc(day.empty || "No signal that day")}</div>`;
      else {
        let possibleShown = 0;
        const possibleCount = items.filter((item: { kind?: string }) => item.kind === "possible").length;
        for (const item of items) {
          if (item.kind === "possible") {
            possibleShown += 1;
            if (possibleShown > 5 && !state.showAll[day.day]) continue;
          }
          html += itemHtml(item, true);
        }
        if (possibleCount > 5 && !state.showAll[day.day]) html += `<button type="button" class="histmore" data-all="${esc(day.day)}">Show all</button>`;
      }
      const zones = Array.isArray(day.zones) && day.zones.length ? esc(day.zones.join(", ")) : "";
      rememberLegWho(state.hex, items, state.reg);
      state.days[day.day] = { html, starts: items.filter((i: { kind?: string }) => i.kind === "leg" || i.kind === "ground").map((i: { start?: number; t: number }) => i.start || i.t), summary: [daySummary(day), zones, dayFires(items)].filter(Boolean).join(" · ") };
    }
  } catch {
    for (const key of recentDayKeys(state.shown)) {
      if (!state.days[key]?.html) state.days[key] = { error: true };
    }
  }
  if (histState === state) paintHistory();
}

async function loadHistoryDay(dayKey: string) {
  await loadHistoryDays(dayKey, 1);
}

function paintOpenHistory() {
  if (pilotHist) paintPilotHistory();
  else paintHistory();
}

function ownPilotCall(pilot: (typeof rosterPilots)[number]) {
  const ship = F.find((row) => row.k === "lead" && row.role !== "hlco" && (row.pilotId === pilot.id || row.id === pilot.id) && !row.loose);
  if (ship) return ship.leadShow || leadShown(ship);
  const trainee = !!pilot.leadTrainee || !!(pilot.q && pilot.q.leadT && !pilot.q.lead);
  const asm = !trainee && !!(pilot.q && pilot.q.asm && !pilot.q.lead);
  return leadShown({ id: pilot.id, k: "lead", leadRole: asm ? "asm" : trainee ? "training" : "leadplane", leadTrainee: trainee, leadOrg: { org: pilot.org, flyingFor: pilot.flyingFor } });
}

function historyTitle(state: HistState) {
  const fl = F.find((row) => row.h === state.hex);
  if (fl && fl.k === "lead" && fl.role !== "hlco") return state.reg || fl.r || "Leadplane";
  return `${callSignOnDay(rosterAssigns, state.hex, state.open || recentDayKeys(1, state.zone)[0], state.id) || state.id} · ${state.reg}`;
}

function paintHistory() {
  if (!histState) return;
  const el = $("histPanel");
  const state = histState;
  const keys = recentDayKeys(state.shown);
  let rows = "";
  for (const key of keys) {
    const open = state.open === key;
    const day = state.days[key];
    let body = "";
    if (open) {
      if (!day || day.loading) body = `<div class="hint">Loading…</div>`;
      else if (day.error)
        body = `<div class="hint">History unavailable right now <button type="button" class="histretry" data-day="${key}">Try again</button></div>`;
      else body = day.html || "";
    }
    const label = day?.summary ? `${dayLabel(key)} · ${day.summary}` : day ? dayLabel(key) : dayLabel(key);
    const starts = day?.starts || [];
    const dl = starts.length ? downloader.html({ key: `day:${state.hex}:${key}`, label: "Download day", load: () => gatherLegs("day", key, state.hex, state.id, starts) }) : "";
    rows += `<div class="histdayrow"><button type="button" class="histdaybtn" data-day="${key}">${label}</button>${dl}</div>${open ? `<div class="histdaybody">${body}</div>` : ""}`;
  }
  const more = `<button type="button" class="histmore">Show earlier days</button>`;
  const links =
    '<div class="histlinks" style="margin-top:8px;font-size:12px">Trace playback: ' +
    [3, 2, 1, 0]
      .map((off) => {
        const d = new Date(Date.now() - off * 86400000);
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, "0");
        const dd = String(d.getUTCDate()).padStart(2, "0");
        return `<a target="_blank" rel="noopener" href="https://globe.adsb.lol/?icao=${state.hex}&showTrace=${y}-${m}-${dd}">${off === 0 ? "today" : m + "/" + dd}</a>`;
      })
      .join(" · ") +
    "</div>";
  el.innerHTML = `<div class="card"><button class="histclose" type="button">Close</button>
    <div class="bname">${esc(historyTitle(state))} · history</div>
    ${rows}${more}
    <div class="hint">From ADS-B. Missing signal can hide movement.</div>
    ${state.hex ? links : ""}${loaderHTML()}</div>`;
  el.querySelector(".histclose")?.addEventListener("click", () => {
    histState = null;
    el.replaceChildren();
    clearTrack();
  });
  el.querySelectorAll<HTMLButtonElement>(".histpick").forEach((btn) => {
    const key = (btn.dataset.kind || "") + ":" + (btn.dataset.start || "");
    btn.classList.toggle("on", trackSession.picked() === key);
    btn.onclick = () => {
      if (btn.dataset.hex && histState) histState.hex = btn.dataset.hex;
      void pickHistItem(btn.dataset.kind || "", Number(btn.dataset.start));
    };
  });
  el.querySelectorAll<HTMLButtonElement>("[data-pilot-hist]").forEach((btn) => {
    btn.onclick = (event) => {
      event.stopPropagation();
      void showPilotHistory(btn.dataset.pilotHist || "");
    };
  });
  el.querySelectorAll<HTMLButtonElement>(".histdaybtn").forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.day || "";
      state.open = state.open === key ? null : key;
      if (state.open && shouldReloadDay(key, recentDayKeys(1)[0], !!state.days[key]?.html)) void loadHistoryDays(key, 1);
      else paintHistory();
    };
  });
  el.querySelectorAll<HTMLButtonElement>(".histretry").forEach((btn) => {
    btn.onclick = () => void loadHistoryDay(btn.dataset.day || "");
  });
  el.querySelectorAll<HTMLButtonElement>("[data-all]").forEach((btn) => {
    btn.onclick = () => {
      state.showAll[btn.dataset.all || ""] = true;
      void loadHistoryDays(btn.dataset.all || "", 1);
    };
  });
  const moreBtn = el.querySelector<HTMLButtonElement>(".histmore:not([data-all])");
  if (moreBtn) moreBtn.onclick = () => {
    const start = recentDayKeys(state.shown + 1)[state.shown];
    state.shown += 7;
    void loadHistoryDays(start, 7);
  };
}

type PilotHistState = {
  id: string;
  shown: number;
  open: string | null;
  days: Record<string, { loading?: boolean; error?: boolean; html?: string; summary?: string; legs?: number; minutes?: number }>;
  legs: number;
  minutes: number;
};

let pilotHist: PilotHistState | null = null;
const legWho = new Map<string, { who: string; reg: string }>();

function rememberLegWho(hex: string, items: Record<string, unknown>[], reg: string) {
  for (const item of items || []) {
    if (item.kind !== "leg" || !item.who) continue;
    legWho.set(hex + ":" + String(item.start || ""), { who: String(item.who), reg: String(item.r || reg || "") });
  }
}

function leadLegTitle(hex: string, start: number, body: Record<string, unknown>) {
  const fl = F.find((row) => row.h === hex);
  const meta = legWho.get(hex + ":" + String(start));
  if (!fl || fl.k !== "lead" || fl.role === "hlco" || !meta) return "";
  const zone = body.zoneShort ? " " + String(body.zoneShort) : "";
  const first = `${meta.who} · ${meta.reg || fl.r || ""} · ${body.startClock} to ${body.endClock}${zone}`;
  if (body.dayCross && body.altStartClock && body.altEndClock && body.altZoneShort) return `${first}\n${body.altStartClock} to ${body.altEndClock} ${body.altZoneShort}`;
  return first;
}

function pilotDayLabel(day: string) {
  return dayLabel(day);
}

async function loadPilotDays(start: string, count: number) {
  if (!pilotHist) return;
  const state = pilotHist;
  try {
    const r = await apiFetch(`/api/pilot-legs?id=${encodeURIComponent(state.id)}&days=${count}&start=${start}`, { cache: "no-store" });
    const j = await r.json();
    if (!r.ok || !j || !j.ok || !Array.isArray(j.days)) throw new Error("legs");
    for (const day of j.days) {
      const legs = Array.isArray(day.legs) ? day.legs : [];
      for (const item of legs) rememberLegWho(String(item.hex || ""), [item], String(item.r || ""));
      const html = legs.length
        ? legs.map((item: Record<string, unknown>) => itemHtml(item, true)).join("")
        : `<div class="hint">No legs that day</div>`;
      const minutes = legs.reduce((sum: number, item: { minutes?: number }) => sum + (Number(item.minutes) || 0), 0);
      state.days[day.day] = { html, summary: legs.length ? legs.length + (legs.length === 1 ? " leg" : " legs") : "", legs: legs.length, minutes };
    }
    const keys = recentDayKeys(state.shown);
    state.legs = keys.reduce((sum, key) => sum + (Number((state.days[key] as { legs?: number } | undefined)?.legs) || 0), 0);
    state.minutes = keys.reduce((sum, key) => sum + (Number((state.days[key] as { minutes?: number } | undefined)?.minutes) || 0), 0);
  } catch {
    for (const key of recentDayKeys(state.shown)) {
      if (!state.days[key]?.html) state.days[key] = { error: true };
    }
  }
  if (pilotHist === state) paintPilotHistory();
}

function paintPilotHistory() {
  if (!pilotHist) return;
  const el = $("histPanel");
  const state = pilotHist;
  const keys = recentDayKeys(state.shown);
  let rows = "";
  for (const key of keys) {
    const open = state.open === key;
    const day = state.days[key];
    let body = "";
    if (open) {
      if (!day || day.loading) body = `<div class="hint">Loading…</div>`;
      else if (day.error) body = `<div class="hint">History unavailable right now</div>`;
      else body = day.html || "";
    }
    const label = day?.summary ? `${pilotDayLabel(key)} · ${day.summary}` : pilotDayLabel(key);
    rows += `<div class="histdayrow"><button type="button" class="histdaybtn" data-day="${key}">${label}</button></div>${open ? `<div class="histdaybody">${body}</div>` : ""}`;
  }
  const pilot = rosterPilots.find((row) => row.id === state.id);
  const rawTitle = pilot ? ownPilotCall(pilot) : state.id;
  const twins = rosterPilots.filter((row) => ownPilotCall(row) === rawTitle);
  const title = twins.length > 1 && pilot ? rawTitle + " · " + orgWord({ org: pilot.org, flyingFor: pilot.flyingFor }, pilot.id) : rawTitle;
  el.innerHTML = `<div class="card"><button class="histclose" type="button">Close</button>
    <div class="bname">${esc(title)} · legs</div>
    <p class="ednote">${state.legs} ${state.legs === 1 ? "leg" : "legs"} · ${minuteLabel(state.minutes)}</p>
    ${rows}${state.shown < 365 ? `<button type="button" class="histmore">Show earlier days</button>` : ""}</div>`;
  el.querySelector(".histclose")?.addEventListener("click", () => {
    pilotHist = null;
    el.replaceChildren();
    clearTrack();
  });
  el.querySelectorAll<HTMLButtonElement>(".histpick").forEach((btn) => {
    const key = (btn.dataset.kind || "") + ":" + (btn.dataset.start || "");
    btn.classList.toggle("on", trackSession.picked() === key);
    btn.onclick = () => {
      if (!btn.dataset.hex) return;
      histState = { hex: btn.dataset.hex, id: state.id, reg: btn.dataset.hex, shown: 7, open: null, days: {}, showAll: {}, firstRecorded: null, recordingStarted: null, limits: histLimits() };
      void pickHistItem(btn.dataset.kind || "leg", Number(btn.dataset.start));
    };
  });
  el.querySelectorAll<HTMLButtonElement>("[data-pilot-hist]").forEach((btn) => {
    btn.onclick = (event) => {
      event.stopPropagation();
      void showPilotHistory(btn.dataset.pilotHist || "");
    };
  });
  el.querySelectorAll<HTMLButtonElement>(".histdaybtn").forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.day || "";
      state.open = state.open === key ? null : key;
      paintPilotHistory();
    };
  });
  const moreBtn = el.querySelector<HTMLButtonElement>(".histmore");
  if (moreBtn) moreBtn.onclick = () => {
    const start = recentDayKeys(state.shown + 1)[state.shown];
    state.shown = Math.min(365, state.shown + 7);
    void loadPilotDays(start, 7);
  };
}

async function showPilotHistory(id: string) {
  if (!id) return;
  histState = null;
  pilotHist = { id, shown: 7, open: recentDayKeys(1)[0], days: {}, legs: 0, minutes: 0 };
  if (mode === "editor") {
    mode = "fleet";
    boardMode = "fleet";
    setModeUI();
    render();
  }
  paintPilotHistory();
  $("histPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  await loadPilotDays(pilotHist.open || recentDayKeys(1)[0], 7);
}

let leadLegsShown = 7;

async function loadLeadLegs(id: string, shown = leadLegsShown) {
  const box = document.getElementById("leadLegs");
  if (!box) return;
  leadLegsShown = shown;
  try {
    const days: { day: string; legs: Record<string, unknown>[] }[] = [];
    let legs = 0;
    let minutes = 0;
    for (let offset = 0; offset < shown; offset += 7) {
      const count = Math.min(7, shown - offset);
      const start = recentDayKeys(offset + 1)[offset];
      const r = await apiFetch(`/api/pilot-legs?id=${encodeURIComponent(id)}&days=${count}&start=${start}`, { cache: "no-store", headers: editorHeaders() });
      const j = await r.json();
      if (!document.getElementById("leadLegs")) return;
      if (!r.ok || !j || !j.ok) throw new Error("legs");
      days.push(...((j.days || []) as { day: string; legs: Record<string, unknown>[] }[]));
      legs += Number(j.legs) || 0;
      minutes += Number(j.minutes) || 0;
    }
    box.innerHTML = `<p class="ednote">${legs} ${legs === 1 ? "leg" : "legs"} · ${minuteLabel(minutes)}</p>` +
      days.map((day) => {
        const rows = (day.legs || []).map((item) => itemHtml(item, true)).join("") || `<p class="ednote">No legs that day</p>`;
        return `<div class="histday">${esc(dayLabel(day.day))}</div>${rows}`;
      }).join("") +
      `${shown < 365 ? `<button type="button" class="histmore" id="leadLegsMore">Show earlier days</button>` : ""}`;
    box.querySelectorAll<HTMLButtonElement>(".histpick").forEach((btn) => {
      btn.onclick = () => void openLegOnMap(btn.dataset.hex || "", Number(btn.dataset.start));
    });
    box.querySelectorAll<HTMLButtonElement>("[data-pilot-hist]").forEach((btn) => {
      btn.onclick = (event) => {
        event.stopPropagation();
        void showPilotHistory(btn.dataset.pilotHist || "");
      };
    });
    const more = document.getElementById("leadLegsMore");
    if (more) more.onclick = () => void loadLeadLegs(id, Math.min(365, leadLegsShown + 7));
  } catch {
    if (document.getElementById("leadLegs")) box.innerHTML = `<p class="ednote">Legs unavailable right now.</p>`;
  }
}

async function openLegOnMap(hex: string, start: number) {
  if (!hex || !Number.isFinite(start)) return;
  mode = "fleet";
  boardMode = "fleet";
  setModeUI();
  render();
  await showHistory(hex);
  await pickHistItem("leg", start);
}

async function loadPlaneLegs() {
  const box = document.getElementById("planeLegs");
  const t = edDraft as Tail | null;
  const hex = String((t && t.h) || "").toLowerCase();
  if (!box || !hex) {
    if (box) box.innerHTML = `<p class="ednote">No hex, so legs cannot be loaded.</p>`;
    return;
  }
  try {
    const start = recentDayKeys(1)[0];
    const r = await apiFetch(`/api/legs?hex=${hex}&days=7&start=${start}`, { cache: "no-store", headers: editorHeaders() });
    const j = await r.json();
    if (!document.getElementById("planeLegs")) return;
    if (!r.ok || !j || !j.ok) throw new Error("legs");
    for (const day of (j.days || []) as { items?: Record<string, unknown>[] }[]) rememberLegWho(hex, day.items || [], String((t && t.r) || ""));
    const pilots = [...rosterPilots].sort((a, b) => compareLeadNumbers(a.id, b.id));
    const ownName = (pilot: (typeof rosterPilots)[number]) => {
      const trainee = !!pilot.leadTrainee || !!(pilot.q && pilot.q.leadT && !pilot.q.lead);
      return leadShown({ id: pilot.id, k: "lead", leadRole: trainee ? "training" : "leadplane", leadTrainee: trainee, leadOrg: { org: pilot.org, flyingFor: pilot.flyingFor } });
    };
    const optionsFor = (selected: string) => pilots.map((pilot) => `<option value="${esc(pilot.id)}"${pilot.id === selected ? " selected" : ""}>${esc(ownName(pilot))}</option>`).join("");
    box.innerHTML = ((j.days || []) as { day: string; items: Record<string, unknown>[]; unmatched?: { words: string }[] }[]).map((day) => {
      const legs = (day.items || []).filter((item) => item.kind === "leg");
      const notes = (day.unmatched || []).map((note) => `<p class="ednote">${esc(note.words)}</p>`).join("");
      const rows = legs.map((item) => {
        const startMs = String(item.start || "");
        const people = Array.isArray(item.people) ? item.people as { id?: string }[] : [];
        const first = people[0]?.id || "";
        const second = people[1]?.id || "";
        return `<div class="histlegrow">${itemHtml(item, true)}<button type="button" class="edbtn" data-change-pilot="${esc(startMs)}">Change pilot</button>
          <div class="ednote" data-pilot-form="${esc(startMs)}" hidden>
            <select data-pilot-one>${first ? optionsFor(first) : `<option value="" selected>Pick a pilot</option>${optionsFor("")}`}<option value="none"${people.length ? "" : " selected"}>No pilot</option></select>
            <select data-pilot-two><option value="">No second pilot</option>${optionsFor(second)}</select>
            <button type="button" class="edsave" data-pilot-save="${esc(startMs)}">Save who was flying</button>
          </div></div><div class="histleggap"></div>`;
      }).join("") || `<p class="ednote">No legs that day</p>`;
      return `<div class="histday">${esc(dayLabel(day.day))}</div>${notes}${rows}`;
    }).join("");
    box.querySelectorAll<HTMLButtonElement>("[data-change-pilot]").forEach((btn) => {
      btn.onclick = () => {
        const form = box.querySelector<HTMLElement>(`[data-pilot-form="${btn.dataset.changePilot}"]`);
        if (form) form.hidden = !form.hidden;
      };
    });
    box.querySelectorAll<HTMLButtonElement>("[data-pilot-save]").forEach((btn) => {
      btn.onclick = () => void saveLegPilot(hex, Number(btn.dataset.pilotSave), String((t && t.r) || ""));
    });
    box.querySelectorAll<HTMLButtonElement>(".histpick").forEach((btn) => {
      btn.onclick = () => void openLegOnMap(hex, Number(btn.dataset.start));
    });
    box.querySelectorAll<HTMLButtonElement>("[data-pilot-hist]").forEach((btn) => {
      btn.onclick = (event) => {
        event.stopPropagation();
        void showPilotHistory(btn.dataset.pilotHist || "");
      };
    });
  } catch {
    if (document.getElementById("planeLegs")) box.innerHTML = `<p class="ednote">Legs unavailable right now.</p>`;
  }
}

async function saveLegPilot(hex: string, start: number, reg: string) {
  const form = document.querySelector<HTMLElement>(`[data-pilot-form="${start}"]`);
  const one = (form?.querySelector("[data-pilot-one]") as HTMLSelectElement | null)?.value || "";
  const two = (form?.querySelector("[data-pilot-two]") as HTMLSelectElement | null)?.value || "";
  const name = editorName();
  if (!name) {
    showEdErr("Type your name before the first save.");
    return;
  }
  if (one && two && one === two) {
    showEdErr("Pick two different pilots.");
    return;
  }
  const pilots = one === "none" ? ["none"] : [one, two].filter(Boolean);
  const result = await postRoster("/api/roster/leg-pilot", { hex, start, pilots, name, r: reg });
  if (result.status !== 200 || result.body.ok !== true) {
    showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
    return;
  }
  const errEl = document.getElementById("edErr");
  if (errEl) errEl.textContent = "";
  edToast("Saved for everyone.");
  void loadPlaneLegs();
  void paintRosterLog(true);
}

async function showHistory(hex: string, id = "") {
  const fl = F.find((f) => (hex && f.h === hex) || (!hex && f.id === id));
  if (!fl) return;
  pilotHist = null;
  if (histState && histState.hex !== hex) clearTrack();
  if (!hex || !/^[0-9a-f]{6}$/.test(hex)) {
    const el = $("histPanel");
    el.innerHTML = `<div class="card"><button class="histclose" type="button">Close</button>
      <div class="bname">${esc(fl.k === "lead" && fl.role !== "hlco" ? (fl.r || "Leadplane") : boardTitle(fl) + " · " + fl.r)} · history</div>
      <div class="hint">Can't be tracked: no hex code</div>${loaderHTML()}</div>`;
    el.querySelector(".histclose")?.addEventListener("click", () => el.replaceChildren());
    return;
  }
  const at = fleetStates().find((s) => s.fl.id === fl.id)?.a;
  const here = at && at.lat != null && at.lon != null ? shipZone(at.lat, at.lon) : "America/Denver";
  const today = recentDayKeys(1, here)[0];
  histState = {
    zone: here,
    hex,
    id: (hex && callSignOnDay(rosterAssigns, hex, today, historyFallback(fl))) || historyFallback(fl),
    reg: fl.r,
    shown: 7,
    open: today,
    days: {},
    showAll: {},
    firstRecorded: null,
    recordingStarted: null,
    limits: histLimits(),
  };
  paintHistory();
  $("histPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  await loadHistoryDays(today, 7);
}

function fitMapToTrack() {
  map?.invalidateSize({ animate: false, pan: false });
}

function setTrackStatus(text: string, retry = false) {
  const status = document.getElementById("trackStatus");
  if (!status) return;
  status.hidden = !text;
  status.replaceChildren();
  if (!text) return;
  status.append(text);
  if (retry) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "trackRetry";
    btn.textContent = "Try again";
    btn.onclick = () => retryTrack();
    status.append(" ", btn);
  }
}

const downloader = createDownloader();
let loadedFile: SavedFile | null = null;
let loadError = "";

async function gatherLegs(scope: SavedFile["scope"], dayKey: string, hex: string, id: string, starts: number[]) {
  const fl = F.find((f) => f.h === hex);
  const bodies: Record<string, unknown>[] = [];
  for (const start of starts) {
    const r = await readTrack(`/api/leg-track?hex=${hex}&start=${start}`).catch(() => null);
    if (!r?.body || r.body.ok !== true) throw new Error("The track couldn't be loaded. Try again.");
    bodies.push(r.body);
  }
  const lead = fl && fl.k === "lead" && fl.role !== "hlco";
  const meta = starts.length === 1 ? legWho.get(hex + ":" + String(starts[0])) : null;
  const fileLabel = lead && meta ? `${meta.who} ${meta.reg || fl?.r || ""}` : lead ? (fl?.r || id) : "";
  const file = makeFile(scope, dayKey || String(bodies[0].day), { id, reg: fl?.r || "", type: fl?.t || "", fileLabel }, bodies);
  return { file, fireChecking: bodies.some((b) => b.fire === "checking") };
}

function loaderHTML() {
  return `<div class="legdrop"><button type="button" class="histretry" data-legload>Load a saved leg</button><span class="hint">Choose a Tanker TV .kml file or drop it here. It stays in this browser.</span><div class="ederr" id="legLoadErr" role="alert">${esc(loadError)}</div></div>`;
}

function showLoadError(msg: string) {
  loadError = msg;
  const el = document.getElementById("legLoadErr");
  if (el) el.textContent = msg;
}

async function openLegFile(chosen: File | undefined) {
  if (!chosen) return;
  if (chosen.size > MAX_FILE_BYTES) return showLoadError("That file is over 10 MB.");
  let source = "";
  try {
    source = await chosen.text();
  } catch {
    return showLoadError("That file couldn't be read.");
  }
  const got = readKml(source);
  if ("error" in got) return showLoadError(got.error);
  showLoadError("");
  clearTrack();
  loadedFile = got.file;
  showLoadedLeg(0);
}

function showLoadedLeg(i: number) {
  const f = loadedFile;
  if (!f) return;
  const leg = f.legs[i];
  clearTrack(true);
  trackSession.begin("file:" + i);
  trackOwner = { hex: "", id: f.aircraft.id, title: trackTitle(f.aircraft.id, leg) };
  trackMeta = { ...leg, file: true };
  trackPoints = leg.points;
  trackSession.setMarker(takeoffIndex(trackPoints));
  const bar = $("fileBar");
  const picks = f.scope === "day" ? `<div class="filepicks">${f.legs.map((l, n) => `<button type="button" class="histpick histleg${n === i ? " on" : ""}" data-filepick="${n}">${esc(legName(l))}${fireLineHTML(l.fire)}</button>`).join("")}</div>` : "";
  bar.innerHTML = `<div class="filehead"><b>${esc(loadedBar(f))}</b><button type="button" data-fileclose>Close</button></div>${picks}`;
  bar.hidden = false;
  drawChart(trackPoints);
  drawTrack(trackPoints, true);
  if (histState || pilotHist) paintOpenHistory();
  if (window.innerWidth < 700) $("mapCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

function bindLegFiles() {
  const input = $("legFileInput") as HTMLInputElement;
  const panel = $("histPanel");
  // Some phones grey out .kml files when a type filter is set. The contents are checked anyway.
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) input.removeAttribute("accept");
  input.onchange = () => {
    const chosen = input.files?.[0];
    input.value = "";
    void openLegFile(chosen);
  };
  panel.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-legload]")) input.click();
  });
  panel.addEventListener("dragover", (e) => {
    if (!panel.querySelector(".legdrop")) return;
    e.preventDefault();
    panel.classList.add("dragging");
  });
  panel.addEventListener("dragleave", () => panel.classList.remove("dragging"));
  panel.addEventListener("drop", (e) => {
    e.preventDefault();
    panel.classList.remove("dragging");
    void openLegFile(e.dataTransfer?.files[0]);
  });
  $("fileBar").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-fileclose]")) clearTrack();
    const pick = t.closest<HTMLElement>("[data-filepick]");
    if (pick) showLoadedLeg(Number(pick.dataset.filepick));
  });
}

function trackDownloadHTML(): string {
  if (!trackMeta || !trackOwner || trackMeta.file || (trackMeta.kind !== "leg" && trackMeta.kind !== "ground")) return "";
  const { hex, id } = trackOwner;
  const start = Number(trackMeta.start);
  return downloader.html({ key: `leg:${hex}:${start}`, label: "Download", load: () => gatherLegs("leg", "", hex, id, [start]) });
}

function clearTrack(keepFile = false) {
  if (!keepFile && loadedFile) {
    loadedFile = null;
    $("fileBar").hidden = true;
    $("fileBar").replaceChildren();
  }
  trackSession.clear();
  trackPoints = [];
  trackMeta = null;
  trackOwner = null;
  trackMarker = null;
  if (trackTimer) clearInterval(trackTimer);
  trackTimer = null;
  window.clearTimeout(trackFireTimer);
  gHist?.clearLayers();
  const key = document.getElementById("trackKey");
  if (key) {
    key.hidden = true;
    key.replaceChildren();
  }
  const chart = document.getElementById("heightChart");
  if (chart) {
    chart.hidden = true;
    chart.replaceChildren();
  }
  setTrackStatus("");
  fitMapToTrack();
  if (pilotHist) paintPilotHistory();
  else if (histState) paintHistory();
}

function drawFireWork(bounds: L.LatLngExpression[]) {
  const fire = trackMeta?.fire as LegFire;
  if (!gHist || !fire || fire === "checking") return;
  const lons = trackPoints.map((p) => p.lon);
  const west = Math.min(...lons), span = Math.max(...lons) - west || 1;
  const label = (at: [number, number], text: string, kind: string) => {
    const u = (at[1] - west) / span;
    const side = u > 0.6 ? " toleft" : u < 0.4 ? " toright" : "";
    L.marker(at, { interactive: false, keyboard: false, icon: L.divIcon({ className: "firelabwrap" + side, iconSize: [0, 0], html: fireLabelHTML(text, kind) }) }).addTo(gHist!);
  };
  for (const s of fireShapes(fire, String(trackMeta?.zone || "UTC"))) {
    const edge = s.kind === "edge";
    const shape = L.geoJSON(s.geometry, { interactive: false, style: { color: edge ? "#C2410C" : "#6B2D8B", weight: 2, dashArray: edge ? undefined : "6 5", fillOpacity: edge ? 0.15 : 0.05 } });
    const box = shape.getBounds();
    shape.addTo(gHist);
    if (box.isValid() && box.getNorth() - box.getSouth() < 1) bounds.push(box.getNorthEast(), box.getSouthWest());
    const top = shapeTop(s.geometry);
    if (top) label(top, s.label, s.kind);
  }
  for (const a of fire.items) {
    if (!a.low) continue;
    L.circleMarker([a.low.lat, a.low.lon], { radius: 5, color: "#fff", weight: 2, fillColor: "#C2410C", fillOpacity: 1, interactive: false }).addTo(gHist);
    label([a.low.lat, a.low.lon], a.low.label, "low");
  }
}

function drawTrack(points: TrackPoint[], fit: boolean) {
  if (!map || !gHist) return;
  gHist.clearLayers();
  const bounds: L.LatLngExpression[] = [];
  drawFireWork(bounds);
  const lines = joinTrackLines(points);
  for (const line of lines) {
    const latlngs = line.points.map((point) => [point.lat, point.lon] as L.LatLngExpression);
    for (const point of latlngs) bounds.push(point);
    if (!line.style.dashed) L.polyline(latlngs, { color: "#ffffff", weight: line.style.weight + 3, opacity: 0.9 }).addTo(gHist);
  }
  for (const line of lines) {
    const latlngs = line.points.map((point) => [point.lat, point.lon] as L.LatLngExpression);
    L.polyline(latlngs, { color: line.style.color, weight: line.style.weight, dashArray: line.style.dashed ? "4 6" : undefined }).addTo(gHist);
  }
  if (points.length) {
    const start = points[0];
    const end = points[points.length - 1];
    const startLabel = String(trackMeta?.startLabel || "Start");
    const endLabel = String(trackMeta?.endLabel || "End");
    const startText = !startLabel || startLabel === "Start" || startLabel === "Signal lost" ? (startLabel || "Start") : "Start " + startLabel;
    const endText = !endLabel || endLabel === "End" || endLabel === "Signal lost" ? (endLabel || "End") : "End " + endLabel;
    const samePlace = startLabel === endLabel && startLabel !== "Start" && startLabel !== "Signal lost";
    const stacked = Math.abs(start.lat - end.lat) < 0.0004 && Math.abs(start.lon - end.lon) < 0.0004;
    const mid = points.reduce((sum, p) => sum + p.lon, 0) / points.length;
    const lab = (text: string, at: TrackPoint, shift = 0) =>
      L.divIcon({ className: isFarPlace(text) ? "tracklab trackfar" + (at.lon > mid ? " left" : "") : "tracklab", html: isFarPlace(text) ? `<span>${esc(text)}</span>` : esc(text), iconAnchor: [0, shift] });
    L.marker([start.lat, start.lon], { icon: lab(samePlace ? startLabel : startText, start, stacked ? -12 : 0) }).addTo(gHist);
    if (!samePlace) L.marker([end.lat, end.lon], { icon: lab(endText, end, stacked ? 14 : 0) }).addTo(gHist);
    const markerIndex = Math.max(0, Math.min(points.length - 1, trackSession.refreshKeeps().marker));
    const markerPoint = points[markerIndex] || start;
    trackMarker = L.circleMarker([markerPoint.lat, markerPoint.lon], { radius: 8, color: "#fff", weight: 3, fillColor: trackColor(markerPoint), fillOpacity: 1 }).addTo(gHist);
    trackMarker.bringToFront();
    showMarker(markerIndex);
  }
  const key = document.getElementById("trackKey");
  if (key) {
    key.hidden = false;
    key.innerHTML =
      '<span style="--c:#000">On the ground</span><span style="--c:#E6007A">Under 500 ft AGL</span><span style="--c:#E69F00">500 to 1,500 ft AGL</span><span style="--c:#0072B2">Above 1,500 ft AGL</span><span style="--c:#888">Height unknown</span><span class="dash" style="--c:#888">Not seen</span>';
  }
  fitMapToTrack();
  if (fit && trackSession.shouldZoom() && bounds.length) {
    map.fitBounds(L.latLngBounds(bounds), { paddingTopLeft: [28, 28], paddingBottomRight: [78, 36], animate: false });
    trackSession.markZoomed();
  }
}

function showMarker(index: number) {
  const point = trackPoints[index];
  if (!point) return;
  trackSession.setMarker(index);
  if (trackMarker) {
    trackMarker.setLatLng([point.lat, point.lon]);
    trackMarker.setStyle({ fillColor: trackColor(point) });
  }
  const zone = point.far ? "UTC" : String(trackMeta?.zone || "America/Denver");
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date(point.t));
  const zoneShort = point.far ? "UTC" : String(trackMeta?.zoneShort || "");
  const facts = markerFacts(point, clock, zoneShort);
  if (trackMeta?.dayCross && trackMeta.altZone && trackMeta.altZoneShort) {
    const other = new Intl.DateTimeFormat("en-US", { timeZone: String(trackMeta.altZone), hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date(point.t));
    facts.time = `${clock} ${zoneShort}\n${other} ${trackMeta.altZoneShort}`;
  }
  const setFact = (id: string, value: string) => {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  };
  setFact("factTime", facts.time);
  setFact("factPlace", point.far || "");
  setFact("factAbove", facts.above);
  setFact("factAlt", facts.altitude);
  setFact("factSpeed", facts.speed);
  const slider = document.getElementById("trackSlider") as HTMLInputElement | null;
  if (slider && slider.value !== String(point.t)) slider.value = String(point.t);
  const svg = document.querySelector("#heightChart svg");
  const cursor = svg?.querySelector("#chartCursor");
  const dot = svg?.querySelector("#chartDot");
  if (svg && cursor && dot && point.heightFt != null && !point.ground) {
    const x = Number(svg.getAttribute("data-x-" + index));
    const y = Number(svg.getAttribute("data-y-" + index));
    if (Number.isFinite(x) && Number.isFinite(y)) {
      cursor.setAttribute("x1", String(x));
      cursor.setAttribute("x2", String(x));
      cursor.setAttribute("visibility", "visible");
      dot.setAttribute("cx", String(x));
      dot.setAttribute("cy", String(y));
      dot.setAttribute("visibility", "visible");
    }
  } else if (svg && cursor && dot) {
    const x = Number(svg.getAttribute("data-x-" + index));
    const box = (svg.getAttribute("viewBox") || "").split(" ").map(Number);
    const base = Number.isFinite(box[3]) ? box[3] - 22 : NaN;
    if (Number.isFinite(x) && Number.isFinite(base)) {
      cursor.setAttribute("x1", String(x));
      cursor.setAttribute("x2", String(x));
      cursor.setAttribute("visibility", "visible");
      dot.setAttribute("cx", String(x));
      dot.setAttribute("cy", String(base));
      dot.setAttribute("visibility", "visible");
    } else {
      cursor.setAttribute("visibility", "hidden");
      dot.setAttribute("visibility", "hidden");
    }
  }
}

function drawChart(points: TrackPoint[]) {
  if (chartDrawing) return;
  chartDrawing = true;
  try {
    drawChartNow(points);
  } finally {
    chartDrawing = false;
  }
}

const TRACK_CREDIT = "Approximate. From ADS-B and terrain tiles (Mapzen, USGS 3DEP, SRTM and GMTED2010, NOAA ETOPO1). Trees, towers and buildings aren't included. Not for navigation.";

function factsHtml(points: TrackPoint[]) {
  return `<div id="trackFacts" class="trackfacts"><div><span>Time</span><b id="factTime"></b></div><div><span>Above ground</span><b id="factAbove"></b></div><div><span>Altitude</span><b id="factAlt"></b></div><div><span>Speed</span><b id="factSpeed"></b></div>${points.some((p) => p.far) ? `<div class="factwide"><span>Position</span><b id="factPlace"></b></div>` : ""}</div>`;
}

function nearestPointIndex(points: TrackPoint[], time: number) {
  let best = 0;
  let bestD = Infinity;
  points.forEach((point, index) => {
    const d = Math.abs(point.t - time);
    if (d < bestD) {
      bestD = d;
      best = index;
    }
  });
  return best;
}

function sliderHtml(points: TrackPoint[], alignChart: boolean) {
  const index = Math.max(0, Math.min(points.length - 1, trackSession.refreshKeeps().marker));
  const t0 = points[0]?.t || 0;
  const t1 = points[points.length - 1]?.t || t0;
  const value = points[index]?.t || t0;
  return `<div class="trackslide${alignChart ? " onchart" : ""}"><input id="trackSlider" type="range" min="${t0}" max="${t1}" step="1" value="${value}" aria-label="Track time"></div>`;
}

function bindSlider(points: TrackPoint[]) {
  const slider = document.getElementById("trackSlider") as HTMLInputElement | null;
  if (!slider) return;
  let held = false;
  const move = () => {
    if (!held) return;
    showMarker(nearestPointIndex(points, Number(slider.value)));
  };
  slider.addEventListener("pointerdown", () => {
    held = true;
  });
  slider.addEventListener("pointerup", () => {
    held = false;
  });
  slider.addEventListener("input", move);
  slider.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = Math.max(0, Math.min(points.length - 1, trackSession.refreshKeeps().marker + (event.key === "ArrowRight" ? 1 : -1)));
    showMarker(next);
  });
}

function drawChartNow(points: TrackPoint[]) {
  const chart = document.getElementById("heightChart");
  if (!chart || !trackMeta || (trackMeta.kind !== "leg" && trackMeta.kind !== "today" && trackMeta.kind !== "ground")) {
    if (chart) chart.hidden = true;
    return;
  }
  chart.hidden = false;
  const title = trackOwner?.title || trackMeta.title || "";
  const unavailable = trackMeta.file ? (trackMeta.heightsUnavailable && trackMeta.kind !== "ground" ? `<div class="hint">Some heights are unknown in this file.</div>` : "") : trackMeta.heightsUnavailable && trackMeta.kind !== "ground" ? `<div class="hint">Ground height unavailable right now <button type="button" id="trackRetry">Try again</button></div>` : "";
  const keepMarker = trackSession.refreshKeeps().marker;
  const focusId = document.activeElement instanceof HTMLElement && chart.contains(document.activeElement) ? document.activeElement.id : "";
  const groundOnly = trackMeta.kind === "ground";
  chart.innerHTML = `<div class="charthead"><div class="bname">${esc(String(title)).replace(/\n/g, "<br>")}</div>${trackDownloadHTML()}<button type="button" id="trackClose">Close</button></div>${fireBoxHTML(trackMeta.fire as LegFire, String(trackMeta.zone || "UTC"))}${unavailable}${factsHtml(points)}${groundOnly ? "" : `<svg role="img" aria-label="Height above ground AGL"></svg>`}${sliderHtml(points, !groundOnly)}${groundOnly ? "" : `<div class="hint">Height above ground, approx. AGL. MSL is approximate. It isn't corrected for the local altimeter setting.</div>`}<div class="hint">${TRACK_CREDIT}</div>`;
  chart.querySelector("#trackClose")?.addEventListener("click", () => clearTrack());
  chart.querySelector("#trackRetry")?.addEventListener("click", () => retryTrack());
  bindSlider(points);
  const svg = chart.querySelector("svg");
  const markerTime = points[keepMarker]?.t;
  const nextIndex = markerTime == null ? takeoffIndex(points) : Math.max(0, points.findIndex((point) => point.t === markerTime));
  const startIndex = nextIndex < 0 ? takeoffIndex(points) : nextIndex;
  if (!svg || points.length < 2) {
    showMarker(startIndex);
    if (focusId) document.getElementById(focusId)?.focus();
    return;
  }
  const box = svg.getBoundingClientRect();
  const width = Math.round(box.width);
  const height = Math.round(box.height);
  svg.setAttribute("viewBox", chartViewBox(width, height));
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t || t0 + 1;
  const maxH = Math.max(1600, ...points.map((point) => point.heightFt || 0));
  const left = 68;
  // 14px in from the edge puts the line over the center of the 28px slider thumb.
  const right = width - 14;
  const dualZone = !!(trackMeta && trackMeta.dayCross && trackMeta.altZone && trackMeta.altZoneShort);
  const floor = dualZone ? 34 : 22;
  const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (right - left);
  const y = (h: number) => height - floor - (h / maxH) * (height - 14 - floor);
  const label = (text: string, lx: number, ly: number, anchor: string) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "text");
    node.setAttribute("x", String(lx));
    node.setAttribute("y", String(ly));
    node.setAttribute("text-anchor", anchor);
    node.setAttribute("font-size", "11");
    node.setAttribute("fill", "#68737D");
    node.textContent = text;
    svg.appendChild(node);
  };
  for (const mark of chartHeightLabels([0, 500, 1500, maxH], y)) label(feetLabel(mark) + " AGL", left - 6, y(mark) + 4, "end");
  const zone = String(trackMeta.zone || "America/Denver");
  const zoneShort = String(trackMeta.zoneShort || "");
  const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date(ms)) + (zoneShort ? " " + zoneShort : "");
  const altZone = dualZone ? String(trackMeta.altZone || "") : "";
  const altZoneShort = dualZone ? String(trackMeta.altZoneShort || "") : "";
  label(clock(t0), left, dualZone ? height - 18 : height - 6, "start");
  label(clock(t1), right, dualZone ? height - 18 : height - 6, "end");
  if (altZone && altZoneShort) {
    const other = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: altZone, hour: "numeric", minute: "2-digit" }).format(new Date(ms)) + " " + altZoneShort;
    label(other(t0), left, height - 6, "start");
    label(other(t1), right, height - 6, "end");
  }
  for (const mark of [500, 1500]) {
    if (mark > maxH) continue;
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(left));
    line.setAttribute("x2", String(right));
    line.setAttribute("y1", String(y(mark)));
    line.setAttribute("y2", String(y(mark)));
    line.setAttribute("stroke", "#dddddd");
    svg.appendChild(line);
  }
  for (const line of chartLines(points)) {
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("fill", "none");
    poly.setAttribute("points", line.points.map((point) => `${x(point.t)},${y(point.feet)}`).join(" "));
    poly.setAttribute("stroke", line.style.color);
    poly.setAttribute("stroke-width", String(line.style.weight));
    if (line.style.dashed) poly.setAttribute("stroke-dasharray", "4 6");
    svg.appendChild(poly);
  }
  points.forEach((point, index) => {
    svg.setAttribute("data-x-" + index, String(x(point.t)));
    if (point.heightFt != null && !point.ground) svg.setAttribute("data-y-" + index, String(y(point.heightFt)));
  });
  const cursor = document.createElementNS("http://www.w3.org/2000/svg", "line");
  cursor.setAttribute("id", "chartCursor");
  cursor.setAttribute("y1", "8");
  cursor.setAttribute("y2", String(height - 22));
  cursor.setAttribute("stroke", "#111");
  cursor.setAttribute("stroke-width", "1.5");
  cursor.setAttribute("visibility", "hidden");
  svg.appendChild(cursor);
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  dot.setAttribute("id", "chartDot");
  dot.setAttribute("r", "5");
  dot.setAttribute("fill", "#111");
  cursor.setAttribute("stroke-width", "2");
  dot.setAttribute("visibility", "hidden");
  svg.appendChild(dot);
  const pickAt = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * width;
    let best = 0;
    let bestD = Infinity;
    points.forEach((point, index) => {
      const d = Math.abs(x(point.t) - px);
      if (d < bestD) {
        bestD = d;
        best = index;
      }
    });
    showMarker(best);
  };
  let chartHeld = false;
  svg.addEventListener("pointermove", (event) => {
    if (!chartHeld) return;
    pickAt(event.clientX);
  });
  svg.addEventListener("pointerdown", (event) => {
    chartHeld = true;
    svg.setPointerCapture(event.pointerId);
    pickAt(event.clientX);
  });
  svg.addEventListener("pointerup", () => {
    chartHeld = false;
  });
  svg.addEventListener("pointercancel", () => {
    chartHeld = false;
  });
  svg.tabIndex = 0;
  svg.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = Math.max(0, Math.min(points.length - 1, trackSession.refreshKeeps().marker + (event.key === "ArrowRight" ? 1 : -1)));
    showMarker(next);
  });
  showMarker(startIndex);
  if (focusId) document.getElementById(focusId)?.focus();
  else if (document.activeElement === svg) svg.focus();
  fitMapToTrack();
  if (!chart.dataset.watch) {
    chart.dataset.watch = "1";
    new ResizeObserver(() => {
      if (!chart.hidden && trackPoints.length) drawChart(trackPoints);
    }).observe(chart);
  }
}

async function readTrack(url: string) {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await apiFetch(url, { cache: "no-store", signal: ctrl.signal });
    const text = await r.text();
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { status: r.status, body };
  } finally {
    window.clearTimeout(timer);
  }
}

function retryTrack() {
  const picked = trackSession.picked();
  if (!trackOwner || !picked) return;
  if (picked.startsWith("today:")) void showTodayTrack(trackOwner.hex, trackOwner.id, true);
  else void pickHistItem(picked.split(":")[0], Number(picked.split(":")[1]), true);
}

async function pickHistItem(kind: string, start: number, again = false) {
  if (!histState || !Number.isFinite(start)) return;
  const key = kind + ":" + start;
  if (!again && trackSession.picked() === key) {
    clearTrack();
    paintOpenHistory();
    return;
  }
  const markerTime = again ? trackPoints[trackSession.refreshKeeps().marker]?.t : null;
  if (!again) {
    clearTrack();
    trackSession.begin(key);
    trackOwner = { hex: histState.hex, id: histState.id, title: `${histState.id}` };
    paintOpenHistory();
    setTrackStatus("Loading track...");
  }
  const id = trackSession.refresh();
  let result: { status: number; body: Record<string, unknown> | null };
  try {
    result = await readTrack(`/api/leg-track?hex=${trackOwner?.hex || histState.hex}&start=${start}`);
  } catch {
    if (trackSession.accept(id)) setTrackStatus("Track unavailable right now", true);
    return;
  }
  if (!trackSession.accept(id)) return;
  const body = result.body;
  if (!body || body.ok !== true || !Array.isArray(body.points)) {
    setTrackStatus("Track unavailable right now", true);
    return;
  }
  setTrackStatus("");
  trackMeta = body;
  trackPoints = body.points as TrackPoint[];
  if (trackOwner) {
    trackOwner.title = leadLegTitle(trackOwner.hex, start, body) || trackTitle(trackOwner.id, body);
  }
  if (markerTime != null) {
    const index = trackPoints.findIndex((point) => point.t === markerTime);
    if (index >= 0) trackSession.setMarker(index);
  } else if (!again) {
    trackSession.setMarker(takeoffIndex(trackPoints));
  }
  drawChart(trackPoints);
  drawTrack(trackPoints, trackSession.shouldZoom());
  paintOpenHistory();
  if (!again && window.innerWidth < 700) document.getElementById("mapCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const lastT = trackPoints.length ? trackPoints[trackPoints.length - 1].t : null;
  if (trackTimer) clearInterval(trackTimer);
  trackTimer = null;
  if (shouldRefreshLeg(!!body.open, lastT, Date.now())) {
    trackTimer = setInterval(() => void pickHistItem(kind, start, true), 30000);
  }
  window.clearTimeout(trackFireTimer);
  if (!again) trackFireTries = 0;
  if (body.fire === "checking" && !trackTimer && trackFireTries++ < FIRE_RECHECKS) {
    trackFireTimer = window.setTimeout(() => void pickHistItem(kind, start, true), FIRE_RECHECK_MS);
  }
}

async function showTodayTrack(hex: string, idLabel: string, again = false) {
  const markerTime = again ? trackPoints[trackSession.refreshKeeps().marker]?.t : null;
  if (!again) {
    clearTrack();
    trackSession.begin("today:" + hex);
    trackOwner = { hex, id: idLabel, title: `${idLabel} · today` };
    setTrackStatus("Loading track...");
  }
  const id = trackSession.refresh();
  try {
    const result = await readTrack(`/api/leg-track?hex=${hex}&today=1`);
    if (!trackSession.accept(id)) return;
    if (result.status === 404) {
      clearTrack();
      return;
    }
    if (!result.body || result.body.ok !== true || !Array.isArray(result.body.points)) {
      setTrackStatus("Track unavailable right now", true);
      return;
    }
    setTrackStatus("");
    trackMeta = { ...result.body, kind: "today", startLabel: result.body.startLabel || "Start", endLabel: result.body.endLabel || "End" };
    if (trackOwner && result.body.from) {
      const first = `${trackOwner.id} · today · ${result.body.zoneShort} · ${result.body.from} to ${result.body.to}`;
      trackOwner.title = result.body.dayCross && result.body.altZoneShort ? `${first}\n${result.body.altZoneShort}` : first;
    }
    trackPoints = result.body.points as TrackPoint[];
    if (markerTime != null) {
      const index = trackPoints.findIndex((point) => point.t === markerTime);
      if (index >= 0) trackSession.setMarker(index);
    } else if (!again) trackSession.setMarker(takeoffIndex(trackPoints));
    drawChart(trackPoints);
    drawTrack(trackPoints, false);
    if (trackTimer) clearInterval(trackTimer);
    trackTimer = setInterval(() => void showTodayTrack(hex, idLabel, true), 30000);
  } catch {
    if (trackSession.accept(id)) setTrackStatus("Track unavailable right now", true);
  }
}

function setTacChips() {
  document.querySelectorAll<HTMLButtonElement>("[data-tacscope]").forEach((el) => {
    const on = el.dataset.tacscope === tacScope;
    el.classList.toggle("on", on);
    el.setAttribute("aria-pressed", String(on));
  });
}

function storedEditorToken(): string {
  if (editorTokenMem) return editorTokenMem;
  try {
    sessionStorage.removeItem("atv_editor_pass");
    editorTokenMem = sessionStorage.getItem(EDITOR_TOKEN_KEY) || "";
  } catch {
    editorTokenMem = "";
  }
  return editorTokenMem;
}

function editorUnlocked(): boolean {
  if (editorOk) return true;
  try {
    editorOk = sessionStorage.getItem(EDITOR_KEY) === "1" && !!storedEditorToken();
  } catch {
    editorOk = false;
  }
  return editorOk;
}

function showEditorGate() {
  $("suggestBox").hidden = true;
  $("suggestBtn").setAttribute("aria-expanded", "false");
  $("editorGate").hidden = false;
  $("mEdit").setAttribute("aria-expanded", "true");
  $("edPassErr").textContent = "";
  placeDropbox($("editorGate"));
  ($("edPass") as HTMLInputElement).focus();
  placeDropbox($("editorGate"));
}

/** Copy unsaved editor fields into the draft so a redraw does not wipe them. */
function keepEditorTyping() {
  if (!edDraft || !document.getElementById("edRecord")) return;
  const draft = edDraft as unknown as Record<string, unknown>;
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("#edForm [data-f]").forEach((el) => {
    const name = el.dataset.f;
    if (!name) return;
    if (el instanceof HTMLInputElement && el.type === "checkbox") draft[name] = el.checked;
    else if (name === "g" || name === "spd" || name === "delay" || name === "la" || name === "lo" || name === "el") {
      const n = Number(el.value);
      draft[name] = el.value.trim() === "" ? Number.NaN : Number.isFinite(n) ? n : el.value;
    } else draft[name] = el.value;
  });
  const maps = readMapRanges(true);
  if (!("error" in maps)) (edDraft as Tail | Base).mp = maps.ranges;
  if (edKind === "fleet" && document.getElementById("edContracts")) (edDraft as Tail).sc = readContracts(true);
  if (!("error" in maps)) dropStaleFirstDaySkips(maps.ranges);
  if (edDraft && "g" in edDraft) {
    writeDaysOff(edDraft as Tail, edStaff7);
  }
}

function enterEditor() {
  rosterLogRows = [];
  rosterLogOpen = false;
  mode = "editor";
  void paintRosterLog(true);
  $("editorGate").hidden = true;
  $("mEdit").setAttribute("aria-expanded", "false");
  setModeUI();
  if (map) map.closePopup();
  render();
  startFleetPoll();
}

function placeDropbox(box: HTMLElement) {
  if (box.hidden) return;
  const margin = 12;
  const view = window.visualViewport;
  const viewLeft = view ? view.offsetLeft : 0;
  const viewTop = view ? view.offsetTop : 0;
  const viewWidth = view ? view.width : window.innerWidth;
  const viewHeight = view ? view.height : window.innerHeight;
  const anchor = box.parentElement?.getBoundingClientRect();
  if (!anchor) return;
  const width = Math.min(380, Math.max(0, viewWidth - margin * 2));
  let left = anchor.right - width;
  const minLeft = viewLeft + margin;
  const maxLeft = viewLeft + viewWidth - margin - width;
  left = Math.min(Math.max(left, minLeft), Math.max(minLeft, maxLeft));
  let top = anchor.bottom + 6;
  const minTop = viewTop + margin;
  const maxBottom = viewTop + viewHeight - margin;
  if (top < minTop) top = minTop;
  if (top > maxBottom - 96) top = Math.max(minTop, maxBottom - 96);
  box.style.position = "fixed";
  box.style.right = "auto";
  box.style.left = Math.round(left) + "px";
  box.style.top = Math.round(top) + "px";
  box.style.width = Math.round(width) + "px";
  box.style.maxHeight = Math.round(Math.max(96, maxBottom - top)) + "px";
  box.style.overflowY = "auto";
}

function placeOpenDropboxes() {
  document.querySelectorAll<HTMLElement>(".dropbox").forEach((box) => placeDropbox(box));
}

function setSuggestKind(kind: SuggestKind) {
  sugKind = kind;
  $("sugBroken").classList.toggle("on", kind === "broken");
  $("sugAdd").classList.toggle("on", kind === "add");
  $("sugNoteLabel").textContent = kind === "broken" ? "What is broken" : "What should be added";
  $("sugHowWrap").hidden = kind !== "broken";
  $("sugWhereWrap").hidden = kind !== "add";
  $("sugErr").textContent = "";
  placeOpenDropboxes();
}

async function loadSuggestions() {
  const el = $("edNotes");
  if (!el || !editorUnlocked()) return;
  try {
    const r = await apiFetch("/api/suggest", { headers: editorHeaders() });
    const j = (await r.json()) as { ok?: boolean; error?: string; notes?: { at?: string; kind?: string; note?: string; how?: string; where?: string }[] };
    if (!j.ok || !j.notes) {
      if (j.error === EDITOR_LOCK_MSG) lockEditorSession();
      el.innerHTML = `<div class="edempty">${esc(j.error || "Could not load suggestions.")}</div>`;
      return;
    }
    if (!j.notes.length) {
      el.innerHTML = `<div class="edempty">No suggestions yet.</div>`;
      return;
    }
    const rows = [...j.notes].reverse().map((n) => {
      const kind = n.kind === "add" ? "Something to add" : "Something is broken";
      const extra = n.kind === "add" ? n.where : n.how;
      const when = n.at ? n.at.replace("T", " ").slice(0, 16) + " UTC" : "";
      return `<div class="ednoteitem"><b>${esc(kind)}${when ? " · " + esc(when) : ""}</b>${esc(n.note || "")}${extra ? `<div class="ednote">${esc(extra)}</div>` : ""}</div>`;
    });
    el.innerHTML = `<div class="f">Suggestions</div>${rows.join("")}`;
  } catch {
    el.innerHTML = `<div class="edempty">Could not load suggestions.</div>`;
  }
}

function setModeUI() {
  document.body.dataset.mode = mode;
  const ops = mode !== "editor";
  $("mFinder").classList.toggle("on", mode === "finder");
  $("mFleet").classList.toggle("on", mode === "fleet");
  $("mTac").classList.toggle("on", mode === "tac");
  $("mEdit").classList.toggle("on", mode === "editor");
  $("finderUI").style.display = mode === "finder" ? "" : "none";
  $("fleetUI").style.display = mode === "fleet" ? "" : "none";
  $("tacUI").style.display = mode === "tac" ? "" : "none";
  $("editorUI").style.display = mode === "editor" ? "" : "none";
  $("mapCard").style.display = ops ? "" : "none";
  $("deckPanel").style.display = ops ? "" : "none";
  $("histPanel").style.display = ops ? "" : "none";
  $("stat").style.display = ops ? "" : "none";
  $("list").style.display = ops ? "" : "none";
  setTacChips();
  if (map && ops) window.setTimeout(() => map?.invalidateSize(), 0);
}

function toast(msg: string) {
  const el = mode === "tac" ? $("tacToast") : $("shareToast");
  el.textContent = msg;
  window.setTimeout(() => {
    if (el.textContent === msg) el.textContent = "";
  }, 2500);
}

async function copyText(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(ok);
    const btn = document.activeElement;
    if (btn instanceof HTMLButtonElement && (btn.id === "copyTac" || btn.id === "copyRank" || btn.id === "copyLink" || btn.id === "copyTacLink")) {
      const prev = btn.textContent;
      btn.textContent = "Copied";
      window.setTimeout(() => {
        if (btn.textContent === "Copied") btn.textContent = prev;
      }, 2500);
    }
  } catch {
    toast("Clipboard blocked — copy from the dialog.");
    window.prompt("Copy this:", text);
  }
}

function applyShare(search: string) {
  const s = parseShareQuery(search);
  mode = s.mode;
  askEditor = false;
  if (mode === "editor" && !editorUnlocked()) {
    mode = "finder";
    askEditor = true;
  }
  if (mode === "finder" || mode === "fleet" || mode === "tac") boardMode = mode;
  if (s.mode === "tac") tacScope = s.gacc || "national";
  fire = s.fire;
  fireName = s.fireName;
  fireRef = null;
  cls = s.cls;
  reqHL = s.reqHL;
  reqFL = s.reqFL;
  reqM = s.reqM;
  if (s.customIds) {
    customIds = new Set(s.customIds);
    persistWatch();
  } else {
    customIds = new Set(loadWatch());
  }
  if (s.hasFleetFilter) {
    fleetFilter = s.fleetFilter;
    saveFilter(fleetFilter);
  } else {
    fleetFilter = loadSavedFilter();
  }
  if (fleetFilter === "custom") customOpen = true;
  if (fire) ($("pos") as HTMLInputElement).value = fire[0] + ", " + fire[1];
  if (fireName) ($("fireQ") as HTMLInputElement).value = fireName;
  paintClassButtons();
  for (const [id, on] of [
    ["cHL", reqHL],
    ["cFL", reqFL],
    ["cM", reqM],
  ] as const) {
    const el = $(id);
    el.classList.toggle("on", on);
    el.setAttribute("aria-pressed", String(on));
  }
}

function startFleetPoll() {
  if (!timer) {
    // Opening Tac still takes one snapshot; later ticks stay frozen in fleetTick.
    refresh(false);
    timer = setInterval(fleetTick, fleetPollMs);
  } else if (mode !== "editor" && mode !== "tac") {
    refresh();
  } else if (mode === "tac") {
    // Keep the positions from this open; do not pull a fresh live cycle.
    render();
  }
}

let fireHitItems: Fire[] = [];
let fireHitIndex = -1;
let firePollPromise: ReturnType<typeof pollFires> | null = null;

function xText(fr: Fire, ...keys: string[]): string | null {
  const x = fr.x || {};
  for (const k of keys) {
    const t = x[k];
    if (t != null && String(t).trim() !== "") return String(t).trim();
  }
  return null;
}

function fireQuery(fr: Fire): FireQuery {
  return {
    name: fr.n,
    state: fr.st,
    irwin: fr.irwin,
    category: fr.cat,
    acres: fr.ac,
    code: xText(fr, "FireCode", "attr_FireCode"),
    uid: xText(fr, "UniqueFireIdentifier", "attr_UniqueFireIdentifier"),
    city: xText(fr, "POOCity", "attr_POOCity"),
    county: xText(fr, "POOCounty", "attr_POOCounty"),
    gacc: xText(fr, "GACC", "attr_GACC"),
    dispatch: xText(fr, "POODispatchCenterID", "attr_POODispatchCenterID"),
    complex: xText(fr, "CpxName", "attr_CpxName"),
  };
}

function fireHitMeta(fr: Fire): string {
  const bits: string[] = [];
  if (fr.st) bits.push(esc(String(fr.st).replace(/^US-/, "")));
  if (fr.ac != null && Number.isFinite(+fr.ac)) bits.push(esc(Math.round(+fr.ac).toLocaleString() + " ac"));
  if (fr.pc != null && Number.isFinite(+fr.pc)) bits.push(esc(Math.round(+fr.pc) + "% contained"));
  const code = xText(fr, "FireCode", "attr_FireCode");
  if (code) bits.push(esc(code));
  return bits.join(" · ");
}

function hideFireHits() {
  const box = $("fireHits");
  box.hidden = true;
  box.replaceChildren();
  fireHitItems = [];
  fireHitIndex = -1;
  const input = $("fireQ");
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function showFireHits(html: string) {
  const box = $("fireHits");
  box.innerHTML = html;
  box.hidden = false;
  const input = $("fireQ");
  input.setAttribute("aria-expanded", "true");
  input.removeAttribute("aria-activedescendant");
}

function markFireHit() {
  const buttons = $("fireHits").querySelectorAll<HTMLButtonElement>(".firehit");
  buttons.forEach((b, i) => {
    const on = i === fireHitIndex;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  const input = $("fireQ");
  const active = fireHitIndex >= 0 ? buttons[fireHitIndex] : undefined;
  if (active) {
    input.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest" });
  } else input.removeAttribute("aria-activedescendant");
}

function fillFireQuery(name: string) {
  ($("fireQ") as HTMLInputElement).value = name;
  hideFireHits();
}

function chooseFire(fr: Fire) {
  fillFireQuery(fr.n);
  if (mode === "finder") {
    fire = [+fr.la.toFixed(4), +fr.lo.toFixed(4)];
    fireName = fr.n;
    fireRef = { id: fr.irwin || fireKey(fr), name: fr.n, lat: fr.la, lon: fr.lo };
    ($("pos") as HTMLInputElement).value = fire[0] + ", " + fire[1];
    render();
  }
  if (mapReady && map) map.setView([fr.la, fr.lo], Math.max(map.getZoom(), 8), { animate: false });
  openFirePopup(fr);
}

function paintFireHits(allowPoll = true) {
  const input = $("fireQ") as HTMLInputElement;
  const q = input.value;
  if (q.trim().length < 2) {
    hideFireHits();
    return;
  }
  if (!fires.length) {
    const loading = lastFireUpdate === 0;
    fireHitItems = [];
    fireHitIndex = -1;
    showFireHits(`<div class="firemiss">${esc(loading ? "Incidents are still loading." : "No incidents are loaded.")}</div>`);
    if (loading && allowPoll) {
      const snapshot = q;
      const pending =
        firePollPromise ||
        (firePollPromise = pollFires().finally(() => {
          firePollPromise = null;
        }));
      pending.then(() => {
        if (($("fireQ") as HTMLInputElement).value !== snapshot) return;
        if ($("fireHits").hidden) return;
        paintFireHits(false);
      });
    }
    return;
  }
  const ranked = fires.map((fr) => ({ ...fireQuery(fr), fr }));
  const { hits, total } = matchFires(ranked, q, 12);
  fireHitItems = hits.map((h) => h.fr);
  fireHitIndex = -1;
  if (!hits.length) {
    showFireHits(`<div class="firemiss">${esc("No current incident matches that.")}</div>`);
    return;
  }
  const rows = hits
    .map((h, i) => {
      const meta = fireHitMeta(h.fr);
      return `<button type="button" class="firehit" role="option" id="firehit-${i}" data-idx="${i}" aria-selected="false"><b>${esc(h.fr.n)}</b>${meta ? `<small>${meta}</small>` : ""}</button>`;
    })
    .join("");
  const more = total > hits.length ? `<div class="firemiss">Showing 12. Add a word to narrow.</div>` : "";
  showFireHits(rows + more);
}

function moveFireHit(key: "ArrowDown" | "ArrowUp") {
  const n = fireHitItems.length;
  if (!n) return;
  if (fireHitIndex < 0) fireHitIndex = key === "ArrowDown" ? 0 : n - 1;
  else if (key === "ArrowDown") fireHitIndex = Math.min(n - 1, fireHitIndex + 1);
  else fireHitIndex = Math.max(0, fireHitIndex - 1);
  markFireHit();
}

function bindFireSearch() {
  const input = $("fireQ") as HTMLInputElement;
  const box = $("fireHits");
  input.addEventListener("input", () => paintFireHits());
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      hideFireHits();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (input.value.trim().length < 2) return;
      if (box.hidden) paintFireHits();
      if (!fireHitItems.length) return;
      e.preventDefault();
      moveFireHit(e.key);
      return;
    }
    if (e.key === "Enter") {
      if (box.hidden || !fireHitItems.length) return;
      e.preventDefault();
      const fr = fireHitItems[fireHitIndex >= 0 ? fireHitIndex : 0];
      if (fr) chooseFire(fr);
    }
  });
  box.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });
  box.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("[data-idx]") as HTMLElement | null;
    if (!btn || btn.dataset.idx == null) return;
    const fr = fireHitItems[Number(btn.dataset.idx)];
    if (fr) chooseFire(fr);
  });
  document.addEventListener("mousedown", (e) => {
    if (box.hidden) return;
    const t = e.target;
    if (!(t instanceof Node)) return;
    const root = document.querySelector(".firesearch");
    if (root && root.contains(t)) return;
    hideFireHits();
  });
}

const CLASS_BUTTONS: [string, FinderClass][] = [["segL", "L"], ["segV", "V"], ["segS2", "S2"], ["segS", "S"]];
function paintClassButtons() {
  for (const [id, value] of CLASS_BUTTONS) $(id).classList.toggle("on", cls === value);
}

function bind() {
  bindLegFiles();
  mountImport({
    box: $("impBox"),
    button: $("edImport"),
    fleetButton: $("edImportFleet"),
    input: $("edImportFile") as HTMLInputElement,
    post: postRoster,
    name: editorName,
    saved: afterGroupSave,
  });
  $("edImportCrews").onclick = () => ($("edCrewFile") as HTMLInputElement).click();
  ($("edCrewFile") as HTMLInputElement).onchange = () => void previewCrewFile();
  $("edForm").addEventListener("click", (e) => {
    const addMech = (e.target as HTMLElement).closest("[data-add-mech]");
    if (addMech) {
      const box = document.createElement("label");
      const count = document.querySelectorAll("#edForm [data-crew=mech]").length;
      box.innerHTML = `Mechanic ${count + 1}<input data-crew="mech" data-crew-many="1" maxlength="3">`;
      addMech.before(box);
      if (document.querySelectorAll("#edForm [data-crew=mech]").length >= 4) addMech.remove();
      return;
    }
    const changeCrew = (e.target as HTMLElement).closest("#edCrewChange");
    if (changeCrew) {
      const tail = edDraft as Tail | null;
      const next = tail?.nextCrew;
      if (!next) return;
      document.querySelectorAll<HTMLInputElement>("#edForm [data-crew]").forEach((box) => { box.value = ""; });
      for (const [key, value] of Object.entries(next.positions || {})) {
        const boxes = [...document.querySelectorAll<HTMLInputElement>(`#edForm [data-crew="${key}"]`)];
        const list = Array.isArray(value) ? value : [value];
        list.forEach((item, index) => { if (boxes[index]) boxes[index].value = String(item || ""); });
      }
      const starts = document.querySelector("[data-crew-starts]") as HTMLInputElement | null;
      if (starts) starts.value = next.starts;
      editorDirty = true;
      return;
    }
    const dropCrew = (e.target as HTMLElement).closest("#edCrewDrop");
    if (dropCrew) {
      void removeNextCrew();
      return;
    }
    const clearCrew = (e.target as HTMLElement).closest("#edCrewClear");
    if (!clearCrew) return;
    document.querySelectorAll<HTMLInputElement>("#edForm [data-crew]").forEach((box) => { box.value = ""; });
    editorDirty = true;
  });
  $("deckPanel").addEventListener("click", (e) => {
    const jett = (e.target as HTMLElement).closest("[data-jett]") as HTMLElement | null;
    if (jett) {
      const b = B.find((x) => x.c === jett.dataset.jett);
      if (!b) return;
      jettison.toggle(b);
      render();
      if (jettison.isOn(b.c) && window.innerWidth < 700) $("mapEl").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if ((e.target as HTMLElement).closest("[data-deckclose]")) {
      selBase = null;
      render();
    }
  });
  $("mFinder").onclick = () => {
    mode = "finder";
    boardMode = mode;
    setModeUI();
    if (map) map.closePopup();
    render();
    startFleetPoll();
  };
  $("mFleet").onclick = () => {
    mode = "fleet";
    boardMode = mode;
    setModeUI();
    if (map) map.closePopup();
    render();
    startFleetPoll();
  };
  $("mTac").onclick = () => {
    mode = "tac";
    boardMode = mode;
    setModeUI();
    if (map) map.closePopup();
    render();
    startFleetPoll();
  };
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  $("appSignOut").onclick = async () => {
    try {
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {
      // Sign out still continues if the cache cannot be cleared.
    }
    await fetch("/api/app-logout", { method: "POST", cache: "no-store" });
    location.reload();
  };
  $("mEdit").onclick = () => {
    $("suggestBox").hidden = true;
    $("suggestBtn").setAttribute("aria-expanded", "false");
    if (editorUnlocked()) {
      if (mode !== "editor") enterEditor();
      return;
    }
    const gate = $("editorGate");
    const show = gate.hasAttribute("hidden");
    gate.toggleAttribute("hidden", !show);
    $("mEdit").setAttribute("aria-expanded", String(show));
    $("edPassErr").textContent = "";
    if (show) {
      placeDropbox(gate);
      ($("edPass") as HTMLInputElement).focus();
      placeDropbox(gate);
    }
  };
  $("editorGate").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pass = ($("edPass") as HTMLInputElement).value;
    $("edPassErr").textContent = "";
    try {
      const r = await apiFetch("/api/editor-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pass }),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string; token?: string };
      if (!r.ok || !j.ok || !j.token) {
        $("edPassErr").textContent = j.error || "That password is not right.";
        return;
      }
      editorTokenMem = j.token;
    } catch {
      $("edPassErr").textContent = "That password is not right.";
      return;
    }
      editorOk = true;
    editorLockShown = false;
    renderTrackWarn();
    keepEditorTyping();
    try {
      sessionStorage.setItem(EDITOR_KEY, "1");
      sessionStorage.setItem(EDITOR_TOKEN_KEY, editorTokenMem);
      sessionStorage.removeItem("atv_editor_pass");
    } catch {
      /* the unlock still lasts for this view */
    }
    ($("edPass") as HTMLInputElement).value = "";
    if (mode === "editor" && document.getElementById("edRecord")) {
      $("editorGate").hidden = true;
      $("mEdit").setAttribute("aria-expanded", "false");
      loadSuggestions();
    } else {
      keepEditorTyping();
      enterEditor();
    }
  });
  $("edPassCancel").onclick = () => {
    $("editorGate").hidden = true;
    $("mEdit").setAttribute("aria-expanded", "false");
    $("edPassErr").textContent = "";
  };
  $("edBack").onclick = () => {
    if (editorDirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    editorDirty = false;
    mode = boardMode;
    setModeUI();
    if (map) map.closePopup();
    render();
    startFleetPoll();
    if (map) window.setTimeout(() => map?.invalidateSize(), 0);
  };
  $("suggestBtn").onclick = () => {
    $("editorGate").hidden = true;
    $("mEdit").setAttribute("aria-expanded", "false");
    const box = $("suggestBox");
    const show = box.hasAttribute("hidden");
    box.toggleAttribute("hidden", !show);
    $("suggestBtn").setAttribute("aria-expanded", String(show));
    if (show) {
      placeDropbox(box);
      ($("sugNote") as HTMLTextAreaElement).focus();
      placeDropbox(box);
    }
  };
  const refitOpenPopup = () => {
    if (openMapPopup) fitMapAroundPopup(openMapPopup, false);
  };
  window.addEventListener("resize", () => {
    placeOpenDropboxes();
    refitOpenPopup();
  });
  window.addEventListener("scroll", placeOpenDropboxes, true);
  window.visualViewport?.addEventListener("resize", () => {
    placeOpenDropboxes();
    refitOpenPopup();
  });
  window.visualViewport?.addEventListener("scroll", placeOpenDropboxes);
  $("sugBroken").onclick = () => setSuggestKind("broken");
  $("sugAdd").onclick = () => setSuggestKind("add");
  $("suggestBox").addEventListener("submit", async (e) => {
    e.preventDefault();
    const note = ($("sugNote") as HTMLTextAreaElement).value;
    const how = ($("sugHow") as HTMLTextAreaElement).value;
    const where = ($("sugWhere") as HTMLTextAreaElement).value;
    const err = suggestError(sugKind, note, how, where);
    $("sugErr").textContent = err || "";
    $("sugToast").textContent = "";
    if (err) return;
    try {
      const r = await apiFetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: sugKind,
          note: note.trim(),
          how: sugKind === "broken" ? how.trim() : "",
          where: sugKind === "add" ? where.trim() : "",
        }),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) {
        $("sugErr").textContent = j.error || "Could not save that note.";
        return;
      }
      ($("sugNote") as HTMLTextAreaElement).value = "";
      ($("sugHow") as HTMLTextAreaElement).value = "";
      ($("sugWhere") as HTMLTextAreaElement).value = "";
      $("sugToast").textContent = "Saved.";
      if (mode === "editor") loadSuggestions();
    } catch {
      $("sugErr").textContent = "Could not save that note.";
    }
  });
  const pilotsTab = document.getElementById("edPilots");
  if (pilotsTab) pilotsTab.onclick = () => {
    edKind = "pilots";
    edPlane = false;
    edKey = null;
    edNew = false;
    edDraft = null;
    addAsk = false;
    clearMoveAsk();
    render();
  };
  $("edFleet").onclick = () => {
    edKind = "fleet";
    edPlane = false;
    edKey = null;
    edNew = false;
    edDraft = null;
    addAsk = false;
    clearMoveAsk();
    render();
  };
  $("edBases").onclick = () => {
    edKind = "base";
    edPlane = false;
    edKey = null;
    edNew = false;
    edDraft = null;
    addAsk = false;
    clearMoveAsk();
    render();
  };
  $("edQ").addEventListener("input", () => {
    edQuery = ($("edQ") as HTMLInputElement).value;
    render();
  });
  $("edForm").addEventListener("input", (e) => {
    editorDirty = true;
    const el = e.target as HTMLInputElement;
    if (el.dataset.f === "r") applyKnownTail();
    if (el.id === "jaFar") jaFarOk = el.checked;
    else if (el.closest("[data-ja]") || el.dataset.f === "la" || el.dataset.f === "lo") {
      jaFarOk = false;
      paintJaFar();
    }
  });
  $("edList").addEventListener("click", () => (jaFarOk = false), true);
  $("edAdd").addEventListener("click", () => (jaFarOk = false), true);
  $("editorUI").addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("#edForm") && !target.closest("#edSave") && !target.closest("#edSaveBottom") && !target.closest("#edRemove")) editorDirty = true;
  });
  $("edName").addEventListener("change", () => {
    localStorage.setItem(EDITOR_NAME_KEY, (($("edName") as HTMLInputElement).value || "").trim().slice(0, 40));
  });
  $("edMissing").onclick = () => {
    edMissingOnly = !edMissingOnly;
    render();
  };
  $("edAdd").onclick = () => {
    addAsk = true;
    edNew = false;
    edKey = null;
    edDraft = null;
    render();
  };
  $("editorUI").addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-sc]")) {
      editorDirty = true;
      contractsEdited();
      return;
    }
    if (!(t instanceof HTMLInputElement || t instanceof HTMLSelectElement)) return;
    if (t.dataset.f === "sil" || t.dataset.f === "t") paintSilPreview();
    if (t.dataset.f === "sil") onSilhouetteChange();
    if (t.dataset.f !== "k" && t.dataset.f !== "mf" && t.dataset.f !== "nia") return;
    const k = fieldVal("k");
    const mf = fieldOn("mf");
    const niaOn = fieldOn("nia");
    const maffs = document.getElementById("edMaffs");
    const lock = document.getElementById("edLock");
    const niaBox = document.getElementById("edNia");
    const aktp = document.getElementById("edAktp");
    const lead = document.getElementById("edLead");
    const spdRow = document.getElementById("edSpd");
    if (maffs) maffs.hidden = k !== "lat";
    if (lock) {
      lock.hidden = !(k === "vlat" || (k === "lat" && mf));
      lock.textContent = `Lead/ASM is required for every ${k === "vlat" ? "VLAT" : "MAFFS"} drop. The Non-IA toggles stay off.`;
    }
    if (niaBox) niaBox.hidden = !(k === "lat" && !mf);
    if (aktp) aktp.hidden = !niaOn;
    if (lead) lead.hidden = k !== "lead";
    if (spdRow) spdRow.hidden = false;
    paintCruiseNote();
  });
  $("editorUI").addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && t.dataset.f === "t") paintSilPreview();
    if (t instanceof HTMLInputElement && (t.hasAttribute("data-mpfrom") || t.hasAttribute("data-mpto"))) {
      const typed = readMapRanges(true);
      if (!("error" in typed) && edDraft) {
        (edDraft as Tail | Base).mp = typed.ranges;
        dropStaleFirstDaySkips(typed.ranges);
      }
      paintDaysOffWarn();
      paintFirstDayNotes();
    }
  });
  $("editorUI").addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && (t.hasAttribute("data-mpfrom") || t.hasAttribute("data-mpto"))) {
      const typed = readMapRanges(true);
      if (!("error" in typed) && edDraft) {
        (edDraft as Tail | Base).mp = typed.ranges;
        dropStaleFirstDaySkips(typed.ranges);
      }
      paintDaysOffWarn();
      paintFirstDayNotes();
      return;
    }
    if (!(t instanceof HTMLInputElement) || t.dataset.wkfrom == null) return;
    const row = Number(t.dataset.wkfrom);
    if (edWeekRows[row]) {
      edWeekRows[row].from = t.value;
      paintFirstDayNotes();
    }
  });
  $("editorUI").addEventListener("keydown", (e) => {
    if (!(e instanceof KeyboardEvent) || e.key !== "Enter") return;
    const el = e.target;
    if (el instanceof HTMLInputElement && el.dataset.f === "r") {
      e.preventDefault();
      void lookupReg();
    }
  });
  $("editorUI").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("#edLookup")) {
      void lookupReg();
      return;
    }
    const calShift = t.closest("[data-cal]") as HTMLElement | null;
    if (calShift) {
      shiftCalMonth(Number(calShift.dataset.cal || "0"));
      const cal = document.getElementById("edCal");
      const label = document.getElementById("edCalLabel");
      if (cal) cal.innerHTML = monthCalendarHTML();
      if (label) label.textContent = calMonthLabel(edCalMonth);
      return;
    }
    const weekBtn = t.closest("[data-wkday]") as HTMLElement | null;
    if (weekBtn?.dataset.wkday) {
      const row = Number(weekBtn.dataset.wk || "0");
      const day = Number(weekBtn.dataset.wkday);
      edStaff7 = false;
      edPatternDates = null;
      edWeekChosen = true;
      if (!edWeekRows[row]) edWeekRows[row] = { days: [] };
      const days = edWeekRows[row].days;
      edWeekRows[row].days = days.includes(day) ? days.filter((item) => item !== day) : [...days, day];
      captureEditorForm();
      editorDirty = false;
      render();
      editorDirty = true;
      return;
    }
    if (t.closest("[data-wkaddrow]")) {
      captureEditorForm();
      edWeekChosen = true;
      edWeekRows.push({ days: [], from: "" });
      editorDirty = false;
      render();
      editorDirty = true;
      return;
    }
    const removeRow = t.closest("[data-wkremove]") as HTMLElement | null;
    if (removeRow?.dataset.wkremove) {
      captureEditorForm();
      edWeekRows.splice(Number(removeRow.dataset.wkremove), 1);
      editorDirty = false;
      render();
      editorDirty = true;
      return;
    }
    const workDay = t.closest("[data-workday]") as HTMLElement | null;
    if (workDay?.dataset.workday) {
      edWkSkip.add(workDay.dataset.workday);
      edFirstDaySkips.add(workDay.dataset.workday);
      edWkAdd.delete(workDay.dataset.workday);
      paintFirstDayNotes();
      const cal = document.getElementById("edCal");
      if (cal) cal.innerHTML = monthCalendarHTML();
      return;
    }
    const dayBtn = t.closest("[data-day]") as HTMLElement | null;
    if (dayBtn?.dataset.day) {
      const day = dayBtn.dataset.day;
      edStaff7 = false;
      if (edLegacyDates && !edWeekChosen && !edPatternDates) {
        if (edOffDates.has(day)) edOffDates.delete(day);
        else edOffDates.add(day);
        edLegacyDates = [...edOffDates];
      } else if (edPatternDates) {
        edPatternDates = edPatternDates.includes(day) ? edPatternDates.filter((item) => item !== day) : [...edPatternDates, day];
      } else {
        edWeekChosen = true;
        const on = calendarDayOn(day);
        if (on) {
          edWkAdd.delete(day);
          edWkSkip.add(day);
        } else {
          edWkSkip.delete(day);
          edWkAdd.add(day);
        }
      }
      const cal = document.getElementById("edCal");
      if (cal) cal.innerHTML = monthCalendarHTML();
      return;
    }
    const sevenBtn = t.closest("[data-staff7]") as HTMLElement | null;
    if (sevenBtn) {
      edStaff7 = !edStaff7;
      if (edStaff7) {
        edWeekChosen = true;
        edPatternDates = null;
        edWeekRows = [{ days: [] }];
      }
      captureEditorForm();
      editorDirty = false;
      render();
      editorDirty = true;
      return;
    }
    if (t.closest("#edPatPreview") || t.closest("#edPatApply")) {
      const start = (document.getElementById("edPatStart") as HTMLInputElement | null)?.value || "";
      const end = (document.getElementById("edPatEnd") as HTMLInputElement | null)?.value || "";
      const onDays = Number((document.getElementById("edPatOn") as HTMLInputElement | null)?.value || "0");
      const offDays = Number((document.getElementById("edPatOff") as HTMLInputElement | null)?.value || "0");
      const dates = patternDaysOff(start, end, onDays, offDays);
      const out = document.getElementById("edPatOut");
      if (out) out.textContent = dates.length ? dates.join(", ") : "No pattern dates. Check the start, end, and day counts.";
      if (t.closest("#edPatApply") && dates.length) {
        edStaff7 = false;
        edWeekChosen = false;
        edLegacyDates = null;
        edWeekRows = [{ days: [] }];
        edWkAdd.clear();
        edWkSkip.clear();
        edPatternDates = dates;
        captureEditorForm();
        editorDirty = false;
        render();
        editorDirty = true;
      }
      return;
    }
    const jump = t.closest("[data-edjump]") as HTMLElement | null;
    if (jump) {
      edKind = jump.dataset.edjump === "pilots" ? "pilots" : "fleet";
      edKey = null;
      edDraft = null;
      render();
      return;
    }
    const addKind = t.closest("[data-addkind]") as HTMLElement | null;
    if (addKind) {
      addAsk = false;
      edNew = true;
      edKey = null;
      openVersion = 0;
      editorDirty = false;
      const kind = addKind.dataset.addkind;
      if (kind === "pilot") {
        edKind = "pilots";
        edPlane = false;
        edDraft = { ...blankTail(), k: "lead", id: "" };
      } else if (kind === "plane") {
        edKind = "fleet";
        edPlane = true;
        edDraft = { ...blankTail(), k: "lead", loose: true };
        planePageData = null;
      } else {
        edKind = "fleet";
        edPlane = false;
        edDraft = blankTail();
        loadDaysOffEditor(edDraft as Tail);
      }
      render();
      return;
    }
    if (t.closest("#planeTakeOff")) {
      const sel = document.getElementById("planePilot") as HTMLSelectElement | null;
      if (sel) sel.value = "";
      void savePlaneEditor(editorName() || "", { takeOff: true });
      return;
    }
    if (t.closest("#planeHistMore")) {
      planeHistShown += 5;
      renderEditor();
      return;
    }
    if (t.closest("#leadMoveYes") && planeOpen()) {
      if (!leadMoveAsk || leadMoveAsk.page !== (edKey || "")) { clearMoveAsk(); renderEditor(); return; }
      leadMoveAsk = null;
      void savePlaneEditor(editorName() || "", { moveTail: true, movePilot: true });
      return;
    }
    if (t.closest("#leadMoveNo") && planeOpen()) {
      clearMoveAsk();
      renderEditor();
      return;
    }
    const row = t.closest("[data-edkey]") as HTMLElement | null;
    if (row) {
      if (editorDirty && edKey && row.dataset.edkey !== edKey && !window.confirm("You have unsaved changes. Leave without saving?")) return;
      edNew = false;
      edKey = row.dataset.edkey || null;
      leadPageData = null;
      clearMoveAsk();
      editorDirty = false;
      rosterConflict = "";
      if (edKind === "pilots") {
        edPlane = false;
        const found = F.find((x) => x.id === edKey || x.pilotId === edKey);
        const pilot = rosterPilots.find((x) => x.id === edKey);
        edDraft = found ? structuredClone(found) : pilot ? ({ id: pilot.id, r: pilot.r || "", h: pilot.h || "", t: "", o: "", g: 0, v: false, k: "lead", q: pilot.q, leadShow: pilot.leadShow } as Tail) : null;
        openVersion = recordVersion("fleet", edKey);
      } else if (edKind === "fleet") {
        const found = F.find((x) => x.id === edKey || x.aircraftId === edKey || x.r === edKey);
        edPlane = !!(found && found.k === "lead" && found.role !== "hlco");
        edDraft = found ? structuredClone(found) : null;
        planePageData = null;
        openVersion = recordVersion("fleet", found ? found.id : edKey);
        if (found && !edPlane) loadDaysOffEditor(found);
      } else {
        const found = B.find((x) => x.c === edKey);
        edDraft = found ? structuredClone(found) : null;
        openVersion = recordVersion("base", edKey);
      }
      render();
      const leadTop = document.getElementById("leadBig") || document.getElementById("edRecord");
      if (window.innerWidth < 700) leadTop?.scrollIntoView({ block: "start" });
      else document.getElementById("edRecord")?.scrollIntoView({ block: "start" });
      return;
    }
    if (t.closest("[data-jaadd]")) {
      const box = $("edJa");
      if (box.children.length >= JA_MAX) showEdErr("A base can have at most 5 jettison points.");
      else {
        const mid = baseEditorMapCenter();
        box.insertAdjacentHTML("beforeend", jaRow(mid ? { la: Number(mid.la.toFixed(6)), lo: Number(mid.lo.toFixed(6)) } : { la: Number.NaN, lo: Number.NaN }));
        syncBaseEditorMapFromTyped();
      }
      return;
    }
    if (t.closest("[data-jadel]")) {
      t.closest("[data-ja]")?.remove();
      [...document.querySelectorAll("#edJa .janum")].forEach((el, index) => { el.textContent = String(index + 1); });
      jaFarOk = false;
      paintJaFar();
      syncBaseEditorMapFromTyped();
      return;
    }
    if (t.closest("#groupUndoNo")) {
      groupUndo = null;
      render();
      return;
    }
    if (t.closest("#groupUndoYes") && groupUndo) {
      const { id, changed } = groupUndo;
      groupUndo = null;
      void postRoster("/api/roster/undo", { id, name: editorName(), skip: changed }).then((result) => {
        if (result.body.groupConflict) groupUndo = { id, changed: result.body.changed as string[], rest: Number(result.body.rest) };
        else if (result.status === 200 && result.body.ok === true) return afterGroupSave(result.body, "Saved for everyone.");
        else showEdErr("Not saved. " + String(result.body.error || "Undo failed."));
        render();
      });
      return;
    }
    if (t.closest("[data-scadd]")) {
      const box = $("edContracts");
      if (box.children.length >= 20) showEdErr("An aircraft can have at most 20 state contracts.");
      else box.insertAdjacentHTML("beforeend", scRow({ st: "", from: "", to: "" }));
      return;
    }
    if (t.closest("[data-scdel]")) {
      t.closest("[data-sc]")?.remove();
      contractsEdited();
      return;
    }
    if (t.closest("[data-mpadd]")) {
      captureEditorForm();
      if (!edDraft) return;
      edDraft.mp = [...(edDraft.mp ?? []), ["", ""]];
      editorDirty = false;
      render();
      editorDirty = true;
      return;
    }
    if (t.closest("[data-mpdel]")) {
      const rowEl = t.closest("[data-mp]") as HTMLElement | null;
      if (!rowEl) return;
      captureEditorForm();
      if (!edDraft) return;
      const rows = [...document.querySelectorAll("#edForm [data-mp]")];
      const idx = rows.indexOf(rowEl);
      edDraft.mp = (edDraft.mp ?? []).filter((_, i) => i !== idx);
      if (!edDraft.mp.length) delete edDraft.mp;
      editorDirty = false;
      render();
      editorDirty = true;
      return;
    }
    if (t.closest("#rosterMore")) {
      rosterLogOffset += 50;
      void paintRosterLog();
    }
    if (t.closest("#edOpenLog")) {
      rosterLogOpen = true;
      const logBox = document.getElementById("rosterLogBox") as HTMLDetailsElement | null;
      if (logBox) {
        logBox.open = true;
        logBox.querySelector("summary")?.setAttribute("aria-expanded", "true");
        logBox.scrollIntoView({ block: "start" });
      }
    }
    if (t.closest("#edSave") || t.closest("#edSaveBottom")) {
      saveFromBottom = !!t.closest("#edSaveBottom");
      void saveEditor();
    }
    if (t.closest("#keepTheirs")) {
      pendingConflict = null;
      rosterConflict = "";
      editorDirty = false;
      edDraft = null;
      void loadSharedRoster().then(() => render());
    }
    if (t.closest("#saveMine") && pendingConflict) {
      const pending = pendingConflict;
      pendingConflict = null;
      if (pending.undoId) {
        const name = editorName();
        void postRoster("/api/roster/undo", { id: pending.undoId, name, version: pending.version }).then((result) => {
          if (result.status === 409) {
            pendingConflict = { ...pending, version: Number(result.body.version || 0), current: (result.body.current as Tail | Base) || null, record: (result.body.restore as Tail | Base) || pending.record };
            showEdErr("Someone else changed this. Choose Keep theirs or Undo anyway.");
            render();
            return;
          }
          if (result.status !== 200 || result.body.ok !== true) {
            showEdErr("Not saved. " + String(result.body.error || "Undo failed."));
            return;
          }
          applySavedRoster(result.body);
          reloadOpenEditor();
          edToast("Saved for everyone.");
          void paintRosterLog(true);
          render();
        });
        return;
      }
      if (pending.remove) {
        const name = editorName();
        void postRoster("/api/roster/remove", { kind: pending.kind, key: pending.key, version: pending.version, name }).then((result) => {
          if (result.status === 409) {
            pendingConflict = { ...pending, version: Number(result.body.version || 0), current: (result.body.current as Tail | Base) || null };
            showEdErr("Someone else changed this. Choose Keep theirs or Save mine anyway.");
            render();
            return;
          }
          if (result.status !== 200 || result.body.ok !== true) {
            showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
            return;
          }
          applySavedRoster(result.body);
          edKey = null;
          edDraft = null;
          edToast("Saved for everyone.");
          void paintRosterLog(true);
          render();
        });
        return;
      }
      edKind = pending.kind;
      edKey = pending.key;
      edDraft = structuredClone(pending.record);
      openVersion = pending.version;
      void saveEditor(pending.version);
    }
    if (t.closest("[data-undo]")) {
      const id = (t.closest("[data-undo]") as HTMLElement).dataset.undo;
      const name = editorName();
      if (!id || !name) {
        showEdErr("Type your name before the first save.");
        return;
      }
      void postRoster("/api/roster/undo", { id, name }).then((result) => {
        if (result.body.groupConflict) {
          groupUndo = { id, changed: result.body.changed as string[], rest: Number(result.body.rest) };
          render();
          return;
        }
        if (result.status === 409 && result.body.conflict) {
          const kind = result.body.kind === "base" ? "base" : "fleet";
          pendingConflict = {
            kind,
            key: String(result.body.key || ""),
            record: (result.body.restore as Tail | Base) || (kind === "base" ? blankBase() : blankTail()),
            version: Number(result.body.version || 0),
            current: (result.body.current as Tail | Base) || null,
            undoId: id,
          };
          showEdErr("Someone else changed this. Choose Keep theirs or Undo anyway.");
          render();
          return;
        }
        if (result.status !== 200 || result.body.ok !== true) {
          showEdErr("Not saved. " + String(result.body.error || "Undo failed."));
          return;
        }
        applySavedRoster(result.body);
        reloadOpenEditor();
        edToast("Saved for everyone.");
        void paintRosterLog(true);
        render();
      });
    }
    if (t.closest("#edRemove")) {
      const label = edKind === "fleet" ? edKey : edKey;
      if (!label) return;
      const words = edKind === "fleet"
        ? `This takes ${label} off the map and lists for everyone. Its leg history stays. You can bring it back with Undo in Recent changes.`
        : `This takes ${label} off the map and lists for everyone. You can bring it back with Undo in Recent changes.`;
      if (!window.confirm(words)) return;
      const name = editorName();
      if (!name) {
        showEdErr("Type your name before the first save.");
        return;
      }
      void postRoster("/api/roster/remove", { kind: edKind === "base" ? "base" : "fleet", key: label, version: openVersion, name }).then((result) => {
        if (result.status === 409) {
          pendingConflict = { kind: edKind === "fleet" ? "fleet" : "base", key: label, record: (edDraft || (edKind === "fleet" ? blankTail() : blankBase())) as Tail | Base, version: Number(result.body.version || 0), current: (result.body.current as Tail | Base) || null, remove: true };
          showEdErr("Someone else changed this. Choose Keep theirs or Save mine anyway.");
          render();
          return;
        }
        if (result.status !== 200 || result.body.ok !== true) {
          showEdErr("Not saved. " + String(result.body.error || "The server did not save it."));
          return;
        }
        applySavedRoster(result.body);
        edKey = null;
        edNew = false;
        edDraft = null;
        edToast("Saved for everyone.");
        void paintRosterLog(true);
        render();
      });
    }
  });
  $("refreshBtn").onclick = () => refresh();
  $("fleetKind").onclick = (e) => {
    if ((e.target as HTMLElement).closest("[data-recon]")) {
      showRecon = !showRecon;
      try {
        localStorage.setItem(RECON_KEY, showRecon ? "1" : "0");
      } catch {
        /* this visit only */
      }
      render();
      return;
    }
    const btn = (e.target as HTMLElement).closest("[data-ff]") as HTMLElement | null;
    if (!btn || !btn.dataset.ff) return;
    setFleetFilter(btn.dataset.ff as FleetFilter);
  };
  const onListClick = (e: Event) => {
    const leadAll = (e.target as HTMLElement).closest("[data-leadall]") as HTMLElement | null;
    if (leadAll?.dataset.leadall) {
      const key = leadAll.dataset.leadall;
      if (leadListOpen.has(key)) leadListOpen.delete(key);
      else leadListOpen.add(key);
      render();
      return;
    }
    const supAll = (e.target as HTMLElement).closest("[data-supall]") as HTMLElement | null;
    if (supAll?.dataset.supall) {
      const key = supAll.dataset.supall;
      if (supervisionListOpen.has(key)) supervisionListOpen.delete(key);
      else supervisionListOpen.add(key);
      render();
      return;
    }
    const plus = (e.target as HTMLElement).closest("[data-tacplus]") as HTMLElement | null;
    if (plus && mode === "tac") {
      const code = plus.dataset.tacplus || "";
      if (tacExpanded.has(code)) tacExpanded.delete(code);
      else tacExpanded.add(code);
      render();
      const btn = document.querySelector(`[data-tacplus="${CSS.escape(code)}"]`) as HTMLElement | null;
      if (btn) btn.focus({ preventScroll: true });
      return;
    }
    const find = (e.target as HTMLElement).closest("[data-tacfind]") as HTMLElement | null;
    if (find) {
      const st = fleetStates().find((s) => s.fl.id === find.dataset.tacfind);
      if (st?.a && st.a.lat != null && st.a.lon != null && map) {
        selHex = st.fl.h;
        selBase = null;
        render();
        map.setView([st.a.lat, st.a.lon], 6, { animate: false });
        $("mapEl").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }
    const baseBtn = (e.target as HTMLElement).closest("[data-tacbase]") as HTMLElement | null;
    if (baseBtn && mode === "tac") {
      selBase = baseBtn.dataset.tacbase || null;
      selHex = null;
      const b = B.find((x) => x.c === selBase);
      if (b && mapReady && map && Number.isFinite(b.la) && Number.isFinite(b.lo)) {
        map.setView([b.la, b.lo], Math.max(map.getZoom(), 7), { animate: false });
      }
      render();
      $("deckPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    const t = (e.target as HTMLElement).closest("[data-ete]") as HTMLElement | null;
    if (t) {
      const c = t.dataset.ete as string;
      if (eteOpen.has(c)) eteOpen.delete(c);
      else eteOpen.add(c);
      render();
      const btn = document.querySelector(`[data-ete="${c}"]`) as HTMLElement | null;
      if (btn) btn.focus({ preventScroll: true });
      return;
    }
    const p = (e.target as HTMLElement).closest("[data-eteprof]") as HTMLElement | null;
    if (p && p.dataset.eteprof !== eteProfile) {
      eteProfile = p.dataset.eteprof as "fire" | "repo";
      render();
      return;
    }
    const row = (e.target as HTMLElement).closest("[data-base]") as HTMLElement | null;
    if (row && row.dataset.base) {
      selBase = row.dataset.base;
      selHex = null;
      render();
      $("deckPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };
  $("list").addEventListener("click", onListClick);
  $("tacList").addEventListener("click", onListClick);
  $("go").onclick = () => {
    const p = parsePos(($("pos") as HTMLInputElement).value);
    if (!p) {
      ($("pos") as HTMLInputElement).style.borderColor = "var(--fire)";
      return;
    }
    ($("pos") as HTMLInputElement).style.borderColor = "var(--line)";
    fire = p;
    fireName = null;
    fireRef = null;
    render();
    if (mapReady && map) map.setView(fire, 7);
  };
  $("pos").addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter") $("go").click();
  });
  for (const [id, value] of CLASS_BUTTONS) {
    $(id).onclick = () => {
      cls = value;
      paintClassButtons();
      render();
    };
  }
  function chip(id: string, fn: (on: boolean) => void) {
    const el = $(id);
    el.onclick = () => {
      const on = el.classList.toggle("on");
      el.setAttribute("aria-pressed", String(on));
      fn(on);
      render();
    };
  }
  chip("cHL", (v) => (reqHL = v));
  chip("cFL", (v) => (reqFL = v));
  chip("cM", (v) => (reqM = v));
  $("copyRank").onclick = () => {
    if (!fire || !lastRanked.length) {
      toast("Set a fire position first.");
      return;
    }
    copyText(
      rankingBriefing({ fire, fireName, cls, reqHL, reqFL, reqM, results: lastRanked, lowLight: briefingLight() }),
      "Ranking copied — paste into chat. Not a resource order.",
    );
  };
  $("copyLink").onclick = () => {
    const url = location.origin + location.pathname + (location.search || "");
    copyText(url, "Link copied — coworker opens the same fire and filters.");
  };
  $("tacScopes").addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("[data-tacscope]") as HTMLElement | null;
    if (!btn?.dataset.tacscope || btn.dataset.tacscope === tacScope) return;
    tacScope = btn.dataset.tacscope;
    setTacChips();
    render();
  });
  $("copyTac").onclick = () => {
    const rows = tacRows();
    const built = buildTacReport(tacScope, rows.bases, rows.ships);
    const asOf = lastUpdate ? localClock(lastUpdate) : null;
    copyText(
      formatTacReport(built, new Date(), asOf),
      "Tac report copied — paste into a spreadsheet. Not a resource order.",
    );
  };
  $("copyTacLink").onclick = () => {
    const url = location.origin + location.pathname + (location.search || "");
    copyText(url, "Link copied — coworker opens this Tac Report.");
  };
  $("tacRefresh").onclick = () => refresh();
  window.addEventListener("online", () => {
    if (mode !== "editor" && mode !== "tac") refresh();
  });
  let mapResizeTimer = 0;
  window.addEventListener("resize", () => {
    window.clearTimeout(mapResizeTimer);
    mapResizeTimer = window.setTimeout(() => {
      if (map && document.body.dataset.mode !== "editor") {
        if (mapFullOn && !mapFullLeaving) redrawMapFull();
        else map.invalidateSize({ animate: false, pan: false });
      }
    }, 150);
  });
  bindFireSearch();
}

export async function boot() {
  runSelfTest();
  const seenReady = lastSeenLoader.firstLoad();
  await loadSharedRoster();
  applyShare(location.search);
  bind();
  setModeUI();
  if (askEditor) showEditorGate();
  initMap();
  await seenReady;
  render();
  if (mode === "editor") void paintRosterLog(true);
  lastSeenLoader.start();
  startLastSeenPoll();
  window.setInterval(() => void loadSharedRoster(true), 30000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void loadSharedRoster(true);
  });
  if (fire && mapReady && map) map.setView(fire, 7);
  pollFires().then(() => {
    render();
    if (!$("fireHits").hidden) paintFireHits(false);
  });
  if (mode !== "editor") startFleetPoll();
}
