/** Copied word for word from the published PDF. Do not edit by hand. */
export const LOW_LIGHT_SOURCE = {
  name: "NWCG Standards for Aerial Supervision",
  number: "PMS 505",
  edition: "December 2026",
  chapter: "Chapter 3",
  section: "Low Light Conditions (Sunrise and Sunset)",
  page: 39,
  url: "https://www.nwcg.gov/publications/pms505",
};

export const LOW_LIGHT_TEXT = {
  // Lines 8-9
  daylight: "Daylight hours are defined as 30 minutes prior to sunrise through 30 minutes after sunset as noted in the figure below.",
  // Lines 9-14
  supervision: "Low-level fixed-wing operations are permitted 30 minutes before and after sunrise, as well as 30 minutes before and after sunset, but must have concurrence by the involved flight crews and aerial supervision must be on scene (lead, ATCO, ASM, or ATGS). Multi-engine aircraft empty of retardant may fly to assigned bases after daylight hours. Daylight hours may be further limited at the discretion of the pilot, aviation manager, ATGS, ASM, or leadplane because of low visibility conditions caused by smoke, shadows, or other environmental factors.",
  // Lines 16-17
  alaska: "Note: In Alaska, fixed-wing dropping operations shall not be authorized during periods outside of civil twilight.",
  // Lines 21-22
  seat: "Note: Single-Engine Airtankers (SEATs) and helicopters are limited to flight during official daylight hours.",
  // Lines 23-24
  sunSource: "Note: Sunrise and sunset are determined by the official sunrise and sunset tables of the nearest reload base.",
  // Figure 3, first note in the picture
  figSingle: "Note: Single engine/VFR aircraft, sunrise and sunset are determined by the official sunrise and sunset tables of the nearest reload base.",
  // Figure 3, second note in the picture
  figMulti: "Note: Multi-engine/IFR aircraft sunrise and sunset are determined by the GPS coordinates of the incident.",
};

const s = LOW_LIGHT_SOURCE;
export const LOW_LIGHT_CITE = `${s.name}, ${s.number}, ${s.edition}, page ${s.page}`;
