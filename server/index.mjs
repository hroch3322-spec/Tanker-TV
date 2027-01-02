/**
 * ATV server: first-party proxy for ADS-B + NIFC so workers don't depend on
 * public CORS relays, plus Vite (dev) or static dist (prod) on one port.
 */
import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { buildDayItems, rulesVersion, setLegBases, setLegFleet, setLegAssigns } from "./legs.mjs";
import { createRosterStore } from "./roster-store.mjs";
import { hexesForPilotDay, unmatchedNotes, whoOnLeg } from "../src/lib/pilotLegs.mjs";
import { legTrack } from "./leg-track.mjs";
import { fetchGroups, groupLimit } from "./feed-groups.mjs";
import { createFireHistory } from "./fire-history.mjs";
import { prepareTerrain, savedElevations, trimTerrain } from "./terrain.mjs";
import { loadRecorderSettings } from "./recorder.mjs";
import {
  appCookie,
  appPassword,
  clientKey,
  createGuessLimit,
  issueAppSession,
  passwordMatches,
  readCookie,
  safeNext,
  sessionOk,
  signInPage,
  wantsSecure,
} from "./app-lock.mjs";
import { createServer } from "node:http";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { detailFile, faaPageFile, notamIdFromKey, parseTfrXml, tfrPurpose } from "./tfr.mjs";
import {
  fetchAirplanesLive,
  loadAircraftSettings,
  normalizeHexList,
  parseHexQuery,
  redactSecret,
} from "./airplanes-live.mjs";
import { isSettingsRequest, listenHost, viteFsDeny } from "./settings-guard.mjs";
import { createRecorder } from "./recorder.mjs";
import { lastSeenRows } from "./last-seen.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const PORT = Number(process.env.PORT || 43147);

/** Tests can advance this file. Production leaves it unset and uses the real clock. */
let lastTestClock = null;
function nowMs() {
  const file = process.env.ATV_CLOCK_FILE;
  if (!file) return Date.now();
  try {
    // A read during a rewrite can see an empty file, which Number() turns into 0.
    const n = Number(readFileSync(file, "utf8"));
    if (Number.isFinite(n) && n > 0) {
      lastTestClock = n;
      return n;
    }
  } catch {
    // Fall back to the real clock if the test file is missing.
  }
  return lastTestClock ?? Date.now();
}

function editorPass() {
  const fromEnv = process.env.EDITOR_PASS || "";
  if (fromEnv.trim()) return fromEnv.trim();
  try {
    const raw = JSON.parse(readFileSync(process.env.ATV_SETTINGS_FILE || join(ROOT, "server", "local-settings.json"), "utf8"));
    const pass = typeof raw.editorPass === "string" ? raw.editorPass : "";
    if (/[\r\n]/.test(pass)) return "";
    return pass.trim();
  } catch {
    return "";
  }
}

function passMatches(got) {
  const expected = editorPass();
  return !!expected && typeof got === "string" && got.trim().toLowerCase() === expected.toLowerCase();
}
function dataDir() {
  return (process.env.ATV_DATA_DIR || "").trim() || join(ROOT, "data");
}

function shiftDay(day, delta) {
  const [y, m, d] = day.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + delta, 12));
  return utc.toISOString().slice(0, 10);
}

function leadPlaneHex(hex) {
  const snap = rosterStore.snapshot();
  const row = (snap.fleet || []).find((item) => String(item.h || "").toLowerCase() === String(hex || "").toLowerCase());
  if (row) return row.k === "lead" && row.role !== "hlco";
  const ship = (snap.ships && (snap.ships[hex] || Object.values(snap.ships).find((item) => String(item.h || "").toLowerCase() === hex))) || null;
  if (ship && ship.k === "lead") return true;
  return (snap.assigns || []).some((row) => String(row.h || "").toLowerCase() === String(hex || "").toLowerCase());
}

function markLeadLegs(items, hex, day, ctx) {
  const starts = (items || []).filter((item) => item.kind === "leg").map((item) => ({ start: item.start, end: item.end }));
  return (items || []).map((item) => {
    if (item.kind !== "leg") return item;
    const who = whoOnLeg({ hex, startMs: item.start, endMs: item.end, day, assigns: ctx.assigns, spans: ctx.crewSpans, notes: ctx.legNotes, legStarts: starts, pilots: ctx.pilots });
    return { ...item, who: who.words, people: who.people, training: who.training, noteConflict: who.noteConflict, noteWords: who.noteWords };
  });
}

function legCachePath(hex, day) {
  return join(dataDir(), "legs", hex, day + ".json");
}

function realDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [year, month, date] = day.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, date));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === date;
}

function legsForDay(hex, day, today, version, settings) {
  const from = Date.parse(day + "T00:00:00-07:00") - 86400000;
  const to = Date.parse(day + "T00:00:00-07:00") + 2 * 86400000;
  const windowPoints = recorder.readHistory(hex, from, to);
  const earlier = recorder.lastPointBefore(hex, from);
  const points = earlier && !windowPoints.some((point) => point.t === earlier.t) ? [earlier, ...windowPoints] : windowPoints;
  const lastPointT = windowPoints.length ? windowPoints[windowPoints.length - 1].t : 0;
  const pointCount = windowPoints.length;
  const anchorT = earlier ? earlier.t : 0;
  const cache = legCachePath(hex, day);
  if (day !== today && existsSync(cache)) {
    try {
      const saved = JSON.parse(readFileSync(cache, "utf8"));
      if (saved && saved.rulesVersion === version && saved.lastPointT === lastPointT && saved.pointCount === pointCount && saved.anchorT === anchorT && Array.isArray(saved.items)) {
        return summarizeDay(day, saved.items, windowPoints, hex, settings);
      }
    } catch {
      // Damaged saved result is rebuilt.
    }
  }
  const items = buildDayItems(points, settings, hex).filter((item) => item.day === day);
  if (day !== today) {
    try {
      mkdirSync(join(dataDir(), "legs", hex), { recursive: true });
      const tmp = cache + ".tmp";
      writeFileSync(tmp, JSON.stringify({ rulesVersion: version, lastPointT, pointCount, anchorT, items }));
      renameSync(tmp, cache);
    } catch {
      // A full disk still shows the history.
    }
  }
  return summarizeDay(day, items, windowPoints, hex, settings);
}

function summarizeDay(day, items, points, hex, settings) {
  const lastT = points.length ? points[points.length - 1].t : 0;
  const shown = items.map((item) => {
    if (item.kind !== "leg" || !item.open) return item;
    const recent = lastT && nowMs() - lastT < (settings.airborneNowMs || 600000);
    return { ...item, to: recent ? String(item.to || "signal lost").replace("signal lost", "airborne now") : item.to || "signal lost" };
  });
  items = shown;
  const legs = items.filter((item) => item.kind === "leg" || item.kind === "unseen");
  const ground = items.filter((item) => item.kind === "ground");
  const possible = items.filter((item) => item.kind === "possible");
  const minutes = items.filter((item) => item.kind === "leg" && item.countTime).reduce((sum, item) => sum + (item.minutes || 0), 0);
  return {
    day,
    zones: [...new Set(items.map((item) => item.zoneShort).filter(Boolean))],
    items,
    legs: legs.length,
    groundMoves: ground.length,
    possibleMoves: possible.length,
    minutes,
    points: points.length,
    empty: items.length
      ? null
      : !recorder.oldestDay() || day < recorder.oldestDay()
        ? "Not recorded yet"
        : points.some((p) => {
            const t = new Date(p.t).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
            return t === day;
          })
          ? "No movement recorded"
          : "No signal that day",
  };
}

