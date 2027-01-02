export type TrackPoint = {
  t: number;
  lat: number;
  lon: number;
  ground: boolean;
  gs: number | null;
  altFt: number | null;
  heightFt: number | null;
  groundFt: number | null;
  /** Coordinates when this point is far from any U.S. field. */
  far?: string;
};

export function trackColor(point: TrackPoint) {
  if (point.ground) return "#000000";
  if (point.heightFt == null) return "#888888";
  if (point.heightFt < 500) return "#E6007A";
  if (point.heightFt <= 1500) return "#E69F00";
  return "#0072B2";
}

export function segmentStyle(a: TrackPoint, b: TrackPoint) {
  if (b.t - a.t > 30000) return { color: "#888888", dashed: true, weight: 2 };
  if (a.ground || b.ground) return { color: "#000000", dashed: false, weight: 4 };
  return { color: trackColor(a), dashed: false, weight: 4 };
}

export function chartFeet(point: TrackPoint) {
  if (point.ground) return 0;
  if (point.heightFt == null) return null;
  return point.heightFt;
}

export function chartLines(points: TrackPoint[]) {
  const lines: { style: ReturnType<typeof segmentStyle>; points: { t: number; feet: number }[] }[] = [];
  for (const line of joinTrackLines(points)) {
    let run: { t: number; feet: number }[] = [];
    const flush = () => {
      if (run.length >= 2) lines.push({ style: line.style, points: run });
      run = [];
    };
    for (const point of line.points) {
      const feet = chartFeet(point);
      if (feet == null) flush();
      else run.push({ t: point.t, feet });
    }
    flush();
  }
  return lines;
}

export function joinTrackLines(points: TrackPoint[]) {
  const lines: { style: ReturnType<typeof segmentStyle>; points: TrackPoint[] }[] = [];
  for (let i = 1; i < points.length; i++) {
    const style = segmentStyle(points[i - 1], points[i]);
    const last = lines[lines.length - 1];
    const same = last && last.style.color === style.color && last.style.dashed === style.dashed && last.style.weight === style.weight;
    if (same) last.points.push(points[i]);
    else lines.push({ style, points: [points[i - 1], points[i]] });
  }
  return lines;
}

export function chartHeightLabels(marks: number[], yOf: (mark: number) => number, minGap = 14) {
  const unique = [...new Set(marks)].sort((a, b) => a - b);
  if (!unique.length) return [];
  const top = unique[unique.length - 1];
  const kept: number[] = [];
  for (const mark of unique) {
    if (mark === top) continue;
    const y = yOf(mark);
    const overlaps = kept.some((other) => Math.abs(yOf(other) - y) < minGap);
    if (mark === unique[0] || !overlaps) kept.push(mark);
  }
  const topY = yOf(top);
  const visible = kept.filter((mark) => Math.abs(yOf(mark) - topY) >= minGap);
  visible.push(top);
  return visible;
}

export function takeoffIndex(points: TrackPoint[]) {
  const index = points.findIndex((point) => !point.ground);
  return index < 0 ? 0 : index;
}

export function markerFacts(point: TrackPoint, clock: string, zoneShort: string) {
  const time = `${clock} ${zoneShort}`.trim() || "unknown";
  const above = point.ground ? "On the ground" : point.heightFt == null ? "unknown" : `about ${point.heightFt.toLocaleString("en-US")} ft AGL`;
  const altitude = point.altFt == null ? "unknown" : `${point.altFt.toLocaleString("en-US")} ft MSL`;
  const speed = point.gs == null ? "unknown" : `${Math.round(point.gs)} kt`;
  return { time, above, altitude, speed };
}

export function feetLabel(value: number) {
  return Math.round(value).toLocaleString("en-US");
}

export function chartViewBox(width: number, height: number) {
  return `0 0 ${Math.round(width)} ${Math.round(height)}`;
}

export function shouldRefreshLeg(open: boolean, lastT: number | null, now: number) {
  return !!open && lastT != null && now - lastT < 10 * 60000;
}

export function createTrackSession() {
  let seq = 0;
  let picked: string | null = null;
  let zoomed = false;
  let marker = 0;
  return {
    begin(key: string) {
      seq += 1;
      picked = key;
      zoomed = false;
      return seq;
    },
    accept(id: number) {
      return id === seq;
    },
    markZoomed() {
      zoomed = true;
    },
    shouldZoom() {
      return !zoomed;
    },
    refreshKeeps() {
      return { picked, marker, zoomed };
    },
    refresh() {
      return seq;
    },
    setMarker(index: number) {
      marker = index;
    },
    clear() {
      seq += 1;
      picked = null;
      zoomed = false;
      marker = 0;
    },
    picked() {
      return picked;
    },
  };
}
