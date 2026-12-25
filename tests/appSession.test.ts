import { describe, expect, it } from "vitest";
import { isAppSignInRequired } from "../src/lib/appSession";

describe("app sign-in redirect", () => {
  it("sends an open page to sign-in only for Sign in required", () => {
    expect(isAppSignInRequired(401, { ok: false, error: "Sign in required" })).toBe(true);
    expect(isAppSignInRequired(401, { ok: false, error: "Editor locked, sign in again" })).toBe(false);
    expect(isAppSignInRequired(200, { ok: true })).toBe(false);
    expect(isAppSignInRequired(401, { ok: false, error: "That password is not right." })).toBe(false);
  });
});
