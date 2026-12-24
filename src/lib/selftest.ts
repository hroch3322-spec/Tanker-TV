import type { Base, Tail } from "../types";
import { ETE_MODELS } from "./ete";
import { hasHex, isTanker, kindOf } from "./fleetFilter";
import { hexForNNumber } from "./nnumberHex";

export const EXPECT_BASES = 67;
export const EXPECT_FLEET = 155;
export const EXPECT_VLAT_BASES = 19;
export const EXPECT_VLAT_FLEET = 4;
export const EXPECT_LAT_FLEET = 66;
export const EXPECT_SCOOPER = 7;
export const EXPECT_LEAD = 33;
export const EXPECT_AA = 45;

export function selfTest(B: Base[], F: Tail[]): string[] {
  const fail: string[] = [];
  if (B.length !== EXPECT_BASES)
    fail.push(`base count ${B.length}, expected ${EXPECT_BASES}`);
  if (F.length !== EXPECT_FLEET)
    fail.push(`fleet count ${F.length}, expected ${EXPECT_FLEET}`);
  const vb = B.filter((b) => b.v).length;
  const counts = { lat: 0, vlat: 0, scooper: 0, lead: 0, aa: 0 };
  for (const f of F) counts[kindOf(f)]++;
  if (vb !== EXPECT_VLAT_BASES)
    fail.push(`VLAT bases ${vb}, expected ${EXPECT_VLAT_BASES}`);
  if (counts.vlat !== EXPECT_VLAT_FLEET)
    fail.push(`VLAT ships ${counts.vlat}, expected ${EXPECT_VLAT_FLEET}`);
  if (counts.lat !== EXPECT_LAT_FLEET)
    fail.push(`LAT ships ${counts.lat}, expected ${EXPECT_LAT_FLEET}`);
  if (counts.scooper !== EXPECT_SCOOPER)
    fail.push(`scoopers ${counts.scooper}, expected ${EXPECT_SCOOPER}`);
  if (counts.lead !== EXPECT_LEAD)
    fail.push(`leads/ASMs ${counts.lead}, expected ${EXPECT_LEAD}`);
  if (counts.aa !== EXPECT_AA)
    fail.push(`air attacks ${counts.aa}, expected ${EXPECT_AA}`);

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
    if (b.mp) {
      for (const pair of b.mp) {
        if (!Array.isArray(pair) || pair.length !== 2 || !/^\d{4}-\d{2}-\d{2}$/.test(pair[0]) || !/^\d{4}-\d{2}-\d{2}$/.test(pair[1]) || pair[0] > pair[1])
          fail.push(`${id}: bad MAP window ${JSON.stringify(pair)}`);
      }
    }
  }

  const seenHex: Record<string, number> = {};
  const seenId: Record<string, number> = {};
  for (const f of F) {
    const id = f.id || f.r || "?";
    if (!f.id) fail.push(`${id}: missing callsign/id`);
    else {
      if (seenId[f.id]) fail.push(`duplicate id ${f.id}`);
      seenId[f.id] = 1;
    }
    if (!f.k) fail.push(`${id}: missing fleet kind`);
    if (f.v && kindOf(f) !== "vlat") fail.push(`${id}: v flag set but kind is ${kindOf(f)}`);
    if (!f.v && kindOf(f) === "vlat") fail.push(`${id}: VLAT kind without v flag`);
    if (hasHex(f)) {
      if (seenHex[f.h]) fail.push(`duplicate hex ${f.h}`);
      seenHex[f.h] = 1;
    } else if (f.r) {
      // Pending tails with no N-number yet (e.g. CAL FIRE HC-130s) may omit hex.
      fail.push(`${id}: bad ICAO hex "${f.h}"`);
    }
    const reg = String(f.r || "").toUpperCase();
    if (/^N[1-9]/.test(reg)) {
      const want = hexForNNumber(reg);
      if (!want || want !== String(f.h || "").toLowerCase())
        fail.push(`${id}: N-number ${reg} does not match hex ${f.h || "(blank)"}`);
    }
    if (!isFinite(f.g)) fail.push(`${id}: non-numeric tank capacity`);
    if (isTanker(f) && !(f.g > 0)) fail.push(`${id}: tanker missing tank capacity`);
    if (isTanker(f) && !ETE_MODELS.some((m) => m.match && m.match.test(f.t)))
      fail.push(`${id}: type "${f.t}" has no ETE speed entry`);
    if (f.mp) {
      for (const pair of f.mp) {
        if (!Array.isArray(pair) || pair.length !== 2 || !/^\d{4}-\d{2}-\d{2}$/.test(pair[0]) || !/^\d{4}-\d{2}-\d{2}$/.test(pair[1]) || pair[0] > pair[1])
          fail.push(`${id}: bad MAP window ${JSON.stringify(pair)}`);
      }
    }
    if (f.do) {
      let prev = "";
      for (const d of f.do) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail.push(`${id}: bad day off ${d}`);
        else if (d <= prev) fail.push(`${id}: days off not sorted unique at ${d}`);
        prev = d;
      }
    }
  }
  return fail;
}
