import { APP_PASS } from "./test-login.mjs";

const baseFetch = globalThis.fetch.bind(globalThis);
const cookies = new Map();

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const match = url.match(/^http:\/\/127\.0\.0\.1:(\d+)(\/.*)?$/);
  if (!match || url.includes("/api/app-auth")) return baseFetch(input, init);
  const port = match[1];
  const path = match[2] || "/";
  const headers = new Headers(init.headers || {});
  if (!cookies.get(port) && path.startsWith("/api/health")) {
    const login = await baseFetch(`http://127.0.0.1:${port}/api/app-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: APP_PASS }),
    });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    if (cookie) cookies.set(port, cookie);
  }
  if (cookies.get(port) && !headers.has("Cookie")) headers.set("Cookie", cookies.get(port));
  let res = await baseFetch(input, { ...init, headers });
  if (res.status !== 401) return res;
  const why = await res.clone().text();
  if (!why.includes("Sign in required")) return res;
  const login = await baseFetch(`http://127.0.0.1:${port}/api/app-auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: APP_PASS }),
  });
  const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  if (cookie) cookies.set(port, cookie);
  const retryHeaders = new Headers(init.headers || {});
  if (cookie) retryHeaders.set("Cookie", cookie);
  return baseFetch(input, { ...init, headers: retryHeaders });
};
