import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDownloader } from "../src/lib/legDownload";
import { makeFile } from "../src/lib/legFile";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const T = Date.parse("2026-12-27T21:28:00Z");
const file = makeFile("leg", "2026-12-27", { id: "T-1", reg: "", type: "" }, [{ kind: "leg", day: "2026-12-27", start: T, end: T, zone: "UTC", points: [{ t: T, lat: 1, lon: 1, ground: false }] }]);
const fail = (name: string) => Promise.reject(Object.assign(new Error(name), { name }));

function setup(ua: string, share: () => Promise<void>) {
  const out = { downloads: 0, share: vi.fn(share) };
  const box = { dataset: { dlkey: "k" }, innerHTML: "" };
  let onClick: (e: unknown) => void = () => {};
  vi.stubGlobal("navigator", { userAgent: ua, canShare: () => true, share: out.share });
  vi.stubGlobal("document", {
    addEventListener: (_: string, fn: typeof onClick) => (onClick = fn),
    querySelectorAll: () => [box],
    createElement: () => ({ click: () => out.downloads++, remove() {} }),
    body: { append() {} },
  });
  box.innerHTML = createDownloader().html({ key: "k", label: "Download", load: async () => ({ file, fireChecking: false }) });
  const tap = async (dl: string) => {
    expect(box.innerHTML).toContain(`data-dl="${dl}"`);
    const b = { dataset: { dl }, closest: () => box };
    onClick({ target: { closest: () => b } });
    await vi.advanceTimersByTimeAsync(0);
  };
  return { out, tap, html: () => box.innerHTML };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("phone downloads", () => {
  it("downloads once when sharing is always refused", async () => {
    const d = setup(IPHONE, () => fail("NotAllowedError"));
    await d.tap("open"); await d.tap("kml");
    expect(d.html()).toContain("Save to this phone");
    await d.tap("go");
    expect(d.out.downloads).toBe(1);
    expect(d.html()).toContain("Saved to Files");
    expect(d.html()).not.toContain("ready");
    await vi.advanceTimersByTimeAsync(8000);
    expect(d.html()).not.toContain("Saved");
  });

  it("shares on the second tap without downloading", async () => {
    let n = 0;
    const d = setup(ANDROID, () => (n++ ? Promise.resolve() : fail("NotAllowedError")));
    await d.tap("open"); await d.tap("csv"); await d.tap("go");
    expect(d.out.share).toHaveBeenCalledTimes(2);
    expect(d.out.downloads).toBe(0);
    expect(d.html()).not.toContain("dlmenu");
  });

  it("just closes when sharing is canceled", async () => {
    const d = setup(IPHONE, () => fail("AbortError"));
    await d.tap("open"); await d.tap("csv");
    expect(d.out.downloads).toBe(0);
    expect(d.html()).not.toContain("dlmenu");
  });

  it("never shares a KML on Android", async () => {
    const d = setup(ANDROID, () => Promise.resolve());
    await d.tap("open"); await d.tap("kml");
    expect(d.out.share).not.toHaveBeenCalled();
    expect(d.out.downloads).toBe(1);
    expect(d.html()).toContain("Saved to your Downloads folder: T-1_2026-12-27_2128_leg.kml");
  });

  it("saves directly from the second button", async () => {
    const d = setup(IPHONE, () => fail("NotAllowedError"));
    await d.tap("open"); await d.tap("csv"); await d.tap("save");
    expect(d.out.share).toHaveBeenCalledTimes(1);
    expect(d.out.downloads).toBe(1);
  });
});
