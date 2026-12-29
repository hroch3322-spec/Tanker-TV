/** Pure FAA TFR helpers. URLs are built only from a NOTAM id of the form 5/6914. */

export function notamIdFromKey(key) {
  const m = String(key || "").match(/^(\d+\/\d+)/);
  return m ? m[1] : "";
}

export function detailFile(id) {
  if (!/^\d+\/\d+$/.test(id)) return null;
  return "detail_" + id.replace("/", "_") + ".xml";
}

export function faaPageFile(id) {
  if (!/^\d+\/\d+$/.test(id)) return null;
  return "detail_" + id.replace("/", "_") + ".html";
}

function tag(block, name) {
  const m = String(block || "").match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

function trimNum(v) {
  return /^\d+\.0$/.test(v) ? v.slice(0, -2) : v;
}

function altWord(code, value, unit) {
  const c = String(code || "").toUpperCase();
  const v = String(value || "").trim();
  const u = String(unit || "").toUpperCase();
  if (!v) return "";
  if (u === "FL" || c === "FL") return `FL${trimNum(v)}`;
  if ((c === "HEI" || c === "AGL") && Number(v) === 0) return "the surface";
  if (c === "HEI" || c === "AGL") return `${trimNum(v)} feet AGL`;
  if (c === "ALT" || c === "MSL") return `${trimNum(v)} feet MSL`;
  return [trimNum(v), u, c].filter(Boolean).join(" ");
}

export function altBand(codeU, valU, uomU, codeL, valL, uomL) {
  const lo = altWord(codeL, valL, uomL);
  const hi = altWord(codeU, valU, uomU);
  if (lo === "the surface" && hi) return `surface to ${hi}`;
  if (lo && hi) return `${lo} to ${hi}`;
  return lo || hi;
}

function clock(iso, zone) {
  const m = String(iso || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) return "";
  const z = String(zone || "").toUpperCase();
  return z && z !== "UTC" ? `${m[1]} ${m[2]} UTC (${z})` : `${m[1]} ${m[2]} UTC`;
}

export function parseTfrXml(xml) {
  const raw = String(xml || "");
  const cut = raw.search(/<html[\s>]/i);
  const body = cut > 0 ? raw.slice(0, cut) : raw;
  const not = body.match(/<Not>([\s\S]*?)<\/Not>/);
  const block = not ? not[1] : body;
  const authorityRaw = (block.match(/<TfrNot>\s*<codeType>([^<]+)<\/codeType>/) || [])[1] || "";
  const authority = /^\d/.test(authorityRaw.trim()) ? `14 CFR ${authorityRaw.trim()}` : authorityRaw.trim();
  const zone = tag(block, "codeTimeZone");
  const beginIso =
    (block.match(/<dateEffective>([^<]+)<\/dateEffective>/) || [])[1] ||
    (block.match(/<dateIssued>([^<]+)<\/dateIssued>/) || [])[1] ||
    "";
  const endIso = (block.match(/<dateExpire>([^<]+)<\/dateExpire>/) || [])[1] || "";
  const groups = block.match(/<TFRAreaGroup>[\s\S]*?<\/TFRAreaGroup>/g) || [];
  const areas = [];
  for (const g of groups) {
    const ase = (g.match(/<aseTFRArea>[\s\S]*?<\/aseTFRArea>/) || [""])[0];
    if (!ase) continue;
    const radius = g.match(/<valRadiusArc>([^<]+)<\/valRadiusArc>\s*<uomRadiusArc>([^<]+)<\/uomRadiusArc>/);
    areas.push({
      name: tag(ase, "txtName") || "Area",
      altitude: altBand(
        tag(ase, "codeDistVerUpper"),
        tag(ase, "valDistVerUpper"),
        tag(ase, "uomDistVerUpper"),
        tag(ase, "codeDistVerLower"),
        tag(ase, "valDistVerLower"),
        tag(ase, "uomDistVerLower"),
      ),
      radius: radius ? `${trimNum(radius[1].trim())} ${radius[2].trim()}` : "",
    });
  }
  return {
    authority,
    location: tag(block, "txtNameCity"),
    state: tag(block, "txtNameUSState"),
    artcc: tag(block, "codeFacility"),
    begin: clock(beginIso, zone),
    end: endIso ? clock(endIso, zone) : "Until further notice",
    localName: tag(block, "txtLocalName"),
    areas,
  };
}

/** The stated purpose, kept for history only. */
export function tfrPurpose(xml) {
  const body = String(xml || "").split(/<html[\s>]/i)[0];
  return tag(body, "txtDescrPurpose").slice(0, 400);
}
