import { gzipSync } from "node:zlib";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AIRPLANES_LIVE_HEX,
  airplanesLiveHeaders,
  decodeAircraftBody,
  fetchAirplanesLive,
  loadAircraftSettings,
  normalizeHexList,
  parseHexQuery,
} from "./airplanes-live.mjs";

const SECRET = "test-key-do-not-log";

function settingsFile(body) {
  const dir = mkdtempSync(join(tmpdir(), "atv-apl-"));
  const path = join(dir, "local-settings.json");
  writeFileSync(path, JSON.stringify(body));
  return path;
}

describe("airplanes.live settings", () => {
  it("defaults the header to auth and the poll to 5 seconds when the file is missing", () => {
    const s = loadAircraftSettings(join(tmpdir(), "missing-atv-settings.json"));
    expect(s.header).toBe("auth");
    expect(s.pollMs).toBe(5000);
    expect(s.configured).toBe(false);
    expect(s.key).toBe("");
  });

  it("reads the key, header, and poll interval from the settings file", () => {
    const s = loadAircraftSettings(
      settingsFile({
        airplanesLiveKey: SECRET,
        airplanesLiveHeader: "X-API-Key",
        aircraftPollSeconds: 8,
      }),
    );
    expect(s.configured).toBe(true);
    expect(s.header).toBe("X-API-Key");
    expect(s.pollMs).toBe(8000);
    expect(s.key).toBe(SECRET);
  });

  it("falls back to auth when the header name is not a header token", () => {
    const s = loadAircraftSettings(
      settingsFile({ airplanesLiveHeader: "auth\r\nX-Evil: 1", airplanesLiveKey: SECRET }),
    );
    expect(s.header).toBe("auth");
  });

  it("rejects a key that contains a newline", () => {
    const s = loadAircraftSettings(settingsFile({ airplanesLiveKey: SECRET + "\n" }));
    expect(s.configured).toBe(false);
  });

  it("prefers environment variables and keeps the local file as backup", () => {
    const path = settingsFile({
      airplanesLiveKey: "file-key-do-not-log",
      airplanesLiveHeader: "auth",
      aircraftPollSeconds: 8,
    });
    const fromEnv = loadAircraftSettings(path, {
      AIRPLANES_LIVE_KEY: SECRET,
      AIRPLANES_LIVE_HEADER: "X-API-Key",
      AIRCRAFT_POLL_SECONDS: "5",
    });
    expect(fromEnv.key).toBe(SECRET);
    expect(fromEnv.header).toBe("X-API-Key");
    expect(fromEnv.pollMs).toBe(5000);

    const fromFile = loadAircraftSettings(path, {});
    expect(fromFile.key).toBe("file-key-do-not-log");
    expect(fromFile.pollMs).toBe(8000);

    const tooFast = loadAircraftSettings(path, { AIRCRAFT_POLL_SECONDS: "0" });
    expect(tooFast.pollMs).toBe(1000);
  });
});

describe("hex list helpers", () => {
  it("keeps valid unique hexes in first-seen order", () => {
    expect(normalizeHexList(["A2C35B", "a2c35b", "zz", "abcdef", ""])).toEqual(["a2c35b", "abcdef"]);
  });

  it("parses a comma hex query from the browser", () => {
    expect(parseHexQuery("a2c35b, ABCDEF ,nope")).toEqual(["a2c35b", "abcdef"]);
    expect(parseHexQuery(null)).toEqual([]);
  });
});

describe("airplanes.live body", () => {
  it("gunzips the response before reading JSON", () => {
    const payload = { ac: [{ hex: "a5cd6c", r: "N473NA" }], msg: "No error" };
    const gz = gzipSync(Buffer.from(JSON.stringify(payload)));
    expect(decodeAircraftBody(gz, "gzip")).toEqual(payload);
  });

  it("reads plain JSON when the body is not gzip", () => {
    const payload = { ac: [], msg: "No error" };
    expect(decodeAircraftBody(Buffer.from(JSON.stringify(payload)), "")).toEqual(payload);
  });

  it("reads JSON when the gzip header is set but the body is already inflated", () => {
    const payload = { ac: [], msg: "No error", total: 0 };
    expect(decodeAircraftBody(Buffer.from(JSON.stringify(payload)), "gzip")).toEqual(payload);
  });
});

describe("airplanes.live request", () => {
  it("sends one /hex/ request with the auth header, TankerTV, and gzip", async () => {
    const payload = { ac: [{ hex: "a5cd6c" }], total: 1 };
    const gz = gzipSync(Buffer.from(JSON.stringify(payload)));
    let seen = {};
    const fetchImpl = async (url, init) => {
      seen = { url, headers: init.headers };
      return {
        ok: true,
        headers: { get: (name) => (name === "content-encoding" ? "gzip" : null) },
        arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength),
      };
    };
    const body = await fetchAirplanesLive(
      ["A5CD6C", "A5D123"],
      { key: SECRET, header: "auth", pollMs: 5000, configured: true },
      { fetchImpl },
    );
    expect(seen.url).toBe(AIRPLANES_LIVE_HEX + "a5cd6c,a5d123");
    expect(seen.url).not.toContain("/reg/");
    expect(seen.headers).toMatchObject({
      auth: SECRET,
      "User-Agent": "TankerTV",
      "Accept-Encoding": "gzip",
    });
    expect(body.ac).toEqual(payload.ac);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it("hides the key when the error body repeats it", async () => {
    const leaked = { error: "bad key " + SECRET };
    const gz = gzipSync(Buffer.from(JSON.stringify(leaked)));
    const fetchImpl = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => "gzip" },
      arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength),
    });
    await expect(
      fetchAirplanesLive(["a5cd6c"], { key: SECRET, header: "auth", pollMs: 5000, configured: true }, { fetchImpl }),
    ).rejects.toThrow("HTTP 401 bad key [redacted]");
  });

  it("builds headers from the settings header name", () => {
    const headers = airplanesLiveHeaders({ key: SECRET, header: "X-API-Key" });
    expect(headers["X-API-Key"]).toBe(SECRET);
    expect(headers["User-Agent"]).toBe("TankerTV");
    expect(headers["Accept-Encoding"]).toBe("gzip");
    expect(headers.auth).toBeUndefined();
  });
});
