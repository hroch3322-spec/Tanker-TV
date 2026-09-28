export type SuggestKind = "broken" | "add";

/** Empty means the note is specific enough to save. */
export function suggestError(kind: SuggestKind, note: string, how: string, where: string): string | null {
  if (kind === "broken") {
    if (!note.trim() || !how.trim()) return "Say exactly what is broken, and how you found it.";
    return null;
  }
  if (!note.trim() || !where.trim()) return "Say what you want added, and where you expected to find it.";
  return null;
}