function dropOldLegCache(settings) {
  const root = join(dataDir(), "legs");
  if (!existsSync(root)) return;
  const cutoff = shiftDay(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()), -settings.retainDays);
  for (const hex of readdirSync(root)) {
    const dir = join(root, hex);
    if (!statSync(dir).isDirectory()) continue;
    for (const name of readdirSync(dir)) {
      if (name === "fire") {
        for (const f of readdirSync(join(dir, name))) if (Number(f.split(".")[0]) < Date.parse(cutoff)) rmSync(join(dir, name, f), { force: true });
        continue;
      }
      if (name.slice(0, 10) < cutoff) rmSync(join(dir, name));
    }
  }
}
function suggestFile() {
  return join(dataDir(), "suggestions.jsonl");
}
const SUGGEST_MAX = 2000;
const PROD = process.env.ATV_PROD === "1" || process.env.NODE_ENV === "production";
const appGuesses = createGuessLimit();

function appSignedIn(req) {
  const password = appPassword();
  if (!password) return false;
  return sessionOk(readCookie(req), password, nowMs());
}

function refuseSignedOut(req, res, api) {
  if (api) {
    json(res, 401, { ok: false, error: "Sign in required" });
    return;
  }
  const next = req.url || "/";
  const missing = !appPassword();
  res.writeHead(missing && PROD ? 503 : 401, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(signInPage({ missing, next }));
}
const bundledFleet = JSON.parse(readFileSync(join(ROOT, "src/data/fleet.json"), "utf8"));
const bundledBases = JSON.parse(readFileSync(join(ROOT, "src/data/bases.json"), "utf8"));
const rosterStore = createRosterStore({
  dataDir: (process.env.ATV_DATA_DIR || "").trim() || join(ROOT, "data"),
  fleet: bundledFleet,
  bases: bundledBases,
});
let fleet = rosterStore.snapshot().fleet;
let HEXES = normalizeHexList(fleet.map((f) => f.h));
let BUILTIN_HEXES = new Set(HEXES);
const EXTRA_HEX_MAX = 50;
const TOTAL_HEX_MAX = 400;
const EXTRA_HEX_TTL_MS = 30 * 60 * 1000;
/** Extra hex -> last time an approved editor asked for it. */
const extraAsked = new Map();
/** Bundled roster plus approved extras. Built-in hexes are never dropped. */
let pollHexes = HEXES.slice();


function rebuildPollHexes() {
  pollHexes = normalizeHexList([...HEXES, ...extraAsked.keys()]);
}

function pruneExtras(now) {
  let changed = false;
  for (const [hex, at] of extraAsked) {
    if (now - at > EXTRA_HEX_TTL_MS) {
      extraAsked.delete(hex);
      changed = true;
    }
  }
  if (changed) rebuildPollHexes();
}

/** Accept extras only from an approved editor, and only within the cap. */
function considerExtras(extra, approved, now) {
  pruneExtras(now);
  const wanted = normalizeHexList(extra).filter((hex) => !BUILTIN_HEXES.has(hex));
  if (!wanted.length) return null;
  if (!approved) return { reason: "password", count: wanted.length };
  let capped = 0;
  let changed = false;
  for (const hex of wanted) {
    if (extraAsked.has(hex)) {
      extraAsked.set(hex, now);
      continue;
    }
    if (extraAsked.size >= EXTRA_HEX_MAX || HEXES.length + extraAsked.size >= TOTAL_HEX_MAX) {
      capped += 1;
      continue;
    }
    extraAsked.set(hex, now);
    changed = true;
  }
  if (changed) rebuildPollHexes();
  if (capped) return { reason: "cap", count: capped };
  return null;
}

const WRONG_PASS_LIMIT = 5;
const WRONG_PASS_WINDOW_MS = 60_000;
const EDITOR_SESSION_MS = 12 * 60 * 60 * 1000;
/**
 * Only /api/editor-auth checks the password. The limit is global because a
 * proxy address is not a visitor identity, and forwarded headers can be faked.
 * A signed-in browser uses a session token, so a login lock does not stop it.
 */
const wrongPassword = { times: [], lockedUntil: 0 };
const editorSessions = new Map();

function passwordStamp() {
  return createHash("sha256").update(editorPass()).digest("hex");
}

function passwordLocked() {
  const now = nowMs();
  if (wrongPassword.lockedUntil && now >= wrongPassword.lockedUntil) {
    wrongPassword.lockedUntil = 0;
    wrongPassword.times = [];
  }
  wrongPassword.times = wrongPassword.times.filter((at) => now - at < WRONG_PASS_WINDOW_MS);
  return wrongPassword.lockedUntil > now;
}

/** Returns true only when the password is checked and matches. A lock skips the check. */
function checkEditorPassword(got) {
  if (passwordLocked()) return false;
  if (passMatches(got)) {
    wrongPassword.times = [];
    wrongPassword.lockedUntil = 0;
    return true;
  }
  wrongPassword.times.push(nowMs());
  if (wrongPassword.times.length >= WRONG_PASS_LIMIT) {
    wrongPassword.lockedUntil = nowMs() + WRONG_PASS_WINDOW_MS;
  }
  return false;
}

function issueEditorSession() {
  const token = randomBytes(32).toString("hex");
  editorSessions.set(token, { expires: nowMs() + EDITOR_SESSION_MS, stamp: passwordStamp() });
  return token;
}

function sessionApproved(req) {
  const raw = req.headers["x-editor-token"];
  if (typeof raw !== "string" || !raw.trim()) return false;
  const token = raw.trim();
  const row = editorSessions.get(token);
  if (!row) return false;
  if (row.expires <= nowMs() || row.stamp !== passwordStamp()) {
    editorSessions.delete(token);
    return false;
  }
  return true;
}

/** A bad or expired token is not a password guess and does not block positions. */
function editorApproved(req) {
  return sessionApproved(req);
}

function editorTokenRejected(req) {
  const raw = req.headers["x-editor-token"];
  return typeof raw === "string" && !!raw.trim() && !sessionApproved(req);
}

/** adsb.fi allows about one request a second. adsb.lol's free day is 500 requests, so it is the backup. */
const ADSB_PROVIDERS = [
  process.env.ATV_ADSB_FI || "https://opendata.adsb.fi/api/v2/hex/",
  process.env.ATV_ADSB_LOL || "https://api.adsb.lol/v2/hex/",
];
/** Hard floor between airplanes.live calls. A little over 1 second. */
const AIRPLANES_MIN_GAP_MS = 1200;
let airplanesLastStart = 0;
let airplanesChain = Promise.resolve();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function callAirplanesLive(hexes, settings) {
  const run = airplanesChain.then(async () => {
    // setTimeout can wake a few milliseconds early, so wait until the gap has actually passed.
    while (airplanesLastStart) {
      const wait = AIRPLANES_MIN_GAP_MS - (Date.now() - airplanesLastStart);
      if (wait <= 0) break;
      await sleep(wait);
    }
    airplanesLastStart = Date.now();
    return fetchAirplanesLive(hexes, settings, {
      hexBase: process.env.ATV_AIRPLANES_LIVE_HEX || undefined,
    });
  });
  airplanesChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const TRACE_HOSTS = [
  "https://globe.adsb.lol",
  "https://globe.adsb.fi",
  "https://globe.adsb.one",
];

const FIRE_BASE =
  process.env.ATV_FIRE_BASE ||
  "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/";
const FIRE_SVCS = [
  "WFIGS_Incident_Locations_Current/FeatureServer/0",
  "WFIGS_Incident_Locations/FeatureServer/0",
];
const FIRE_MIN =
  "IrwinID,IncidentName,IncidentSize,PercentContained,POOState,FireDiscoveryDateTime,IncidentTypeCategory";
const FIRE_EXT =
  FIRE_MIN +
  ",UniqueFireIdentifier,IncidentShortDescription,POOCity,POOCounty,GACC,POODispatchCenterID," +
  "POOProtectingAgency,POOProtectingUnit,POOJurisdictionalAgency,POOLandownerKind,FireCause,FireCauseGeneral," +
  "FireBehaviorGeneral,FireMgmtComplexity,IncidentComplexityLevel,IncidentManagementOrganization,TotalIncidentPersonnel," +
  "PercentPerimeterToBeContained,ContainmentDateTime,ControlDateTime,PredominantFuelGroup,PrimaryFuelModel," +
  "EstimatedCostToDate,ICS209ReportDateTime,ModifiedOnDateTime_dt,CpxName,DiscoveryAcres,FireCode,FSJobCode,FSOverrideCode,IsFSAssisted";

const UA = "ATV-Airtanker-Vector/16 (ops awareness tool for airtanker bases)";

const acState = {
  at: 0,
  payload: null,
  source: null,
  lastError: null,
  /** airplanes.live failed and has not succeeded since. */
  liveFailed: false,
  /** Both public feeds failed and neither has succeeded since. */
  publicFailed: false,
};
let aircraftInflight = null;
let airplanesNextTry = 0;
let airplanesSkipUntil = 0;

function airplanesRetryAfterMs(err) {
  const raw = err?.retryAfter;
  if (raw == null || raw === "") return 60_000;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs, 24 * 3600) * 1000;
  const when = Date.parse(raw);
  if (Number.isFinite(when)) return Math.min(Math.max(0, when - nowMs()), 24 * 3600 * 1000);
  return 60_000;
}
const fireState = {
  at: 0,
  payload: null,
  lastError: null,
};

const AC_FRESH_MS = 30_000;
/** Hosts that returned 429 are skipped until this time so a room of tablets does not burn the daily quota. */
const adsbSkipUntil = new Map();
const AC_STALE_MS = 15 * 60_000;
const FIRE_FRESH_MS = 5 * 60_000;
const FIRE_STALE_MS = 45 * 60_000;
const BOUNDS_FRESH_MS = 12 * 60 * 60_000;

/** Fixed NIFC boundary services. The browser never chooses the URL.
 * maxAllowableOffset=0.01 degrees keeps the national outlines (raw GeoJSON is tens of MB). */
const BOUNDS = {
  gacc: {
    service: "DMP_NationalGACCBoundaries_Public",
    fields: "GACCName,GACCAbbreviation",
  },
  dispatch: {
    service: "DMP_National_Dispatch_Boundaries_Public",
    fields: "DispName,DispUnitID,GACCAbbreviation",
  },
};
const boundsState = {
  gacc: { at: 0, payload: null, lastError: null },
  dispatch: { at: 0, payload: null, lastError: null },
};

const TFR_WFS =
  process.env.ATV_TFR_WFS ||
  "https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=TFR:V_TFR_LOC&outputFormat=application/json&maxFeatures=300";
const TFR_LIST = process.env.ATV_TFR_LIST || "https://tfr.faa.gov/tfrapi/exportTfrList";
const TFR_DOWNLOAD = process.env.ATV_TFR_DOWNLOAD || "https://tfr.faa.gov/download/";
const TFR_FRESH_MS = 10 * 60 * 1000;
const tfrState = { at: 0, payload: null, lastError: null, purposes: {} };

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(data);
}

