export type TrackPoint = {
  t: number;
  lat: number;
  lon: number;
  ground: boolean;
  gs: number | null;
  altFt: number | null;
  heightFt: number | null;
  groundFt: number | null;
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
