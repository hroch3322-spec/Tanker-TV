/**
 * airplanes.live roster fetch. The key is read from server/local-settings.json
 * and is only placed on the outbound request header. Do not log it, return it,
 * or write it into a response.
 */
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const SETTINGS_PATH = process.env.ATV_SETTINGS_FILE || join(ROOT, "server", "local-settings.json");
export const AIRPLANES_LIVE_HEX = "https://api.airplanes.live/v2/hex/";
export const AIRPLANES_LIVE_UA = "TankerTV";

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export function redactSecret(text, secret) {
  const raw = String(text ?? "");
  if (!secret) return raw;
  return raw.split(secret).join("[redacted]");
}

/** Keep only 6-char Mode S hexes, lowercased and unique, in first-seen order. */
export function normalizeHexList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const h = String(raw ?? "")
      .trim()
      .toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(h) || seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  return out;
}

/** Parse a comma/space hex list from a query string. */
export function parseHexQuery(raw) {
  if (raw == null || raw === "") return [];
  return normalizeHexList(String(raw).split(/[\s,]+/));
}

function cleanKey(value) {
  if (typeof value !== "string" || /[\r\n]/.test(value)) return "";
  return value.trim();
}

function cleanHeader(value) {
  const headerIn = typeof value === "string" ? value.trim() : "";
  return HEADER_NAME.test(headerIn) ? headerIn : "";
}

function pollSeconds(value, fallback) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return fallback;
  return Math.min(300, Math.max(1, Math.round(seconds)));
}

export function loadAircraftSettings(path = SETTINGS_PATH, env = process.env) {
  let raw = {};
  if (existsSync(path)) {
    try {
      raw = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      raw = {};
    }
  }
  const fileKey = cleanKey(raw.airplanesLiveKey);
  const envKey = cleanKey(env.AIRPLANES_LIVE_KEY);
  const key = envKey || fileKey;
  const header = cleanHeader(env.AIRPLANES_LIVE_HEADER) || cleanHeader(raw.airplanesLiveHeader) || "auth";
  const fileSeconds = pollSeconds(raw.aircraftPollSeconds, 5);
  const seconds = env.AIRCRAFT_POLL_SECONDS == null || env.AIRCRAFT_POLL_SECONDS === ""
    ? fileSeconds
    : pollSeconds(env.AIRCRAFT_POLL_SECONDS, fileSeconds);
  return {
    key,
    header,
    pollMs: seconds * 1000,
    configured: key.length > 0,
  };
}

export function airplanesLiveHeaders(settings) {
  return {
    [settings.header || "auth"]: settings.key,
    "User-Agent": AIRPLANES_LIVE_UA,
    Accept: "application/json",
    "Accept-Encoding": "gzip",
  };
}

export function decodeAircraftBody(buf, encoding) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const enc = String(encoding || "").toLowerCase();
  const gzipMagic = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let raw = bytes;
  if (gzipMagic) {
    raw = gunzipSync(bytes);
  } else if (enc.includes("gzip")) {
    // Node fetch already inflates the body and can leave the gzip header in place.
    try {
      raw = gunzipSync(bytes);
    } catch {
      raw = bytes;
    }
  }
  return JSON.parse(Buffer.from(raw).toString("utf8"));
}

export async function fetchAirplanesLive(hexes, settings, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const list = (hexes || []).map((h) => String(h).trim().toLowerCase()).filter((h) => /^[0-9a-f]{6}$/.test(h));
  if (!list.length) throw new Error("no hexes");
  if (!settings?.key) throw new Error("airplanes.live key is not set");
  const base = opts.hexBase || AIRPLANES_LIVE_HEX;
  const url = base + list.join(",");
  if (url.includes("/reg/")) throw new Error("refusing a /reg/ request");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, {
      cache: "no-store",
      signal: ctrl.signal,
      headers: airplanesLiveHeaders(settings),
    });
    const encoding = r.headers?.get?.("content-encoding") || "";
    const buf = Buffer.from(await r.arrayBuffer());
    let parsed = null;
    try {
      parsed = decodeAircraftBody(buf, encoding);
    } catch {
      parsed = null;
    }
    if (!r.ok) {
      const why = parsed && typeof parsed.error === "string" ? parsed.error.slice(0, 180) : "";
      const err = new Error(redactSecret(`HTTP ${r.status}${why ? " " + why : ""}`, settings.key));
      err.status = r.status;
      if (r.status === 429) err.retryAfter = r.headers?.get?.("retry-after") || "";
      throw err;
    }
    if (!parsed || !Array.isArray(parsed.ac)) throw new Error("bad payload");
    return parsed;
  } catch (e) {
    if (e?.name === "AbortError") throw new Error("timeout");
    if (e?.message) e.message = redactSecret(e.message, settings.key);
    throw e;
  } finally {
    clearTimeout(t);
  }
}