async function fetchTO(url, ms, extraHeaders = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, {
      cache: "no-store",
      signal: ctrl.signal,
      headers: { "User-Agent": UA, Accept: "application/json", ...extraHeaders },
    });
    return r;
  } finally {
    clearTimeout(t);
  }
}

function retryAfterMs(res) {
  const raw = res.headers.get("retry-after");
  if (raw == null || raw === "") return 60_000;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs, 24 * 3600) * 1000;
  const when = Date.parse(raw);
  if (Number.isFinite(when)) return Math.min(Math.max(0, when - Date.now()), 24 * 3600 * 1000);
  return 60_000;
}

function aircraftMeta(settings) {
  const source = acState.source;
  let feedWarning = "";
  if (!settings.configured) feedWarning = "No airplanes.live key is set. Using a backup feed.";
  else if (acState.liveFailed && source && source !== "api.airplanes.live") {
    feedWarning = "airplanes.live is failing. Using a backup feed.";
  }
  const held = acState.payload?.staleHexes?.length;
  if (held) feedWarning = (feedWarning ? feedWarning + " " : "") + `Positions for ${held} aircraft are delayed.`;
  return {
    live: !!settings.configured,
    pollMs: settings.configured ? settings.pollMs : 30_000,
    feed: source,
    feedWarning,
  };
}

function packAircraft(settings, extra) {
  return {
    ok: true,
    stale: false,
    cached: true,
    source: acState.source,
    ageSec: acState.at ? Math.round((nowMs() - acState.at) / 1000) : null,
    ...acState.payload,
    ...aircraftMeta(settings),
    ...extra,
  };
}

function publicAnswerFresh(now) {
  return (
    !!acState.payload &&
    acState.source !== "api.airplanes.live" &&
    !acState.publicFailed &&
    now - acState.at < AC_FRESH_MS
  );
}

function heldAircraft(settings) {
  if (!acState.payload) return null;
  const now = nowMs();
  if (now - acState.at >= AC_STALE_MS) return null;
  const fresh = publicAnswerFresh(now) || (
    !acState.liveFailed &&
    acState.source === "api.airplanes.live" &&
    now - acState.at < settings.pollMs
  );
  return packAircraft(settings, {
    cached: true,
    stale: !fresh,
    lastError: fresh ? undefined : acState.lastError,
  });
}

async function loadAircraft() {
  const settings = loadAircraftSettings();
  const now = nowMs();
  const errors = [];
  const hexes = pollHexes.length ? pollHexes : HEXES;

  if (settings.configured) {
    const liveFresh =
      !acState.liveFailed &&
      acState.source === "api.airplanes.live" &&
      acState.payload &&
      now - acState.at < settings.pollMs;
    if (liveFresh) return packAircraft(settings, { cached: true, stale: false });
    if (now >= airplanesNextTry && now >= airplanesSkipUntil) {
      airplanesNextTry = now + settings.pollMs;
      try {
        const j = await fetchGroups(hexes, groupLimit(), (g) => callAirplanesLive(g, settings), { previous: acState.payload, now: nowMs, maxAgeMs: AC_STALE_MS });
        acState.at = now;
        acState.payload = j;
        acState.source = "api.airplanes.live";
        acState.lastError = j.groupError ? redactSecret(j.groupError, settings.key) : null;
        delete j.groupError;
        acState.liveFailed = false;
        acState.publicFailed = false;
        return packAircraft(settings, { cached: false, ageSec: 0, stale: false });
      } catch (e) {
        acState.liveFailed = true;
        if (e.status === 429) airplanesSkipUntil = nowMs() + airplanesRetryAfterMs(e);
        errors.push(`api.airplanes.live: ${redactSecret(e.name === "AbortError" ? "timeout" : e.message, settings.key)}`);
      }
    } else if (publicAnswerFresh(now)) {
      // airplanes.live can be down while a public answer is still inside its 30-second cache.
      return packAircraft(settings, { cached: true, stale: false });
    }
  }

  if (publicAnswerFresh(now)) {
    return packAircraft(settings, { cached: true, stale: false });
  }

  let publicAttempted = false;
  for (const base of ADSB_PROVIDERS) {
    const host = new URL(base).hostname;
    // Key the wait by the feed address. Two test feeds can share one hostname.
    const skip = adsbSkipUntil.get(base) || 0;
    if (now < skip) {
      errors.push(`${host}: waiting to retry`);
      continue;
    }
    publicAttempted = true;
    try {
      const j = await fetchGroups(pollHexes, groupLimit(), async (g) => {
        const r = await fetchTO(base + g.join(","), 8000);
        if (r.status === 429) {
          const wait = Math.max(AC_FRESH_MS, retryAfterMs(r));
          adsbSkipUntil.set(base, nowMs() + wait);
          throw Object.assign(new Error("HTTP 429"), { status: 429 });
        }
        if (!r.ok) throw new Error("HTTP " + r.status);
        const body = await r.json();
        if (!body || !Array.isArray(body.ac)) throw new Error("bad payload");
        return body;
      }, { wait: () => sleep(AIRPLANES_MIN_GAP_MS), previous: acState.payload, now: nowMs, maxAgeMs: AC_STALE_MS });
      if (j.groupError) errors.push(`${host}: ${j.groupError}`);
      delete j.groupError;
      acState.at = now;
      acState.payload = j;
      acState.source = host;
      acState.lastError = errors.length ? errors.join("; ") : null;
      acState.publicFailed = false;
      return packAircraft(settings, { cached: false, ageSec: 0, stale: false });
    } catch (e) {
      adsbSkipUntil.set(base, nowMs() + AC_FRESH_MS);
      errors.push(`${host}: ${e.name === "AbortError" ? "timeout" : e.message}`);
    }
  }
  if (publicAttempted) acState.publicFailed = true;
  acState.lastError = errors.join("; ");
  const held = heldAircraft(settings);
  if (held) return held;
  return {
    ok: false,
    stale: false,
    ac: [],
    errors,
    lastError: acState.lastError,
    ...aircraftMeta(settings),
  };
}

