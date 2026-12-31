import L from "leaflet";

type Point = { la: number; lo: number };

type MapState = {
  map: L.Map;
  house: L.Marker | null;
  spots: L.Marker[];
  lines: L.Polyline[];
  selected: number;
  undo: { la: string; lo: string; ja: Point[] }[];
  movedByHand: boolean;
};

let live: MapState | null = null;

const HOUSE = `<svg viewBox="0 0 18 18" width="40" height="40" aria-hidden="true"><path d="M9 1.2 L16.2 8.2 V16.6 H11.2 V10.4 H6.8 V16.6 H1.8 V8.2 Z" fill="#2E7D4F" stroke="#16232E" stroke-width="1.2"/></svg>`;

function houseIcon(selected: boolean) {
  return L.divIcon({
    className: "edhouse" + (selected ? " on" : ""),
    iconSize: [40, 40],
    iconAnchor: [20, 40],
    html: HOUSE,
  });
}

function spotIcon(n: number, selected: boolean) {
  return L.divIcon({
    className: "edspot" + (selected ? " on" : ""),
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<span>${n}</span>`,
  });
}

function readInputs(): { la: string; lo: string; ja: Point[] } {
  const la = (document.querySelector('#edForm [data-f="la"]') as HTMLInputElement | null)?.value || "";
  const lo = (document.querySelector('#edForm [data-f="lo"]') as HTMLInputElement | null)?.value || "";
  const ja: Point[] = [];
  document.querySelectorAll<HTMLElement>("#edForm [data-ja]").forEach((row) => {
    const a = (row.querySelector("[data-jala]") as HTMLInputElement).value.trim();
    const o = (row.querySelector("[data-jalo]") as HTMLInputElement).value.trim();
    ja.push({ la: a ? Number(a) : Number.NaN, lo: o ? Number(o) : Number.NaN });
  });
  return { la, lo, ja };
}

function writeHouse(la: number, lo: number) {
  const laEl = document.querySelector('#edForm [data-f="la"]') as HTMLInputElement | null;
  const loEl = document.querySelector('#edForm [data-f="lo"]') as HTMLInputElement | null;
  if (laEl) laEl.value = la.toFixed(6);
  if (loEl) loEl.value = lo.toFixed(6);
}

function writeSpot(index: number, la: number, lo: number) {
  const row = document.querySelectorAll<HTMLElement>("#edForm [data-ja]")[index];
  if (!row) return;
  (row.querySelector("[data-jala]") as HTMLInputElement).value = la.toFixed(6);
  (row.querySelector("[data-jalo]") as HTMLInputElement).value = lo.toFixed(6);
}

function finite(la: number, lo: number) {
  return Number.isFinite(la) && Number.isFinite(lo) && la >= 18 && la <= 72 && lo >= -170 && lo <= -66;
}

function west(lo: number) {
  return lo > 0 && lo <= 180 ? -lo : lo;
}

function pushUndo() {
  if (!live) return;
  live.undo.push(readInputs());
  if (live.undo.length > 40) live.undo.shift();
}

function paint() {
  if (!live) return;
  const now = readInputs();
  const la = Number(now.la);
  const lo = west(Number(now.lo));
  if (live.house) {
    live.map.removeLayer(live.house);
    live.house = null;
  }
  for (const spot of live.spots) live.map.removeLayer(spot);
  for (const line of live.lines) live.map.removeLayer(line);
  live.spots = [];
  live.lines = [];
  if (finite(la, lo)) {
    live.house = L.marker([la, lo], { draggable: true, keyboard: true, icon: houseIcon(live.selected === -1), title: "Base" }).addTo(live.map);
    live.house.on("dragstart", () => pushUndo());
    live.house.on("drag", () => {
      const at = live!.house!.getLatLng();
      writeHouse(at.lat, at.lng);
      live!.movedByHand = true;
      paintLines();
    });
    live.house.on("click", () => { live!.selected = -1; paint(); });
    live.house.on("keydown", (event) => nudge(event, -1));
  }
  now.ja.forEach((point, index) => {
    const plat = point.la;
    const plon = west(point.lo);
    if (!finite(plat, plon)) return;
    const marker = L.marker([plat, plon], { draggable: true, keyboard: true, icon: spotIcon(index + 1, live!.selected === index), title: "Jettison area " + (index + 1) }).addTo(live!.map);
    marker.on("dragstart", () => pushUndo());
    marker.on("drag", () => {
      const at = marker.getLatLng();
      writeSpot(index, at.lat, at.lng);
      paintLines();
    });
    marker.on("click", () => { live!.selected = index; paint(); });
    marker.on("keydown", (event) => nudge(event, index));
    live!.spots[index] = marker;
  });
  paintLines();
}

function paintLines() {
  if (!live || !live.house) return;
  for (const line of live.lines) live.map.removeLayer(line);
  live.lines = [];
  const home = live.house.getLatLng();
  for (const spot of live.spots) {
    if (!spot) continue;
    live.lines.push(L.polyline([home, spot.getLatLng()], { color: "#B0127A", weight: 2, dashArray: "6 6", interactive: false }).addTo(live.map));
  }
}

function nudge(event: L.LeafletKeyboardEvent, which: number) {
  const key = event.originalEvent.key;
  const step = 10 / 111320;
  let dLa = 0;
  let dLo = 0;
  if (key === "ArrowUp") dLa = step;
  else if (key === "ArrowDown") dLa = -step;
  else if (key === "ArrowLeft") dLo = -step;
  else if (key === "ArrowRight") dLo = step;
  else return;
  event.originalEvent.preventDefault();
  pushUndo();
  if (which < 0 && live?.house) {
    const at = live.house.getLatLng();
    writeHouse(at.lat + dLa, at.lng + dLo);
    live.movedByHand = true;
  } else if (which >= 0 && live?.spots[which]) {
    const at = live.spots[which].getLatLng();
    writeSpot(which, at.lat + dLa, at.lng + dLo);
  }
  paint();
  document.getElementById("edMapMoved")?.removeAttribute("hidden");
}

export function baseEditorMapCenter(): { la: number; lo: number } | null {
  if (!live) return null;
  const at = live.map.getCenter();
  return { la: at.lat, lo: at.lng };
}

export function destroyBaseEditorMap() {
  if (!live) return;
  live.map.remove();
  live = null;
}

export function baseMapMovedByHand() {
  return !!live?.movedByHand;
}

export function mountBaseEditorMap() {
  destroyBaseEditorMap();
  const el = document.getElementById("edBaseMap");
  if (!el) return;
  const now = readInputs();
  const la = Number(now.la);
  const lo = west(Number(now.lo));
  const start: [number, number] = finite(la, lo) ? [la, lo] : [39.5, -98.5];
  const map = L.map(el, { zoomSnap: 0.5, scrollWheelZoom: false, dragging: !L.Browser.mobile, tapHold: false }).setView(start, finite(la, lo) ? 14 : 4);
  const topo = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, attribution: "Esri, USGS" });
  const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" });
  const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, attribution: "Esri, Maxar" });
  sat.addTo(map);
  L.control.layers({ Satellite: sat, Streets: osm, Topo: topo }).addTo(map);
  live = { map, house: null, spots: [], lines: [], selected: -1, undo: [], movedByHand: false };
  map.on("click", (event) => {
    if (!live) return;
    pushUndo();
    if (live.selected < 0) {
      writeHouse(event.latlng.lat, event.latlng.lng);
      live.movedByHand = true;
    } else writeSpot(live.selected, event.latlng.lat, event.latlng.lng);
    paint();
    const faa = document.querySelector('#edForm [data-f="bf"]') as HTMLInputElement | null;
    if (faa && live.movedByHand) faa.checked = false;
  });
  map.on("mousedown", () => map.scrollWheelZoom.enable());
  el.addEventListener("touchstart", (event) => {
    if (event.touches.length >= 2) map.dragging.enable();
    else map.dragging.disable();
  }, { passive: true });
  paint();
  window.setTimeout(() => map.invalidateSize(), 50);
}

export function syncBaseEditorMapFromTyped() {
  if (!live) return;
  const now = readInputs();
  const la = Number(now.la);
  const lo = west(Number(now.lo));
  if (now.la && now.lo && !finite(la, lo)) return;
  paint();
}

export function undoBaseEditorMove() {
  if (!live || !live.undo.length) return;
  const prev = live.undo.pop()!;
  const laEl = document.querySelector('#edForm [data-f="la"]') as HTMLInputElement | null;
  const loEl = document.querySelector('#edForm [data-f="lo"]') as HTMLInputElement | null;
  if (laEl) laEl.value = prev.la;
  if (loEl) loEl.value = prev.lo;
  prev.ja.forEach((point, index) => {
    if (Number.isFinite(point.la) && Number.isFinite(point.lo)) writeSpot(index, point.la, point.lo);
  });
  paint();
}

export function noteBaseEditorTyped() {
  if (!live) return;
  pushUndo();
  live.movedByHand = true;
  syncBaseEditorMapFromTyped();
}
