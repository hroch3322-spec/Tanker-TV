/** Current-incident lookup. Matches the NIFC list the board already holds. */

export type FireQuery = {
  name: string;
  state?: string | null;
  irwin?: string | null;
  category?: string | null;
  code?: string | null;
  uid?: string | null;
  city?: string | null;
  county?: string | null;
  gacc?: string | null;
  dispatch?: string | null;
  complex?: string | null;
  acres?: number | null;
};

const STATE_NAME: Record<string, string> = {
  alabama: "al",
  alaska: "ak",
  arizona: "az",
  arkansas: "ar",
  california: "ca",
  colorado: "co",
  connecticut: "ct",
  delaware: "de",
  "district of columbia": "dc",
  florida: "fl",
  georgia: "ga",
  hawaii: "hi",
  idaho: "id",
  illinois: "il",
  indiana: "in",
  iowa: "ia",
  kansas: "ks",
  kentucky: "ky",
  louisiana: "la",
  maine: "me",
  maryland: "md",
  massachusetts: "ma",
  michigan: "mi",
  minnesota: "mn",
  mississippi: "ms",
  missouri: "mo",
  montana: "mt",
  nebraska: "ne",
  nevada: "nv",
  "new hampshire": "nh",
  "new jersey": "nj",
  "new mexico": "nm",
  "new york": "ny",
  "north carolina": "nc",
  "north dakota": "nd",
  ohio: "oh",
  oklahoma: "ok",
  oregon: "or",
  pennsylvania: "pa",
  "rhode island": "ri",
  "south carolina": "sc",
  "south dakota": "sd",
  tennessee: "tn",
  texas: "tx",
  utah: "ut",
  vermont: "vt",
  virginia: "va",
  washington: "wa",
  "west virginia": "wv",
  wisconsin: "wi",
  wyoming: "wy",
};

function norm(s: string | null | undefined): string {
  return (s || "").toLowerCase().replace(/[{}]/g, "").trim();
}

function stateCode(st: string | null | undefined): string {
  return norm(st).replace(/^us-/, "");
}

function tokens(s: string): string[] {
  return norm(s).split(/[^a-z0-9]+/).filter(Boolean);
}

function wordHits(item: FireQuery, word: string): boolean {
  const st = stateCode(item.state);
  const name = norm(item.name);
  const code = norm(item.code);
  const uid = norm(item.uid);
  const irwin = norm(item.irwin);
  const place = [item.city, item.county, item.gacc, item.dispatch, item.category, item.complex, item.state]
    .map((p) => norm(p))
    .join(" ");
  if (word.length <= 2) {
    return (
      st === word ||
      code === word ||
      norm(item.category) === word ||
      tokens(name).includes(word) ||
      tokens(uid).includes(word) ||
      tokens(place).includes(word)
    );
  }
  return name.includes(word) || code.includes(word) || uid.includes(word) || irwin.includes(word) || place.includes(word);
}

/** Walk the query. A state name counts when the incident is in that state, or as plain text when it is not. */
function covered(item: FireQuery, words: string[]): { ok: boolean; literals: number } {
  const st = stateCode(item.state);
  let i = 0;
  let literals = 0;
  while (i < words.length) {
    let ate = 0;
    const max = Math.min(3, words.length - i);
    for (let len = max; len >= 1; len--) {
      const phrase = words.slice(i, i + len).join(" ");
      const abbr = STATE_NAME[phrase];
      if (abbr && st === abbr) {
        ate = len;
        break;
      }
    }
    if (ate) {
      i += ate;
      continue;
    }
    if (!wordHits(item, words[i])) return { ok: false, literals };
    literals++;
    i++;
  }
  return { ok: true, literals };
}

function score(item: FireQuery, query: string): number {
  const name = norm(item.name);
  const q = norm(query);
  let s = 0;
  if (name === q) s += 100;
  else if (name.startsWith(q)) s += 60;
  else if (q.length >= 2 && name.includes(q)) s += 30;
  if (norm(item.code) === q) s += 80;
  if (norm(item.uid).includes(q)) s += 40;
  if (norm(item.irwin).includes(q)) s += 40;
  return s;
}

export function matchFires<T extends FireQuery>(list: T[], query: string, limit = 12): { hits: T[]; total: number } {
  const q = norm(query).replace(/\s+/g, " ");
  if (q.length < 2) return { hits: [], total: 0 };
  const words = q.split(" ").filter(Boolean);
  const hits: { item: T; score: number; literals: number }[] = [];
  for (const item of list) {
    const c = covered(item, words);
    if (!c.ok) continue;
    hits.push({ item, score: score(item, q), literals: c.literals });
  }
  const stateOnly = hits.length > 0 && hits.every((h) => h.literals === 0);
  hits.sort((a, b) => {
    if (stateOnly) {
      const acres = (b.item.acres || 0) - (a.item.acres || 0);
      if (acres) return acres;
    } else if (b.score !== a.score) return b.score - a.score;
    return a.item.name.localeCompare(b.item.name);
  });
  return { hits: hits.slice(0, limit).map((h) => h.item), total: hits.length };
}