async function getAircraft() {
  // New hexes are remembered by the caller and wait for the next normal poll.
  if (aircraftInflight) return aircraftInflight;
  aircraftInflight = loadAircraft().finally(() => {
    aircraftInflight = null;
  });
  return aircraftInflight;
}

async function getFires(force) {
  if (!force && fireState.payload && Date.now() - fireState.at < FIRE_FRESH_MS) {
    return {
      ok: true,
      stale: false,
      cached: true,
      ageSec: Math.round((Date.now() - fireState.at) / 1000),
      features: fireState.payload,
    };
  }
  const qf = (f) =>
    "/query?where=IncidentTypeCategory%3D%27WF%27&outFields=" +
    encodeURIComponent(f) +
    "&returnGeometry=true&outSR=4326&resultRecordCount=2000&f=json";
  const errors = [];
  for (const fset of [FIRE_EXT, FIRE_MIN]) {
    for (const s of FIRE_SVCS) {
      try {
        const r = await fetchTO(FIRE_BASE + s + qf(fset), 15000);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const j = await r.json();
        if (!j.features) throw new Error("no features");
        fireState.at = Date.now();
        fireState.payload = j.features;
        fireState.short = fset !== FIRE_EXT;
        fireState.lastError = null;
        return {
          ok: true,
          stale: false,
          cached: false,
          ageSec: 0,
          features: j.features,
        };
      } catch (e) {
        errors.push(`${s}: ${e.name === "AbortError" ? "timeout" : e.message}`);
      }
    }
  }
  fireState.lastError = errors.join("; ");
  if (fireState.payload && Date.now() - fireState.at < FIRE_STALE_MS) {
    return {
      ok: true,
      stale: true,
      cached: true,
      ageSec: Math.round((Date.now() - fireState.at) / 1000),
      lastError: fireState.lastError,
      features: fireState.payload,
    };
  }
  return { ok: false, features: [], errors, lastError: fireState.lastError };
}

async function getBounds(kind) {
  const spec = BOUNDS[kind];
  if (!spec) return { ok: false, features: [], error: "Unknown boundary set." };
  const st = boundsState[kind];
  if (st.payload && Date.now() - st.at < BOUNDS_FRESH_MS) {
    return { ok: true, cached: true, features: st.payload };
  }
  try {
    const features = [];
    let offset = 0;
    for (let page = 0; page < 8; page++) {
      const q =
        "/query?where=1%3D1&outFields=" +
        encodeURIComponent(spec.fields) +
        "&returnGeometry=true&outSR=4326&f=geojson&resultRecordCount=2000" +
        "&maxAllowableOffset=0.01&resultOffset=" +
        offset;
      const r = await fetchTO(FIRE_BASE + spec.service + "/FeatureServer/0" + q, 30000);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (!j || !Array.isArray(j.features)) throw new Error("no features");
      features.push(...j.features);
      const more = j.exceededTransferLimit || j.properties?.exceededTransferLimit;
      if (!more || !j.features.length) break;
      offset += j.features.length;
    }
    if (!features.length) throw new Error("no features");
    st.at = Date.now();
    st.payload = features;
    st.lastError = null;
    return { ok: true, cached: false, features };
  } catch (e) {
    st.lastError = e.name === "AbortError" ? "timeout" : e.message;
    if (st.payload) return { ok: true, stale: true, features: st.payload, lastError: st.lastError };
    return { ok: false, features: [], error: st.lastError };
  }
}

async function mapPool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }
  const workers = Math.min(n, items.length);
  if (workers) await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

function shortReason(text) {
  const clean = String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 400 ? clean.slice(0, 397) + "…" : clean;
}

/** FAA temporary flight restrictions. Shapes from the fixed WFS, details from each NOTAM XML. */
async function getTfrs() {
  if (tfrState.payload && Date.now() - tfrState.at < TFR_FRESH_MS) {
    return { ok: true, cached: true, ...tfrState.payload };
  }
  try {
    const [wfsRes, listRes] = await Promise.all([fetchTO(TFR_WFS, 30000), fetchTO(TFR_LIST, 20000)]);
    if (!wfsRes.ok) throw new Error("HTTP " + wfsRes.status);
    const wfs = await wfsRes.json();
    if (!wfs || !Array.isArray(wfs.features)) throw new Error("no features");
    const listById = new Map();
    if (listRes.ok) {
      const list = await listRes.json();
      if (Array.isArray(list)) {
        for (const row of list) {
          if (row && typeof row.notam_id === "string") listById.set(row.notam_id, row);
        }
      }
    }
    const ids = new Set();
    for (const f of wfs.features) {
      const id = notamIdFromKey(f?.properties?.NOTAM_KEY);
      if (id) ids.add(id);
    }
    for (const id of listById.keys()) ids.add(id);
    const details = new Map();
    const purposes = {};
    await mapPool([...ids], 8, async (id) => {
      const file = detailFile(id);
      if (!file) return;
      try {
        const r = await fetchTO(TFR_DOWNLOAD + file, 15000);
        if (!r.ok) return;
        const xml = await r.text();
        details.set(id, parseTfrXml(xml));
        const purpose = tfrPurpose(xml);
        if (purpose) purposes[id] = purpose;
      } catch {
        /* This NOTAM still draws from the published shape. */
      }
    });
    const shaped = new Set();
    const features = [];
    for (const f of wfs.features) {
      if (!f || !f.geometry) continue;
      const id = notamIdFromKey(f.properties?.NOTAM_KEY);
      if (id) shaped.add(id);
      const meta = listById.get(id) || {};
      const det = details.get(id) || {};
      const page = faaPageFile(id);
      features.push({
        type: "Feature",
        geometry: f.geometry,
        properties: {
          notam: id,
          type: meta.type || f.properties?.LEGAL || "",
          authority: det.authority || "",
          location: det.location || "",
          state: det.state || f.properties?.STATE || meta.state || "",
          begin: det.begin || "",
          end: det.end || "",
          artcc: det.artcc || f.properties?.CNS_LOCATION_ID || meta.facility || "",
          reason: shortReason(meta.description || det.localName || f.properties?.TITLE || ""),
          areas: Array.isArray(det.areas) ? det.areas : [],
          faa: page ? "https://tfr.faa.gov/save_pages/" + page : "",
        },
      });
    }
    let unshaped = 0;
    for (const id of listById.keys()) if (!shaped.has(id)) unshaped++;
    const payload = { features, unshaped };
    tfrState.at = Date.now();
    tfrState.payload = payload;
    tfrState.purposes = purposes;
    tfrState.lastError = null;
    return { ok: true, cached: false, ...payload };
  } catch (e) {
    tfrState.lastError = e.name === "AbortError" ? "timeout" : e.message;
    if (tfrState.payload) return { ok: true, stale: true, ...tfrState.payload, lastError: tfrState.lastError };
    return { ok: false, features: [], unshaped: 0, error: tfrState.lastError };
  }
}

