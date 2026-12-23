/**
 * Keep server/local-settings.json off the web server.
 * Vite's own blocked files stay blocked too.
 */
import { resolve } from "node:path";

/** Vite 8 default server.fs.deny list. Setting deny replaces the default, so these stay included. */
export const VITE_DEFAULT_DENY = [
  ".env",
  ".env.*",
  "*.{crt,pem,key,p12,pfx,cer,der}",
  ".npmrc",
  ".yarnrc.yml",
  "**/.git/**",
];

export const SETTINGS_DENY = ["**/local-settings.json", "**/server/local-settings.json"];

export function viteFsDeny() {
  return [...VITE_DEFAULT_DENY, ...SETTINGS_DENY];
}

function decodeRepeated(raw) {
  let path = String(raw || "").split("#")[0];
  const q = path.indexOf("?");
  if (q >= 0) path = path.slice(0, q);
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(path);
      if (next === path) break;
      path = next;
    } catch {
      break;
    }
  }
  return path.replace(/\\/g, "/");
}

function normalizePath(path) {
  const parts = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length) parts.pop();
      continue;
    }
    parts.push(part);
  }
  return "/" + parts.join("/");
}

/** True when this request is trying to read the settings file, including disguised addresses. */
export function isSettingsRequest(reqUrl, root) {
  const decoded = decodeRepeated(reqUrl);
  if (!decoded) return false;
  const path = normalizePath(decoded.startsWith("/@fs/") ? decoded.slice("/@fs".length) : decoded);
  const last = (path.split("/").pop() || "").toLowerCase();
  if (last === "local-settings.json") return true;
  if (!decoded.startsWith("/@fs/") && !path.startsWith("/")) return false;
  const settings = resolve(root, "server", "local-settings.json");
  try {
    const candidate = path.startsWith("/") && decoded.startsWith("/@fs/") ? resolve(path) : resolve(root, "." + path);
    return candidate.toLowerCase() === settings.toLowerCase();
  } catch {
    return false;
  }
}

/** Dev listens on this computer only, unless ATV_LISTEN_ALL=1. Production still listens for the host. */
export function listenHost(prod, env = process.env) {
  if (prod) return env.HOST || "0.0.0.0";
  if (env.ATV_LISTEN_ALL === "1") return "0.0.0.0";
  return "127.0.0.1";
}
