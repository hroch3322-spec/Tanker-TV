/** Suppression strings a DOI bureau writes on a pay document for one fire. */
export type DoiPayCodes = {
  blm: string;
  fws: string;
  bia: string;
  /** Functional area only. NPS releases the WBS; this is not a WBS. */
  nps: string;
};

/**
 * Build the four bureau suppression strings from the shared four-character FireCode.
 * Returns null when the incident has no FireCode. Does not include a home-unit cost center.
 * NPS is the suppression functional area only.
 */
export function doiPayCodes(fireCode: string | null | undefined): DoiPayCodes | null {
  const code = (fireCode ?? "").trim().toUpperCase();
  if (!code) return null;
  return {
    blm: `LF2000000 HU0000 LFSP${code}0000`,
    fws: `FF.F2000000${code}0`,
    bia: `AF2001010.999900 AFSP${code}0000.00000`,
    nps: "PF200SP85.WW0000",
  };
}
