/** Allow a second or two of clock and age rounding before a position counts as newer. */
export const FIRE_TIME_SLACK_MS = 2000;

export function positionAgeWithSnapshot(seen: number, ageSec: number): number {
  const feedAge = Number.isFinite(seen) ? seen : 0;
  const snapshotAge = Number.isFinite(ageSec) ? Math.max(0, ageSec) : 0;
  return feedAge + snapshotAge;
}

/** When the position was actually observed: answer time minus its total age. */
export function positionTimeMs(answerTimeMs: number, totalAgeSec: number): number {
  const age = Number.isFinite(totalAgeSec) ? Math.max(0, totalAgeSec) : 0;
  return answerTimeMs - age * 1000;
}

export function positionIsNewer(prevTimeMs: number, nextTimeMs: number): boolean {
  return nextTimeMs - prevTimeMs > FIRE_TIME_SLACK_MS;
}

/** Minutes between two real position times, capped at 1.5 minutes for one step. */
export function dwellAddMinutes(prevPosTimeMs: number, nextPosTimeMs: number): number {
  return Math.min(Math.max((nextPosTimeMs - prevPosTimeMs) / 60000, 0), 1.5);
}

export type DwellClock = {
  min: number;
  lastPosTime: number | null;
};

/** Add near-fire time only when the position itself is newer. A held position leaves the last counted time unchanged. */
export function advanceDwell(state: DwellClock, answerTime: number, totalAgeSec: number): DwellClock {
  const posTime = positionTimeMs(answerTime, totalAgeSec);
  if (state.lastPosTime == null) {
    return { min: state.min, lastPosTime: posTime };
  }
  if (!positionIsNewer(state.lastPosTime, posTime)) {
    return state;
  }
  const prevMs = Math.round(state.min * 60000);
  const addMs = Math.round(dwellAddMinutes(state.lastPosTime, posTime) * 60000);
  return {
    min: (prevMs + addMs) / 60000,
    lastPosTime: posTime,
  };
}

export function dwellMinutesForSamples(samples: { answerTime: number; totalAgeSec: number }[]): number {
  let state: DwellClock = { min: 0, lastPosTime: null };
  for (const sample of samples) state = advanceDwell(state, sample.answerTime, sample.totalAgeSec);
  return state.min;
}
