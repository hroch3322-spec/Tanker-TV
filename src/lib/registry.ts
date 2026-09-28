import { cruiseTas } from "./cruise";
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

/** Turn a registry record into the editor fields. No network. */
export function registryFill(rec: RegistryAircraft): RegistryFill {
  const manufacturer = clean(rec.manufacturer);
  const model = clean(rec.model);
  let label = model;
  if (manufacturer && (!model || !model.toLowerCase().startsWith(manufacturer.toLowerCase()))) {
    label = model ? manufacturer + " " + model : manufacturer;
  }
  const fromIcao = keyFor(rec.icao);
  const fromLabel = keyFor(label);
  const fromModel = keyFor(model);
  const sil = fromIcao !== "GENERIC" ? fromIcao : fromLabel !== "GENERIC" ? fromLabel : fromModel !== "GENERIC" ? fromModel : "";
  const hex = clean(rec.hex).toLowerCase();
  return { label, sil, hex: /^[0-9a-f]{6}$/.test(hex) ? hex : "", spd: cruiseTas(sil) };
}
