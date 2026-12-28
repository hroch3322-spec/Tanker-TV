export const BASE_TZ: Record<string, string>;
export function tzFallback(lat: number, lon: number): string;
export function tzFor(lat: number, lon: number, nearestCode: string | null | undefined): string;
