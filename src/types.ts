export type Base = {
  n: string;
  c: string;
  g: string;
  la: number;
  lo: number;
  el: number;
  v: boolean;
  l: boolean;
  m: boolean;
  /** Takes SEATs. */
  s?: boolean;
  /** Takes Cal Fire S-2Ts. */
  s2?: boolean;
  /** Retardant jettison points. */
  ja?: { la: number; lo: number }[];
  /** Where the data came from and its date. */
  src?: string;
  p: string;
  pk: string;
  ls: string;
  oc: string;
  hl: boolean;
  fl: boolean;
  hr: boolean;
  rt: string;
  rf: string;
  d: string;
  hz: string;
  bf: boolean;
  /** 2026 MAP windows from the Fixed Wing Daily Report Airtanker Base MAP (YYYY-MM-DD). */
  mp?: [string, string][];
  off?: boolean;
  offWhy?: string;
  offSince?: string;
};

export type FleetKind = "lat" | "vlat" | "seat" | "scooper" | "lead" | "aa" | "recon";
export type FleetFilter = "all" | FleetKind | "custom";

export type Tail = {
  id: string;
  r: string;
  h: string;
  t: string;
  /** Silhouette key. Empty means the make and model, then the transponder type. */
  sil?: string;
  o: string;
  g: number;
  v: boolean;
  k: FleetKind;
  /** Home base or starting location. Never a position. */
  hb?: string;
  src?: string;
  /** Non-IA rated airtanker: a Leadplane or ASM must be on scene before this ship. */
  nia?: boolean;
  /** Carded airtanker training pilot in the right seat. Clears the Non-IA requirement only. */
  aktp?: boolean;
  /** MAFFS tanker. Lead/ASM is required for every drop except a jettison area. */
  mf?: boolean;
  /** HLCO stays a role. Lead and ASM come from qualifications, not this field. */
  role?: "leadplane" | "asm" | "hlco";
  /** Qualification switches for a Lead or ASM. Served only after sign-in. */
  q?: {
    lead?: boolean;
    maffs?: boolean;
    asm?: boolean;
    evaluator?: boolean;
    finalEvaluator?: boolean;
    training?: boolean;
    recurrentDue?: boolean;
    contractAtp?: boolean;
    stateInstructorOnly?: boolean;
    leadT?: boolean;
    asmT?: boolean;
    maffsT?: boolean;
    evaluatorT?: boolean;
    finalEvaluatorT?: boolean;
  };
  off?: boolean;
  offWhy?: string;
  offSince?: string;
  offUntil?: string;
  trainFor?: "" | "lead" | "asm";
  leadShow?: string;
  leadRole?: string;
  leadWhy?: string;
  withPilot?: string;
  crewMate?: string;
  leadTrainee?: boolean;
  /** Who is on board today. Initials only. Served only after sign-in. */
  onboard?: Record<string, string | string[]>;
  /** Saved status code for today, when one was saved and its Until date has not passed. */
  ms?: string;
  statusSince?: string;
  statusUntil?: string;
  updatedAt?: number;
  updatedBy?: string;
  /** True when this row is a tail with no crew number. */
  loose?: boolean;
  /** Leadplane N-number or hex. Stars and Watch follow this, not the pilot. */
  aircraftId?: string;
  pilotId?: string;
  color?: string;
  aircraftOff?: boolean;
  aircraftOffWhy?: string;
  aircraftOffSince?: string;
  pilotOff?: boolean;
  pilotOffWhy?: string;
  /** Day the current crew was entered, YYYY-MM-DD. */
  crewEntered?: string;
  /** A crew saved for a later day. Initials only. */
  nextCrew?: { starts: string; positions: Record<string, string | string[]> };
  /** Cruise speed, knots TAS. Required for a Leadplane or ASM ETE. */
  spd?: number;
  /** Minutes from start request to airborne. Added when the Lead/ASM is still on the ground. */
  su?: number;
  /** Minutes before takeoff. Missing means the standard 10. Zero is a real choice. */
  delay?: number;
  /** 2026 MAP window from the Fixed Wing Daily Report Airtanker/Scooper Status (YYYY-MM-DD). */
  mp?: [string, string][];
  /** State contracts. `mp` stays the federal MAP. */
  sc?: { st: string; from: string; to: string }[];
  /** Scheduled days off (DO), YYYY-MM-DD. A date may fall outside the MAP. */
  do?: string[];
  /** Weekday days off. 0 is Sunday. A later row starts on its from date. */
  wk?: { days: number[]; from?: string }[];
  /** Single days off that do not follow the weekday. */
  wkAdd?: string[];
  /** Weekday days that are not off. */
  wkSkip?: string[];
  /** True only when someone chose 7 day staffing. Missing means days off were not entered. */
  staff7?: boolean;
  /** False leaves this lead out of Lead/ASM matching. Missing means it may be matched. */
  leadMatch?: boolean;
};

export type EteModel = {
  k: string;
  n: string;
  match: RegExp | null;
  fire: number;
  repo: number | null;
  sym?: string;
  note?: string;
  needs?: "v" | "m" | "s";
  estimate?: boolean;
  gal?: number;
  mil?: boolean;
};

export type RankedBase = {
  b: Base;
  d: number;
  br: number;
};
