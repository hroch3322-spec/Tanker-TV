/** A held snapshot repeats the same place and the same feed age. */
export function repeatedFireSample(
  prev: { lat: number; lon: number; seen: number },
  next: { lat: number; lon: number; seen: number },
): boolean {
  return prev.lat === next.lat && prev.lon === next.lon && prev.seen === next.seen;
}

export function positionAgeWithSnapshot(seen: number, ageSec: number): number {
  const feedAge = Number.isFinite(seen) ? seen : 0;
  const snapshotAge = Number.isFinite(ageSec) ? Math.max(0, ageSec) : 0;
  return feedAge + snapshotAge;
}

/**
 * Minutes counted near a fire. A repeated position adds nothing.
 * Working starts at 6 minutes.
 */
export function dwellMinutesForSamples(
  samples: { lat: number; lon: number; seen: number; ts: number }[],
): number {
  let min = 0;
  let prev: { lat: number; lon: number; seen: number; ts: number } | null = null;
  for (const sample of samples) {
    if (prev && repeatedFireSample(prev, sample)) {
      prev = sample;
      continue;
    }
    if (prev) min += Math.min(Math.max((sample.ts - prev.ts) / 60000, 0), 1.5);
    prev = sample;
  }
  return min;
}
