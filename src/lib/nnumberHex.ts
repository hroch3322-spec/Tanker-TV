/** U.S. N-number to the FAA Mode S address. Letters I and O are not used. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const HEX_BASE = 0xa00000;
const SUFFIX_CNT: Record<number, number> = { 1: 601, 2: 601, 3: 601, 4: 25, 5: 1 };
const SUBTREE_CNT: Record<number, number> = { 5: 1 };
for (let len = 4; len >= 1; len--) SUBTREE_CNT[len] = SUFFIX_CNT[len] + 10 * SUBTREE_CNT[len + 1];

const N_RE = /^N([1-9]\d{0,4})([A-HJ-NP-Z]{0,2})$/;

function suffixOffset(rootLen: number, suffix: string): number {
  if (!suffix) return 0;
  const first = LETTERS.indexOf(suffix[0]);
  if (first < 0) return -1;
  if (suffix.length === 1) return 1 + (rootLen === 4 ? first : first * 25);
  if (rootLen >= 4 || suffix.length > 2) return -1;
  const second = LETTERS.indexOf(suffix[1]);
  if (second < 0) return -1;
  return 2 + first * 25 + second;
}

/** Canonical hex for a U.S. N-number, or "" when the registration is not a U.S. N-number. */
export function hexForNNumber(raw: string): string {
  const n = String(raw || "")
    .trim()
    .toUpperCase();
  const match = N_RE.exec(n);
  if (!match) return "";
  const digits = match[1];
  const suffix = match[2];
  const rootLen = digits.length;
  if (rootLen === 5 && suffix) return "";
  if (rootLen === 4 && suffix.length > 1) return "";
  let idx = (Number(digits[0]) - 1) * SUBTREE_CNT[1];
  let prefixLen = 1;
  for (const digit of digits.slice(1)) {
    idx += SUFFIX_CNT[prefixLen];
    idx += Number(digit) * SUBTREE_CNT[prefixLen + 1];
    prefixLen += 1;
  }
  const off = suffixOffset(rootLen, suffix);
  if (off < 0) return "";
  idx += off;
  return (HEX_BASE + idx + 1).toString(16).padStart(6, "0");
}
