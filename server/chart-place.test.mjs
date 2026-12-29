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
});
