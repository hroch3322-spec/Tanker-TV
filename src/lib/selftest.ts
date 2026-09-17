import type { Base, Tail } from "../types";
import { ETE_MODELS } from "./ete";

export const EXPECT_BASES = 67;
export const EXPECT_FLEET = 39;
export const EXPECT_VLAT_BASES = 19;
export const EXPECT_VLAT_FLEET = 4;

export function selfTest(B: Base[], F: Tail[]): string[] {
  const fail: string[] = [];
  if (B.length !== EXPECT_BASES)
    fail.push(`base count ${B.length}, expected ${EXPECT_BASES}`);
  if (F.length !== EXPECT_FLEET)
    fail.push(`fleet count ${F.length}, expected ${EXPECT_FLEET}`);
  const vb = B.filter((b) => b.v).length;
  const vf = F.filter((f) => f.v).length;
  if (vb !== EXPECT_VLAT_BASES)
    fail.push(`VLAT bases ${vb}, expected ${EXPECT_VLAT_BASES}`);
  if (vf !== EXPECT_VLAT_FLEET)
    fail.push(`VLAT ships ${vf}, expected ${EXPECT_VLAT_FLEET}`);

  const seenCode: Record<string, number> = {};
  for (const b of B) {
    const id = b.c || b.n || "?";
    if (!isFinite(b.la) || !isFinite(b.lo)) fail.push(`${id}: non-numeric coord`);
    else if (!(b.la >= 18 && b.la <= 72 && b.lo >= -170 && b.lo <= -66))
      fail.push(`${id}: coord ${b.la},${b.lo} outside N. America`);
    if (b.v && !b.l)
      fail.push(`${id}: VLAT-capable but not LAT-capable (flag conflict)`);
    if (!b.c) fail.push(`${b.n || "?"}: missing base code`);
    else {
      if (seenCode[b.c]) fail.push(`duplicate base code ${b.c}`);
      seenCode[b.c] = 1;
    }
  }

  const seenHex: Record<string, number> = {};
  for (const f of F) {
    const id = f.id || f.r || "?";
    if (!/^[0-9a-f]{6}$/.test(f.h || ""))
      fail.push(`${id}: bad ICAO hex "${f.h}"`);
    else {
      if (seenHex[f.h]) fail.push(`duplicate hex ${f.h}`);
      seenHex[f.h] = 1;
    }
    if (!isFinite(f.g)) fail.push(`${id}: non-numeric tank capacity`);
    if (!ETE_MODELS.some((m) => m.match && m.match.test(f.t)))
      fail.push(`${id}: type "${f.t}" has no ETE speed entry`);
  }
  return fail;
}
