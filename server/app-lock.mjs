/**
 * Whole-app lock. The shared password comes only from ATV_APP_PASSWORD.
 */
import { createHash, createHmac, timingSafeEqual, randomBytes } from "node:crypto";

const COOKIE = "atv_app";
const SESSION_MS = 90 * 24 * 60 * 60 * 1000;
const GUESS_LIMIT = 5;
const GUESS_WINDOW_MS = 15 * 60 * 1000;
const ADDRESS_CAP = 1000;
const GLOBAL_WRONG = 50;
const SLOW_MS = 3000;
const WAIT_CAP = 8;
const KEY_MAX = 128;

export function appPassword(env = process.env) {
  const raw = env.ATV_APP_PASSWORD;
  if (typeof raw !== "string") return "";
  if (/[\r\n]/.test(raw)) return "";
  return raw.trim();
}

function secretFor(password) {
  return createHash("sha256").update("tanker-tv-app\n" + password).digest();
}

function sign(password, body) {
  return createHmac("sha256", secretFor(password)).update(body).digest("hex");
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function passwordMatches(got, password) {
  if (!password || typeof got !== "string") return false;
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(password).digest();
  return timingSafeEqual(a, b);
}

export function issueAppSession(password, now) {
  const exp = now + SESSION_MS;
  const nonce = randomBytes(16).toString("hex");
  const body = exp + "." + nonce;
  return body + "." + sign(password, body);
}

export function sessionOk(token, password, now) {
  if (!password || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [expRaw, nonce, sig] = parts;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= now || !nonce) return false;
  const body = expRaw + "." + nonce;
  return safeEqual(sig, sign(password, body));
}

export function readCookie(req, name = COOKIE) {
  const raw = req.headers.cookie;
  if (typeof raw !== "string") return "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

export function safeNext(raw) {
  const next = String(raw || "/");
  if (/[\u0000-\u001F\u007F]/.test(next)) return "/";
  try {
    const base = "https://tankertv.invalid";
    const url = new URL(next, base);
    if (url.origin !== base || url.username || url.password) return "/";
    const path = url.pathname + url.search + url.hash;
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return "/";
    return path;
  } catch {
    return "/";
  }
}

function cleanKey(value) {
  const key = String(value || "").trim();
  if (!key || key.length > KEY_MAX || /[\u0000-\u001F\u007F]/.test(key)) return "";
  return key;
}

function htmlAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function appCookie(token, { secure, clear = false } = {}) {
  const bits = [
    COOKIE + "=" + (clear ? "" : encodeURIComponent(token)),
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    clear ? "Max-Age=0" : "Max-Age=" + Math.floor(SESSION_MS / 1000),
  ];
  if (secure) bits.push("Secure");
  return bits.join("; ");
}

export function wantsSecure(req, prod) {
  if (prod) return true;
  const proto = req.headers["x-forwarded-proto"];
  return proto === "https";
}

export function clientKey(req, prod) {
  if (prod) {
    const cf = cleanKey(req.headers["cf-connecting-ip"]);
    if (cf) return cf;
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim()) {
      const parts = fwd.split(",").map((part) => cleanKey(part)).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
  }
  return cleanKey(req.socket?.remoteAddress) || "unknown";
}

export function createGuessLimit(opts = {}) {
  const addressCap = opts.addressCap || ADDRESS_CAP;
  const globalWrong = opts.globalWrong || GLOBAL_WRONG;
  const slowMs = opts.slowMs ?? SLOW_MS;
  const waitCap = opts.waitCap || WAIT_CAP;
  const hits = new Map();
  const wrongAt = [];
  let waiting = 0;

  function prune(now) {
    for (const [key, row] of hits) {
      if (now - row.start >= GUESS_WINDOW_MS) hits.delete(key);
    }
    while (wrongAt.length && now - wrongAt[0] >= GUESS_WINDOW_MS) wrongAt.shift();
    while (wrongAt.length > 200) wrongAt.shift();
  }

  function remember(key, row) {
    if (!hits.has(key)) {
      while (hits.size >= addressCap) {
        const oldest = hits.keys().next().value;
        hits.delete(oldest);
      }
    }
    hits.set(key, row);
  }

  return {
    blocked(key, now) {
      prune(now);
      const row = hits.get(key);
      if (!row) return false;
      if (now - row.start >= GUESS_WINDOW_MS) {
        hits.delete(key);
        return false;
      }
      return row.count >= GUESS_LIMIT;
    },
    fail(key, now) {
      prune(now);
      const row = hits.get(key);
      if (!row || now - row.start >= GUESS_WINDOW_MS) remember(key, { start: now, count: 1 });
      else row.count += 1;
      wrongAt.push(now);
    },
    clear(key) {
      hits.delete(key);
    },
    slowed(now) {
      prune(now);
      return wrongAt.length >= globalWrong;
    },
    slowMs,
    beginWait() {
      if (waiting >= waitCap) return false;
      waiting += 1;
      return true;
    },
    endWait() {
      if (waiting > 0) waiting -= 1;
    },
    size() {
      return hits.size;
    },
    waiting() {
      return waiting;
    },
  };
}

export function signInPage({ missing, error, next }) {
  const message = missing
    ? "The app password isn't set up."
    : error || "Enter the app password.";
  const nextValue = htmlAttr(safeNext(next));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Sign in · Tanker TV</title>
<style>
body{margin:0;font-family:sans-serif;background:#16232E;color:#f4f7f8;display:flex;min-height:100vh;align-items:center;justify-content:center}
form{background:#223444;padding:24px;border-radius:12px;width:min(92vw,360px)}
label,input,button{display:block;width:100%;box-sizing:border-box;font-size:16px}
input{margin:8px 0 16px;padding:10px}
button{padding:12px;background:#e0a100;border:0;border-radius:8px;font-weight:700}
p{margin:0 0 12px}
</style>
</head>
<body>
<form method="post" action="/api/app-auth">
<h1>Tanker TV</h1>
<p>${message}</p>
${missing ? "" : `<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<input type="hidden" name="next" value="${nextValue}">
<button type="submit">Sign in</button>`}
</form>
</body>
</html>`;
}