function utcDay(off) {
  const d = new Date(Date.now() - off * 86400000);
  return {
    y: d.getUTCFullYear(),
    m: String(d.getUTCMonth() + 1).padStart(2, "0"),
    dd: String(d.getUTCDate()).padStart(2, "0"),
  };
}

function traceURL(host, hex, off, recent) {
  const s2 = hex.slice(-2);
  const file = recent ? `trace_recent_${hex}.json` : `trace_full_${hex}.json`;
  if (off === 0) return `${host}/data/traces/${s2}/${file}`;
  const d = utcDay(off);
  return `${host}/globe_history/${d.y}/${d.m}/${d.dd}/traces/${s2}/trace_full_${hex}.json`;
}

async function getTrace(hex, off) {
  const attempts = [];
  for (const host of TRACE_HOSTS) {
    attempts.push(traceURL(host, hex, off, false));
    if (off === 0) attempts.push(traceURL(host, hex, 0, true));
  }
  const errors = [];
  for (const url of attempts) {
    try {
      const r = await fetchTO(url, 12000);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (!j || !Array.isArray(j.trace)) throw new Error("bad payload");
      return { ok: true, host: new URL(url).hostname, ...j };
    } catch (e) {
      errors.push(`${url}: ${e.name === "AbortError" ? "timeout" : e.message}`);
    }
  }
  return { ok: false, errors };
}

async function fetchJson(url, ms) {
  const r = await fetchTO(url, ms);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

const recorder = createRecorder({
  dataDir: (process.env.ATV_DATA_DIR || "").trim() || join(ROOT, "data"),
  nowMs,
  fetchJson,
  getAircraft,
  getFires: async (force) => ({ ...(await getFires(force)), shortFields: !!fireState.short }),
  getTfrs: async () => ({ ...(await getTfrs()), purposes: tfrState.purposes }),
  rosterHexes: HEXES,
  pollMsOf: () => {
    const settings = loadAircraftSettings();
    return settings.configured ? settings.pollMs : 30_000;
  },
  perimeterUrl:
    process.env.ATV_PERIMETER_URL ||
    FIRE_BASE + "WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query",
});

const fireHistory = createFireHistory({ recorder, dataDir: dataDir(), settings: loadRecorderSettings(), nowMs });
const savedElevation = savedElevations(dataDir(), 50);

function lastSeenNow(fleetRows = rosterStore.snapshot().fleet, bases = rosterStore.snapshot().bases) {
  return lastSeenRows(fleetRows, bases, recorder.lastPoints(), recorder.settings, nowMs(), {
    slowRuns: recorder.slowRuns(),
    elevationAt: savedElevation,
  });
}

/** Read saved terrain heights one aircraft at a time, ahead of the first request. */
function warmLastSeen() {
  const snap = rosterStore.snapshot();
  let i = 0;
  const step = () => {
    if (i >= snap.fleet.length) return;
    try {
      lastSeenNow([snap.fleet[i++]], snap.bases);
    } catch {
      // The request path still answers.
    }
    setImmediate(step);
  };
  setImmediate(step);
}

function applyRosterRuntime(history) {
  const snap = rosterStore.snapshot();
  fleet = snap.fleet;
  HEXES = normalizeHexList(fleet.map((f) => f.h));
  BUILTIN_HEXES = new Set(HEXES);
  rebuildPollHexes();
  recorder.setRosterHexes(HEXES);
  setLegBases(snap.bases);
  setLegFleet(snap.fleet);
  setLegAssigns(snap.assigns);
  if (history) {
    const root = join(dataDir(), "legs");
    if (existsSync(root)) rmSync(root, { recursive: true, force: true });
  }
}

function health() {
  const rosterWarning = rosterStore.warning();
  return {
    ok: true,
    rosterWarning: rosterWarning || undefined,
    version: "16.0.0",
    fleet: pollHexes.length,
    aircraft: {
      ok: !!acState.payload,
      source: acState.source,
      ageSec: acState.at ? Math.round((Date.now() - acState.at) / 1000) : null,
      count: acState.payload?.ac?.length ?? 0,
      lastError: acState.lastError,
    },
    fires: {
      ok: !!fireState.payload,
      ageSec: fireState.at ? Math.round((Date.now() - fireState.at) / 1000) : null,
      count: fireState.payload?.length ?? 0,
      lastError: fireState.lastError,
    },
    recorder: recorder.health(),
  };
}

function normReg(raw) {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return "";
  const n = s.startsWith("N") ? s : "N" + s;
  if (!/^N[1-9][0-9A-Z]{0,4}$/.test(n)) return "";
  return n;
}

function faaField(html, label) {
  const plain = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
  const lines = plain.split("\n").map((s) => s.trim()).filter(Boolean);
  const i = lines.findIndex((l) => l.toLowerCase() === label.toLowerCase());
  return i >= 0 ? lines[i + 1] : "";
}

/** adsbdb's aircraft file 404s for some valid N-numbers. The FAA page still has the type. */
async function faaReg(reg) {
  const r = await fetchTO(
    "https://registry.faa.gov/AircraftInquiry/Search/NNumberResult?nNumberTxt=" + encodeURIComponent(reg.slice(1)),
    8000,
    { Accept: "text/html" },
  );
  if (!r.ok) return null;
  const html = await r.text();
  if (/reserved\/multiple records/i.test(html)) return { reserved: true };
  const manufacturer = faaField(html, "Manufacturer Name");
  const model = faaField(html, "Model");
  const hex = faaField(html, "Mode S Code (Base 16 / Hex)").toLowerCase();
  if (!manufacturer || !model) return null;
  return { manufacturer, model, hex };
}

async function getReg(raw) {
  const reg = normReg(raw);
  if (!reg) return { ok: false, error: "Enter an N-number." };
  let adsbErr = "";
  try {
    const r = await fetchTO("https://api.adsbdb.com/v0/aircraft/" + encodeURIComponent(reg), 8000);
    if (r.ok) {
      const j = await r.json();
      const a = j && j.response && j.response.aircraft;
      if (a && a.registration) {
        return {
          ok: true,
          registration: reg,
          manufacturer: a.manufacturer || "",
          model: a.type || "",
          icao: a.icao_type || "",
          hex: String(a.mode_s || "").toLowerCase(),
        };
      }
    } else if (r.status !== 404) {
      adsbErr = "Registry lookup failed.";
    }
  } catch {
    adsbErr = "Registry lookup failed.";
  }
  try {
    const faa = await faaReg(reg);
    if (faa && faa.reserved) return { ok: false, error: reg + " is reserved and has no aircraft type on file." };
    if (faa && faa.model) {
      return {
        ok: true,
        registration: reg,
        manufacturer: faa.manufacturer,
        model: faa.model,
        icao: "",
        hex: faa.hex || "",
      };
    }
  } catch {
    return { ok: false, error: adsbErr || "Registry lookup failed." };
  }
  if (adsbErr) return { ok: false, error: adsbErr };
  return { ok: false, error: "No aircraft registered as " + reg + "." };
}

function readRosterBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > limit) {
        reject(new Error("too large"));
        if (limit === 256 * 1024 || n > 8 * 1024 * 1024) req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > 12000) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function cleanSuggest(s) {
  return String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUGGEST_MAX);
}

