import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("chart place", () => {
  it("keeps the height chart inside the map card, directly under the map", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const cardStart = html.indexOf('id="mapCard"');
    const cardEnd = html.indexOf('class="workbottom"');
    const card = html.slice(cardStart, cardEnd);
    expect(card).toContain('id="mapEl"');
    expect(card).toContain('id="heightChart"');
    expect(card.indexOf('id="mapEl"')).toBeLessThan(card.indexOf('id="heightChart"'));
  });

  it("names the terrain tiles in the chart credit and draws a slider", () => {
    const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(app).toContain("Approximate. From ADS-B and terrain tiles (Mapzen, USGS 3DEP, SRTM and GMTED2010, NOAA ETOPO1). Trees, towers and buildings aren't included. Not for navigation.");
    expect(app).toContain('id="trackSlider"');
    expect(app).toContain("Above ground");
    expect(app).toContain('trackMeta.kind !== "ground"');
    expect(css).toContain("width:28px;height:28px");
    expect(css).toContain("appearance:none");
    expect(css).toContain("touch-action:pan-y");
    expect(app).toContain("${esc(boardTitle(st.fl))} · ${esc(st.fl.r)}");
    expect(app).toContain("openVersion");
    expect(app).not.toContain("replace: true");
    expect(css).toContain("font-size:18px");
  });
});
