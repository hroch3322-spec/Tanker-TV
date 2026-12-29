export type LastSeenStatus =
  | "parked"
  | "parked off airport"
  | "likely landed"
  | "lost in the air"
  | "never recorded"
  | "not seen in 30 days";

export type LastSeenRow = {
  id: string;
  hex: string | null;
  t: number | null;
  lat: number | null;
  lon: number | null;
  alt: "ground" | number | null;
  status: LastSeenStatus;
  place: Exclude<LastSeenStatus, "never recorded" | "not seen in 30 days"> | null;
  code: string | null;
  base: boolean;
  zone: string | null;
};

export function lastSeenStamp(ms: number, zone: string): string {
  const when = new Date(ms);
  const date = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }).format(when);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(when);
  const short = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short", hour: "numeric" })
    .formatToParts(when)
    .find((part) => part.type === "timeZoneName")?.value;
  return `${date}, ${time} ${short || zone}`;
}

export function lastSeenLabel(row: LastSeenRow, baseName?: string | null): string {
  if (row.t == null || row.lat == null || row.lon == null || !row.zone) return "Never recorded";
  const stamp = "last seen " + lastSeenStamp(row.t, row.zone);
  const place = row.place || row.status;
  if (place === "parked" && row.base && row.code) {
    return `Parked at ${baseName || row.code} (${row.code}), ${stamp}`;
  }
  if (place === "likely landed" && row.code) {
    const where = row.base && baseName ? `${baseName} (${row.code})` : row.code;
    return `Likely landed at ${where}, landing not seen, ${stamp}`;
  }
  if (place === "parked" && row.code) return `Parked at ${row.code}, ${stamp}`;
  if (place === "parked off airport") {
    const near = row.code ? ` near ${row.code}` : ` near ${row.lat.toFixed(2)}, ${row.lon.toFixed(2)}`;
    return `On the ground${near}, ${stamp}`;
  }
  const near = row.code ? ` near ${row.code}` : "";
  return `Last seen in the air${near}, ${stamp}`;
}

export function indexLastSeen(rows: LastSeenRow[] | null | undefined): Map<string, LastSeenRow> {
  const map = new Map<string, LastSeenRow>();
  for (const row of rows || []) {
    if (row.hex) map.set(row.hex, row);
    map.set(row.id, row);
  }
  return map;
}
