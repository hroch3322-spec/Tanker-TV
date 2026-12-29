export function tailError(t: { id?: string; h?: string; k?: string; g?: number; role?: string; delay?: number; spd?: number; mp?: [string, string][]; do?: string[] }, others: { id?: string; h?: string }[]): string | null;
export function baseError(b: { n?: string; c?: string; g?: string; la?: number; lo?: number; el?: number; mp?: [string, string][] }, others: { c?: string }[]): string | null;
export function cleanTail(raw: unknown): { tail: Record<string, unknown> } | { error: string };
export function cleanBase(raw: unknown): { base: Record<string, unknown> } | { error: string };
export function cleanName(value: unknown): { name: string } | { error: string };
export function daysOffLogText(before: { do?: unknown; wk?: unknown } | null | undefined, after: { do?: unknown; wk?: unknown } | null | undefined): string;
export function daysOffConflictText(theirs: { do?: unknown; wk?: unknown; staff7?: unknown } | null | undefined, mine: { do?: unknown; wk?: unknown; staff7?: unknown } | null | undefined, undo?: boolean): string;
