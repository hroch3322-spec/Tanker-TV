import { describe, expect, it } from "vitest";
import { altBand, detailFile, faaPageFile, notamIdFromKey, parseTfrXml } from "../server/tfr.mjs";
import { tfrHover, tfrPopupHtml } from "../src/lib/tfrCard";

const SAMPLE = `
<XNOTAM-Update>
<Not>
  <NotUid>
    <txtLocalName>FDC 5/6914 ZHU</txtLocalName>
    <dateIndexYear>2025</dateIndexYear>
    <noSeqNo>6914</noSeqNo>
  </NotUid>
  <dateEffective>2025-05-06T23:30:00</dateEffective>
  <codeTimeZone>CDT</codeTimeZone>
  <AffLocGroup>
    <txtNameCity>South Padre Island</txtNameCity>
    <txtNameUSState>TEXAS</txtNameUSState>
  </AffLocGroup>
  <codeFacility>ZHU</codeFacility>
  <TfrNot><codeType>99.7</codeType></TfrNot>
  <TFRAreaGroup>
    <aseTFRArea>
      <txtName>Area A</txtName>
      <codeDistVerUpper>HEI</codeDistVerUpper>
      <valDistVerUpper>6000</valDistVerUpper>
      <uomDistVerUpper>FT</uomDistVerUpper>
      <codeDistVerLower>HEI</codeDistVerLower>
      <valDistVerLower>0</valDistVerLower>
      <uomDistVerLower>FT</uomDistVerLower>
    </aseTFRArea>
    <Avx><codeType>CIR</codeType><valRadiusArc>1.0</valRadiusArc><uomRadiusArc>NM</uomRadiusArc></Avx>
  </TFRAreaGroup>
  <TFRAreaGroup>
    <aseTFRArea>
      <txtName>Area B</txtName>
      <codeDistVerUpper>ALT</codeDistVerUpper>
      <valDistVerUpper>14000</valDistVerUpper>
      <uomDistVerUpper>FT</uomDistVerUpper>
      <codeDistVerLower>ALT</codeDistVerLower>
      <valDistVerLower>8000</valDistVerLower>
      <uomDistVerLower>FT</uomDistVerLower>
    </aseTFRArea>
  </TFRAreaGroup>
</Not>
<html><body>full NOTAM text stays here</body></html>
</XNOTAM-Update>`;

describe("TFR detail", () => {
  it("turns a WFS key into the FAA file names", () => {
    expect(notamIdFromKey("5/6914-1-FDC-F")).toBe("5/6914");
    expect(detailFile("5/6914")).toBe("detail_5_6914.xml");
    expect(faaPageFile("5/6914")).toBe("detail_5_6914.html");
    expect(detailFile("../etc/passwd")).toBeNull();
    expect(notamIdFromKey("")).toBe("");
  });

  it("keeps altitude as the FAA published it", () => {
    expect(altBand("HEI", "6000", "FT", "HEI", "0", "FT")).toBe("surface to 6000 feet AGL");
    expect(altBand("ALT", "14000", "FT", "ALT", "8000", "FT")).toBe("8000 feet MSL to 14000 feet MSL");
    expect(altBand("FL", "180", "FL", "FL", "100", "FL")).toBe("FL100 to FL180");
    expect(altBand("ALT", "180", "FL", "ALT", "3500", "FT")).toBe("3500 feet MSL to FL180");
  });

  it("reads the fields crews need and leaves the legal text behind", () => {
    const d = parseTfrXml(SAMPLE);
    expect(d.authority).toBe("14 CFR 99.7");
    expect(d.location).toBe("South Padre Island");
    expect(d.state).toBe("TEXAS");
    expect(d.artcc).toBe("ZHU");
    expect(d.begin).toBe("2025-05-06 23:30 UTC (CDT)");
    expect(d.end).toBe("Until further notice");
    expect(d.areas[0]).toEqual({ name: "Area A", altitude: "surface to 6000 feet AGL", radius: "1 NM" });
    expect(d.areas[1].altitude).toBe("8000 feet MSL to 14000 feet MSL");
    expect(d.areas[1].radius).toBe("");
  });

  it("puts the NOTAM, altitude, and FAA link in the map card", () => {
    const hover = tfrHover({
      notam: "5/6914",
      type: "SECURITY",
      areas: [{ name: "Area A", altitude: "surface to 6000 feet AGL", radius: "1 NM" }],
    });
    expect(hover).toBe("FDC 5/6914 · SECURITY · surface to 6000 feet AGL");
    const html = tfrPopupHtml({
      notam: "5/6914",
      type: "SECURITY",
      authority: "14 CFR 99.7",
      faa: "https://tfr.faa.gov/save_pages/detail_5_6914.html",
      areas: [{ name: "Area A", altitude: "surface to 6000 feet AGL", radius: "1 NM" }],
    });
    expect(html).toContain("FAA depiction for awareness");
    expect(html).toContain('href="https://tfr.faa.gov/save_pages/detail_5_6914.html"');
    expect(tfrPopupHtml({ faa: "https://evil.example/detail_5_6914.html" })).not.toContain("evil.example");
  });

  it("uses the issued time when the FAA published no effective time", () => {
    const d = parseTfrXml(`<Not><dateIssued>2024-09-03T21:12:00</dateIssued><codeTimeZone>UTC</codeTimeZone></Not>`);
    expect(d.begin).toBe("2024-09-03 21:12 UTC");
    expect(d.end).toBe("Until further notice");
  });

  it("uses an end time when the FAA published one", () => {
    const d = parseTfrXml(SAMPLE.replace("</Not>", "<dateExpire>2025-05-07T06:00:00</dateExpire></Not>"));
    expect(d.end).toBe("2025-05-07 06:00 UTC (CDT)");
  });
});
