import { describe, expect, it } from "vitest";
import { isSettingsRequest, listenHost, viteFsDeny, VITE_DEFAULT_DENY } from "./settings-guard.mjs";

const ROOT = "/agent/repos/atv-tool";

describe("settings file routes", () => {
  const blocked = [
    "/server/local-settings.json",
    "/server/local-settings.json?raw",
    "/server/local-settings.json?import",
    "/server/local-settings.json?raw&import",
    "/@fs/agent/repos/atv-tool/server/local-settings.json",
    "/@fs/agent/repos/atv-tool/server/local-settings.json?raw",
    "/@fs/agent/repos/atv-tool/server/local-settings.json?import",
    "/server/local-settings.json/",
    "/server%2Flocal-settings.json",
  ];

  it("blocks the settings file on every route that can return it", () => {
    for (const url of blocked) expect(isSettingsRequest(url, ROOT), url).toBe(true);
  });

  it("does not block the app page or the example file", () => {
    expect(isSettingsRequest("/", ROOT)).toBe(false);
    expect(isSettingsRequest("/server/local-settings.example.json", ROOT)).toBe(false);
    expect(isSettingsRequest("/api/health", ROOT)).toBe(false);
  });

  it("keeps Vite's default blocked files and adds the settings file", () => {
    const deny = viteFsDeny();
    for (const pattern of VITE_DEFAULT_DENY) expect(deny).toContain(pattern);
    expect(deny).toContain("**/local-settings.json");
  });
});

describe("dev listen address", () => {
  it("listens only on this computer unless network access is turned on", () => {
    expect(listenHost(false, {})).toBe("127.0.0.1");
    expect(listenHost(false, { ATV_LISTEN_ALL: "1" })).toBe("0.0.0.0");
    expect(listenHost(true, {})).toBe("0.0.0.0");
  });
});
