export const APP_PASS = "fake-app-pass-do-not-use";

export async function appLogin(port, password = APP_PASS) {
  const r = await fetch(`http://127.0.0.1:${port}/api/app-auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  return { status: r.status, cookie, body: await r.json().catch(() => ({})) };
}

export function withCookie(cookie, headers = {}) {
  return { ...headers, Cookie: cookie };
}
