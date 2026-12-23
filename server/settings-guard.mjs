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

function decodePath(raw) {
  let path = String(raw || "").split("#")[0];
  const q = path.indexOf("?");
  if (q >= 0) path = path.slice(0, q);
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  return path.replace(/\\/g, "/");
}

/** True when this request is trying to read the settings file, including Vite ?raw, ?import, and /@fs/. */
export function isSettingsRequest(reqUrl, root) {
  const path = decodePath(reqUrl);
  if (path == null) return false;
  const trimmed = path.replace(/\/+$/, "");
  const last = trimmed.split("/").pop() || "";
  if (last === "local-settings.json") return true;

  let fsPath = trimmed;
  if (fsPath.startsWith("/@fs/")) fsPath = fsPath.slice("/@fs".length);
  if (!fsPath.startsWith("/")) return false;
  const settings = resolve(root, "server", "local-settings.json");
  try {
    return resolve(fsPath) === settings;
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
