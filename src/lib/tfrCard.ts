import { esc } from "./html";

export type TfrArea = { name?: string; altitude?: string; radius?: string };

export type TfrProps = {
  notam?: string;
  type?: string;
  authority?: string;
  location?: string;
  state?: string;
  begin?: string;
  end?: string;
  artcc?: string;
  reason?: string;
  areas?: TfrArea[];
  faa?: string;
};

const FAA_PAGE = /^https:\/\/tfr\.faa\.gov\/save_pages\/detail_\d+_\d+\.html$/;

export function tfrHover(p: TfrProps): string {
  const alt = (p.areas || []).map((a) => a.altitude).filter(Boolean)[0] || "";
  return [p.notam ? "FDC " + p.notam : "TFR", p.type, alt].filter(Boolean).join(" · ");
}

export function tfrPopupHtml(p: TfrProps): string {
  const rows: string[] = [];
  const add = (k: string, v?: string) => {
    if (v) rows.push(`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`);
  };
  add("NOTAM", p.notam ? "FDC " + p.notam : "");
  add("Type", p.type);
  add("Authority", p.authority);
  add("Location", [p.location, p.state].filter(Boolean).join(", "));
  add("Begins", p.begin);
  add("Ends", p.end);
  add("ARTCC", p.artcc);
  add("Reason", p.reason);
  for (const a of p.areas || []) {
    const bits = [a.altitude, a.radius].filter(Boolean).join(" · ");
    if (bits) add(a.name || "Area", bits);
  }
  const link = p.faa && FAA_PAGE.test(p.faa)
    ? `<div class="fpsub"><a href="${p.faa}" target="_blank" rel="noopener">FAA detail page</a></div>`
    : "";
  const title = p.notam ? "FDC " + p.notam : "TFR";
  return `<div class="fp"><div class="fptop"><h4>${esc(title)}</h4></div><dl>${rows.join("")}</dl>${link}<div class="fpsub">FAA depiction for awareness. The NOTAM is the authority.</div></div>`;
}