async function postSuggest(req, res) {
  let raw;
  try {
    raw = await readBody(req);
  } catch {
    json(res, 400, { ok: false, error: "That note is too long." });
    return;
  }
  let j;
  try {
    j = JSON.parse(raw);
  } catch {
    json(res, 400, { ok: false, error: "Could not read that note." });
    return;
  }
  const kind = j.kind === "add" ? "add" : j.kind === "broken" ? "broken" : "";
  const note = cleanSuggest(j.note);
  const how = cleanSuggest(j.how);
  const where = cleanSuggest(j.where);
  if (!kind || !note || (kind === "broken" && !how) || (kind === "add" && !where)) {
    json(res, 400, {
      ok: false,
      error:
        kind === "add"
          ? "Say what you want added, and where you expected to find it."
          : "Say exactly what is broken, and how you found it.",
    });
    return;
  }
  mkdirSync(dataDir(), { recursive: true });
  const row = {
    at: new Date().toISOString(),
    kind,
    note,
    how: kind === "broken" ? how : "",
    where: kind === "add" ? where : "",
  };
  appendFileSync(suggestFile(), JSON.stringify(row) + "\n");
  json(res, 200, { ok: true });
}

async function postAppAuth(req, res) {
  const password = appPassword();
  const nextRaw = req.headers["content-type"] || "";
  let passwordGot = "";
  let next = "/";
  let wantsHtml = String(nextRaw).includes("application/x-www-form-urlencoded");
  try {
    const raw = await readBody(req);
    if (wantsHtml) {
      const form = new URLSearchParams(raw);
      passwordGot = form.get("password") || "";
      next = form.get("next") || "/";
    } else {
      const body = JSON.parse(raw || "{}");
      passwordGot = typeof body.password === "string" ? body.password : "";
      next = typeof body.next === "string" ? body.next : "/";
    }
  } catch {
    passwordGot = "";
  }
  next = safeNext(next);
  if (!password) {
    if (wantsHtml) {
      res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(signInPage({ missing: true, next }));
      return;
    }
    json(res, 503, { ok: false, error: "The app password isn't set up." });
    return;
  }
  const key = clientKey(req, PROD);
  if (appGuesses.blocked(key, nowMs())) {
    if (wantsHtml) {
      res.writeHead(429, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(signInPage({ missing: false, error: "Too many wrong passwords. Try again later.", next }));
      return;
    }
    json(res, 429, { ok: false, error: "Too many wrong passwords. Try again later." });
    return;
  }
  const matched = passwordMatches(passwordGot, password);
  if (appGuesses.slowed(nowMs())) {
    const slot = appGuesses.beginWait();
    if (!slot && !matched) {
      appGuesses.fail(key, nowMs());
      if (wantsHtml) {
        res.writeHead(429, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(signInPage({ missing: false, error: "Too many sign-in attempts. Try again later.", next }));
        return;
      }
      json(res, 429, { ok: false, error: "Too many sign-in attempts. Try again later." });
      return;
    }
    try {
      await new Promise((resolve) => setTimeout(resolve, appGuesses.slowMs));
    } finally {
      if (slot) appGuesses.endWait();
    }
  }
  if (!matched) {
    appGuesses.fail(key, nowMs());
    if (wantsHtml) {
      res.writeHead(401, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(signInPage({ missing: false, error: "That password is not right.", next }));
      return;
    }
    json(res, 401, { ok: false, error: "That password is not right." });
    return;
  }
  appGuesses.clear(key);
  const token = issueAppSession(password, nowMs());
  const cookie = appCookie(token, { secure: wantsSecure(req, PROD) });
  if (wantsHtml) {
    res.writeHead(303, { Location: next, "Set-Cookie": cookie, "Cache-Control": "no-store" });
    res.end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Set-Cookie": cookie,
  });
  res.end(JSON.stringify({ ok: true }));
}

async function postEditorAuth(req, res) {
  if (!editorPass()) {
    json(res, 503, { ok: false, error: "The editor password is not set on this server." });
    return;
  }
  let raw;
  try {
    raw = await readBody(req);
  } catch {
    json(res, 400, { ok: false, error: "That password is not right." });
    return;
  }
  let j;
  try {
    j = JSON.parse(raw);
  } catch {
    json(res, 400, { ok: false, error: "That password is not right." });
    return;
  }
  if (passwordLocked()) {
    json(res, 429, { ok: false, error: "Too many wrong passwords. Try again in a minute." });
    return;
  }
  if (!checkEditorPassword(j.password)) {
    json(res, 401, { ok: false, error: "That password is not right." });
    return;
  }
  json(res, 200, { ok: true, token: issueEditorSession() });
}

function listSuggest(req, res) {
  if (!editorPass()) {
    json(res, 503, { ok: false, error: "The editor password is not set on this server." });
    return;
  }
  if (!sessionApproved(req)) {
    json(res, 401, { ok: false, error: "Editor locked, sign in again" });
    return;
  }
  if (!existsSync(suggestFile())) {
    json(res, 200, { ok: true, notes: [] });
    return;
  }
  const notes = readFileSync(suggestFile(), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  json(res, 200, { ok: true, notes });
}

async function handleApi(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  const force = url.searchParams.get("force") === "1";

  if (path === "/api/health") {
    const warning = rosterStore.warning();
    json(res, 200, appSignedIn(req) ? health() : warning ? { ok: true, rosterWarning: warning } : { ok: true });
    return true;
  }
  if (path === "/api/app-auth" && req.method === "POST") {
    await postAppAuth(req, res);
    return true;
  }
  if (path === "/api/app-logout" && req.method === "POST") {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": appCookie("", { secure: wantsSecure(req, PROD), clear: true }),
    });
    res.end(JSON.stringify({ ok: true }));
    return true;
  }
  if (!appSignedIn(req)) {
    refuseSignedOut(req, res, true);
    return true;
  }
  if (path === "/api/roster" && req.method === "GET") {
    const day = url.searchParams.get("day") || "";
    const zones = {};
    try {
      for (const row of lastSeenNow()) {
        const hex = String(row.hex || row.h || "").toLowerCase();
        if (hex && row.zone) zones[hex] = row.zone;
      }
    } catch {
      // The roster still opens if last-seen is not ready.
    }
    const snap = rosterStore.snapshot({ day, zones });
    const revRaw = url.searchParams.get("rev");
    const rev = Number(revRaw);
    const seen = url.searchParams.get("seen") || "";
    if (revRaw != null && revRaw !== "" && Number.isFinite(rev) && rev === snap.rev && seen && seen === snap.daySig) {
      json(res, 200, { ok: true, unchanged: true, rev: snap.rev, daySig: snap.daySig, warning: snap.warning || undefined, saving: snap.saving });
      return true;
    }
    json(res, 200, { ok: true, rev: snap.rev, daySig: snap.daySig, fleet: snap.fleet, bases: snap.bases, versions: snap.versions, assigns: snap.assigns, pilots: snap.pilots, ships: snap.ships, pilotsPlanesMoved: snap.pilotsPlanesMoved, warning: snap.warning || undefined, saving: snap.saving });
    return true;
  }
  if (path === "/api/plane" && req.method === "GET") {
    if (!sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    const page = rosterStore.planePage(url.searchParams.get("id") || "");
    if (!page) {
      json(res, 404, { ok: false, error: "That leadplane is not on this page." });
      return true;
    }
    json(res, 200, { ok: true, ...page });
    return true;
  }
  if (path === "/api/roster/plane" && req.method === "POST") {
    if (!sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    let raw = "";
    try {
      raw = await readRosterBody(req);
    } catch {
      json(res, 413, { ok: false, error: "That save is too large." });
      return true;
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      json(res, 400, { ok: false, error: "The save was not valid." });
      return true;
    }
    const result = await rosterStore.savePlane({ ...(body || {}), fromHttp: true });
    json(res, result.status, result.body);
    if (result.tracking) applyRosterRuntime(result.history);
    return true;
  }
  if (path === "/api/lead" && req.method === "GET") {
    if (!sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    const id = url.searchParams.get("id") || "";
    const day = url.searchParams.get("day") || "";
    let place = "";
    try {
      const seen = lastSeenNow().find((row) => row.id === id);
      place = seen && (seen.code || seen.place) ? String(seen.code || seen.place) : "";
    } catch {
      place = "";
    }
    const page = rosterStore.leadPage(id, { day, place });
    if (!page) {
      json(res, 404, { ok: false, error: "That Lead is not on this page." });
      return true;
    }
    json(res, 200, { ok: true, ...page });
    return true;
  }
  if ((path === "/api/roster/lead" || path === "/api/roster/lead-days") && req.method === "POST") {
    if (!sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    let raw = "";
    try {
      raw = await readRosterBody(req);
    } catch {
      json(res, 413, { ok: false, error: "That save is too large." });
      return true;
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      json(res, 400, { ok: false, error: "The save was not valid." });
      return true;
    }
    const payload = { ...(body || {}), fromHttp: true };
    const result = path.endsWith("/lead-days") ? await rosterStore.saveLeadDays(payload) : await rosterStore.saveLead(payload);
    json(res, result.status, result.body);
    return true;
  }
  if (path === "/api/roster/log" && req.method === "GET") {
    if (!sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    const page = rosterStore.logPage(Number(url.searchParams.get("offset") || 0), Number(url.searchParams.get("limit") || 50));
    json(res, 200, { ok: true, ...page });
    return true;
  }
  if (path === "/api/crews" && req.method === "GET") {
    const snap = rosterStore.snapshot();
    json(res, 200, { ok: true, rev: snap.rev, fleet: snap.fleet.map((row) => ({ id: row.id, q: row.q, onboard: row.onboard, crewEntered: row.crewEntered, ms: row.ms })), assigns: snap.assigns });
    return true;
  }
  if ((path === "/api/roster/save" || path === "/api/roster/import" || path === "/api/roster/import-preview" || path === "/api/roster/remove" || path === "/api/roster/undo" || path === "/api/roster/restore" || path === "/api/roster/import-crews" || path === "/api/roster/import-crews-preview") && req.method === "POST") {
    const looking = path.endsWith("/import-crews-preview");
    if (!looking && !sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    if (looking && !sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    let raw = "";
    try {
      // Room for the wrapper around a 1 MB import file.
      raw = await readRosterBody(req, path.startsWith("/api/roster/import") ? 1024 * 1024 + 64 * 1024 : undefined);
    } catch {
      json(res, 413, { ok: false, error: path.startsWith("/api/roster/import") ? "That file is over 1 MB." : "That save is too large." });
      return true;
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      json(res, 400, { ok: false, error: "The save was not valid." });
      return true;
    }
    if (!body || typeof body !== "object") body = {};
    body = { ...body, fromHttp: true };
    const result = path.endsWith("/import-crews-preview")
      ? rosterStore.previewCrews(body)
        : path.endsWith("/import-crews")
        ? await rosterStore.importCrews(body)
          : path.endsWith("/import-preview")
                ? rosterStore.previewImport(body)
                : path.endsWith("/import")
                  ? await rosterStore.importBases(body)
                  : path.endsWith("/undo")
                    ? await rosterStore.undo(body)
                    : path.endsWith("/remove")
                      ? await rosterStore.remove(body)
                      : path.endsWith("/restore")
                        ? await rosterStore.restore(body)
                        : await rosterStore.save(body);
    if (result.status === 200 && !path.endsWith("/import-preview")) applyRosterRuntime(result.history);
    json(res, result.status, result.body);
    return true;
  }
  if (path === "/api/aircraft") {
    const extra = parseHexQuery(url.searchParams.get("hexes"));
    // force=1 is ignored for aircraft. It must not skip the poll wait or the public-feed cache.
    const rejected = considerExtras(extra, editorApproved(req), nowMs());
    const body = { ...(await getAircraft()) };
    if (rejected) {
      body.untrackedReason = rejected.reason;
      body.untrackedCount = rejected.count;
    }
    if (editorTokenRejected(req)) body.editorLocked = true;
    json(res, body.ok || body.stale ? 200 : 502, body);
    return true;
  }
  if (path === "/api/fires") {
    const body = await getFires(force);
    json(res, body.ok ? 200 : 502, body);
    return true;
  }
  if (path === "/api/bounds/gacc" || path === "/api/bounds/dispatch") {
    const kind = path.endsWith("/dispatch") ? "dispatch" : "gacc";
    const body = await getBounds(kind);
    json(res, body.ok ? 200 : 502, body);
    return true;
  }
  if (path === "/api/tfrs") {
    const body = await getTfrs();
    json(res, body.ok ? 200 : 502, body);
    return true;
  }
  if (path === "/api/reg") {
    const body = await getReg(url.searchParams.get("n") || "");
    json(res, body.ok ? 200 : body.error === "Enter an N-number." ? 400 : 502, body);
    return true;
  }
  if (path === "/api/editor-auth" && req.method === "POST") {
    await postEditorAuth(req, res);
    return true;
  }
  if (path === "/api/suggest" && req.method === "POST") {
    await postSuggest(req, res);
    return true;
  }
  if (path === "/api/suggest" && req.method === "GET") {
    listSuggest(req, res);
    return true;
  }
  if (path === "/api/history") {
    if (!appSignedIn(req)) {
      json(res, 401, { ok: false, error: "Sign in required" });
      return true;
    }
    const hex = (url.searchParams.get("hex") || "").toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(hex)) {
      json(res, 400, { ok: false, error: "Enter a 6-character aircraft hex." });
      return true;
    }
    const fromRaw = url.searchParams.get("from");
    const toRaw = url.searchParams.get("to");
    const parseWhen = (raw) => {
      if (raw == null || raw === "") return null;
      const ms = Number.isFinite(Number(raw)) ? Number(raw) : Date.parse(raw);
      return Number.isFinite(ms) ? ms : NaN;
    };
    const fromMs = parseWhen(fromRaw);
    const toMs = parseWhen(toRaw);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      json(res, 400, { ok: false, error: "Enter a real start and end time." });
      return true;
    }
    if (fromMs == null || toMs == null) {
      json(res, 400, { ok: false, error: "Enter a start time and an end time." });
      return true;
    }
    if (fromMs > toMs) {
      json(res, 400, { ok: false, error: "The start time is after the end time." });
      return true;
    }
    const maxMs = recorder.displayLimits().historyMaxDays * 24 * 3600 * 1000;
    if (toMs - fromMs > maxMs) {
      json(res, 400, { ok: false, error: "Ask for 4 days or less." });
      return true;
    }
    const points = recorder.readHistory(hex, fromMs, toMs);
    const body = {
      ok: true,
      hex,
      from: fromMs,
      to: toMs,
      firstRecorded: recorder.firstRecorded(hex),
      recordingStarted: recorder.oldestDay(),
      limits: recorder.displayLimits(),
      points,
    };
    const accept = String(req.headers["accept-encoding"] || "");
    if (accept.includes("gzip")) {
      const packed = gzipSync(JSON.stringify(body));
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Encoding": "gzip",
      });
      res.end(packed);
      return true;
    }
    json(res, 200, body);
    return true;
  }
  if (path === "/api/last-seen") {
    if (!appSignedIn(req)) {
      json(res, 401, { ok: false, error: "Sign in required" });
      return true;
    }
    json(res, 200, { ok: true, rows: lastSeenNow() });
    return true;
  }
  if (path === "/api/legs") {
    if (!appSignedIn(req)) {
      json(res, 401, { ok: false, error: "Sign in required" });
      return true;
    }
    const hex = (url.searchParams.get("hex") || "").toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(hex)) {
      json(res, 400, { ok: false, error: "Enter a 6-character aircraft hex." });
      return true;
    }
    const settings = loadRecorderSettings();
    const days = Number(url.searchParams.get("days") || "7");
    if (!Number.isInteger(days) || days < 1 || days > settings.legsMaxDays) {
      json(res, 400, { ok: false, error: "Ask for 14 days or less." });
      return true;
    }
    const start = url.searchParams.get("start") || new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (!realDay(start)) {
      json(res, 400, { ok: false, error: "Enter a start date." });
      return true;
    }
    const version = rulesVersion(settings);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const leadHex = leadPlaneHex(hex);
    const ctx = leadHex ? rosterStore.legContext() : null;
    const out = [];
    for (let i = 0; i < days; i++) {
      const day = shiftDay(start, -i);
      const found = legsForDay(hex, day, today, version, settings);
      const fires = fireHistory.answers(hex, found.items);
      if (fires.size) found.items = found.items.map((item) => (item.kind === "leg" && fires.has(item.start) ? { ...item, fire: fires.get(item.start) } : item));
      if (ctx) found.items = markLeadLegs(found.items, hex, day, ctx);
      if (ctx) found.unmatched = unmatchedNotes(ctx.legNotes, hex, found.items.filter((item) => item.kind === "leg").map((item) => ({ start: item.start, end: item.end }))).filter((note) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Number(note.start))) === day).map((note) => ({ start: note.start, words: "This note could not be matched to a leg." }));
      out.push(found);
    }
    dropOldLegCache(settings);
    json(res, 200, {
      ok: true,
      hex,
      start,
      days: out,
      firstRecorded: recorder.firstRecorded(hex),
      recordingStarted: recorder.oldestDay(),
      rulesVersion: version,
    });
    return true;
  }
  if (path === "/api/pilot-legs") {
    if (!appSignedIn(req)) {
      json(res, 401, { ok: false, error: "Sign in required" });
      return true;
    }
    const id = String(url.searchParams.get("id") || "").trim();
    if (!id) {
      json(res, 400, { ok: false, error: "Pick a Lead pilot." });
      return true;
    }
    const settings = loadRecorderSettings();
    const days = Number(url.searchParams.get("days") || "7");
    if (!Number.isInteger(days) || days < 1 || days > settings.legsMaxDays) {
      json(res, 400, { ok: false, error: "Ask for 14 days or less." });
      return true;
    }
    const start = url.searchParams.get("start") || new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (!realDay(start)) {
      json(res, 400, { ok: false, error: "Enter a start date." });
      return true;
    }
    const ctx = rosterStore.legContext();
    const version = rulesVersion(settings);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const out = [];
    let legCount = 0;
    let minutes = 0;
    for (let i = 0; i < days; i++) {
      const day = shiftDay(start, -i);
      const held = hexesForPilotDay(id, day, ctx.assigns, ctx.crewSpans, ctx.legNotes);
      const legs = [];
      for (const ship of held) {
        const found = legsForDay(ship.hex, day, today, version, settings);
        const fires = fireHistory.answers(ship.hex, found.items);
        const starts = found.items.filter((item) => item.kind === "leg").map((item) => ({ start: item.start, end: item.end }));
        for (const item of found.items) {
          if (item.kind !== "leg") continue;
          const who = whoOnLeg({ hex: ship.hex, startMs: item.start, endMs: item.end, day, assigns: ctx.assigns, spans: ctx.crewSpans, notes: ctx.legNotes, legStarts: starts, pilots: ctx.pilots });
          if (!who.ids.includes(id)) continue;
          const fire = fires.has(item.start) ? fires.get(item.start) : item.fire;
          legs.push({ ...item, hex: ship.hex, r: ship.r || item.r || "", fire, who: who.words, people: who.people, training: who.training });
        }
      }
      legs.sort((a, b) => Number(b.start) - Number(a.start));
      legCount += legs.length;
      minutes += legs.reduce((sum, item) => sum + (Number(item.minutes) || 0), 0);
      out.push({ day, legs });
    }
    json(res, 200, { ok: true, id, start, days: out, legs: legCount, minutes });
    return true;
  }
  if (path === "/api/roster/leg-pilot" && req.method === "POST") {
    if (!sessionApproved(req)) {
      json(res, 401, { ok: false, error: "Editor locked, sign in again" });
      return true;
    }
    let raw = "";
    try {
      raw = await readRosterBody(req);
    } catch {
      json(res, 413, { ok: false, error: "That save is too large." });
      return true;
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      json(res, 400, { ok: false, error: "The save was not valid." });
      return true;
    }
    const result = await rosterStore.setLegPilot({ ...(body || {}), fromHttp: true });
    json(res, result.status, result.body);
    return true;
  }
  if (path === "/api/leg-track") {
    if (!appSignedIn(req)) {
      json(res, 401, { ok: false, error: "Sign in required" });
      return true;
    }
    const hex = (url.searchParams.get("hex") || "").toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(hex)) {
      json(res, 400, { ok: false, error: "Enter a 6-character aircraft hex." });
      return true;
    }
    const today = url.searchParams.get("today") === "1";
    const startRaw = url.searchParams.get("start") || "";
    const start = Number(startRaw);
    if (!today && (!startRaw || !Number.isFinite(start))) {
      json(res, 400, { ok: false, error: "Enter a start time." });
      return true;
    }
    const settings = loadRecorderSettings();
    const result = await legTrack({ recorder, dataDir: dataDir(), hex, start, today, settings, now: nowMs(), fireHistory });
    trimTerrain(dataDir());
    json(res, result.status, result.body);
    return true;
  }
  if (path === "/api/trace") {
    const hex = (url.searchParams.get("hex") || "").toLowerCase();
    const off = Number(url.searchParams.get("off") || "0");
    if (!/^[0-9a-f]{6}$/.test(hex) || !Number.isInteger(off) || off < 0 || off > 7) {
      json(res, 400, { ok: false, error: "hex (6 hex chars) and off (0–7) required" });
      return true;
    }
    const body = await getTrace(hex, off);
    json(res, body.ok ? 200 : 502, body);
    return true;
  }
  return false;
}

