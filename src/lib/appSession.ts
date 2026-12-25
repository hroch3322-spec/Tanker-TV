/** App sign-in loss is separate from an expired Editor session. */
export function isAppSignInRequired(status: number, body: unknown): boolean {
  if (status !== 401 || !body || typeof body !== "object") return false;
  return (body as { error?: unknown }).error === "Sign in required";
}
