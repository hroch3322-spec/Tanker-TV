import { typicalCruiseKt } from "./cruise";
import { keyFor } from "./silhouettes";

/** Fields the registration proxy returns. Owner is not included. */
export type RegistryAircraft = {
  manufacturer?: string | null;
  model?: string | null;
  icao?: string | null;
  hex?: string | null;
};

/** Make and model label, silhouette key (empty when none matches), hex, and typical cruise. */
export type RegistryFill = {
  label: string;
  sil: string;
  hex: string;
  spd: number | null;
};

function clean(s: string | null | undefined): string {
  return String(s || "").trim();
}

/**
 * FAA model codes that are not the name the rest of the tool matches.
 * B200 is a King Air 200. Model 550 from Cessna is a Citation II.
 */
function normalize(manufacturer: string, model: string, icao: string): { manufacturer: string; model: string; icao: string } {
  if (/^(b200|b200gt)$/i.test(model)) {
    return {
      manufacturer: "Beechcraft",
      model: "King Air " + model.toUpperCase(),
      icao: keyFor(icao) === "GENERIC" ? "BE20" : icao,
    };
  }
  if (/cessna/i.test(manufacturer) && model === "550") {
    return {
      manufacturer: "Cessna",
      model: "Citation II",
      icao: keyFor(icao) === "GENERIC" ? "C550" : icao,
    };
  }
  return { manufacturer, model, icao };
}

/** Turn a registry record into the editor fields. No network. */
export function registryFill(rec: RegistryAircraft): RegistryFill {
  const norm = normalize(clean(rec.manufacturer), clean(rec.model), clean(rec.icao));
  const manufacturer = norm.manufacturer;
  const model = norm.model;
  let label = model;
  if (manufacturer && (!model || !model.toLowerCase().startsWith(manufacturer.toLowerCase()))) {
    label = model ? manufacturer + " " + model : manufacturer;
  }
  const fromIcao = keyFor(norm.icao);
  const fromLabel = keyFor(label);
  const fromModel = keyFor(model);
  const sil = fromIcao !== "GENERIC" ? fromIcao : fromLabel !== "GENERIC" ? fromLabel : fromModel !== "GENERIC" ? fromModel : "";
  const hex = clean(rec.hex).toLowerCase();
  const spd = typicalCruiseKt(label) ?? typicalCruiseKt(model);
  return { label, sil, hex: /^[0-9a-f]{6}$/.test(hex) ? hex : "", spd };
}