async function start() {
  let vite;
  if (!PROD) {
    const { createServer: createViteServer } = await import("vite");
    vite = await createViteServer({
      root: ROOT,
      server: { middlewareMode: true, allowedHosts: true, fs: { deny: viteFsDeny() } },
      appType: "spa",
    });
  }

  const dist = join(ROOT, "dist");
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".map": "application/json",
  };

  // A long hex list must still reach the handler so extras can be ignored and positions returned.
  const server = createServer({ maxHeaderSize: 128 * 1024 }, async (req, res) => {
    try {
      if (!req.url) {
        res.writeHead(400);
        res.end("bad request");
        return;
      }
      if (isSettingsRequest(req.url, ROOT)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("forbidden");
        return;
      }
      if (req.url.startsWith("/api/")) {
        const handled = await handleApi(req, res);
        if (handled) return;
      }
      if (!appSignedIn(req)) {
        refuseSignedOut(req, res, false);
        return;
      }
      if (!PROD) {
        vite.middlewares(req, res, () => {
          res.writeHead(404);
          res.end("not found");
        });
        return;
      }
      const rel = decodeURIComponent(req.url.split("?")[0] || "/");
      const distRoot = resolve(dist);
      let filePath = resolve(distRoot, "." + rel);
      if (!filePath.startsWith(distRoot + "/") && filePath !== distRoot) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      if (filePath.endsWith("/") || !existsSync(filePath) || filePath === distRoot) {
        filePath = join(dist, "index.html");
      }
      if (!existsSync(filePath)) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const ext = filePath.slice(filePath.lastIndexOf("."));
      res.writeHead(200, {
        "Content-Type": mime[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(readFileSync(filePath));
    } catch (e) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("server error: " + e.message);
    }
  });

  prepareTerrain(dataDir());
  applyRosterRuntime(false);
  recorder.openStorage();
  warmLastSeen();
  const host = listenHost(PROD);
  server.listen(PORT, host, () => {
    console.log(`ATV listening on ${host}:${PORT} (${PROD ? "prod" : "dev"})`);
    recorder.start();
  });
}

start().catch((e) => {
  console.error(e);
  process.exit(1);
});
