# Tanker TV

Distance-to-fire ranking for every LAT/VLAT base, plus a live board for the LAT, VLAT, scooper, lead/ASM, and air attack roster from the 2026 Fixed Wing Daily Report. Built for airtanker base and dispatch workers who need a shared, bookmarkable view — not a file someone emails around.

**Situational awareness only.** Not for navigation or operational dispatch. IROC remains the system of record for tasking. Fire attachment on the fleet board is inferred from ADS-B proximity and dwell.

## What it does

- **Base Finder** — paste a fire (decimal degrees; west longitude works without the minus), tap the map, or tap a NIFC incident. Bases sort by DTF. Filters: LAT vs VLAT, hot loading, fuel & load, MAFFS.
- **Copy ranking / Copy link** — paste a 10-base list into chat, or send a coworker a URL that opens the same fire and filters.
- **ETE by tanker** — published cruise TAS (FS Standards for Airtanker Operations, 2026) plus 10 min for takeoff/climb/descent. Pumpkin and daylight flags are computed at the fire and shown in that location's timezone (nearest ATB), not the phone's. No wind, no routing, not terrain-corrected.
- **Fleet Board** — live ADS-B of LAT, VLAT, scooper, lead/ASM, and air attack tails through this app’s own proxy (adsb.fi, then adsb.lol). Filter the board to one type, or build a custom watchlist of only the aircraft you care about. If a provider blips, the board holds the last good snapshot instead of going blank.
- **History** — last 4 days of tar1090 traces, with this board’s own recording as fallback.

Base list: ATBD PMS 507 (Jul 13 2026), 67 LAT/VLAT bases. AUS / OCF / PGD coordinates backfilled from FAA data.

## Run it for the crew

Needs Node 20+. From this folder:

```bash
npm install
npm test
npm run dev
```

Open **http://127.0.0.1:43147**. Bookmark it. On a phone or tablet, use Add to Home Screen.

Production build (same port):

```bash
npm run build
npm start
```

That process is the web app **and** the feed proxy. Workers should hit this hosted URL, not open an HTML file. Opening as `file://` is what made the old copy depend on public CORS relays.

## Public internet (and updating it)

Yes — you can change it whenever you want. The live site is a deploy of this repo, not a frozen copy. Typical loop:

1. Edit here (roster in `src/data/bases.json` / `src/data/fleet.json`, ETE speeds in `src/lib/ete.ts`, or the app itself).
2. Try it locally with `npm run dev` if you want a sanity check.
3. Commit and push to `main`.
4. The host rebuilds (usually 1–3 minutes). The public URL stays the same; coworkers already bookmarked it.

Turn on **auto-deploy from `main`** on Render, Railway, or Fly so a push is the update. You do not log into the host to change a base or tail.

This project still needs a GitHub (or similar) repository before a host can watch it — use **Create repo** in this window if you have not already.

Dockerfile in the repo root is enough for those hosts. They must run **Node**, not static GitHub Pages. Render example: New → Web Service → this repo → Docker. It will pick `PORT` automatically and use `/api/health`.

The public site has no login. Anyone with the URL gets Base Finder and the live fleet board.

### Share a fire

A ranking URL looks like:

```
http://127.0.0.1:43147/?mode=finder&lat=38.8394&lon=-105.0430&fire=Hayden%20Pass&cls=V&hl=1
```

`cls=V` is VLAT-capable only. `hl=1`, `fl=1`, `maffs=1` are the chips.

A fleet-board URL looks like:

```
http://127.0.0.1:43147/?mode=fleet&ff=scooper
```

`ff` is `all` (default), `lat`, `vlat`, `scooper`, `lead`, `aa`, or `custom`. A custom watchlist is `ff=custom&ids=T-910,S-261,AA402,L-12`.

## Feeds

| Feed | Source | Notes |
| --- | --- | --- |
| Aircraft | airplanes.live when `server/local-settings.json` has a key (`/api/aircraft`), otherwise adsb.fi then adsb.lol | One `/v2/hex/` request for the whole roster. With a key, the poll defaults to 5 s (`aircraftPollSeconds`). The key stays in that file: it is not in the page, the browser, or git. Without a key, the public feeds are cached 30 s and a host that returns 429 is skipped until its Retry-After. Last good snapshot kept up to 15 min. |
| Fires | NIFC WFIGS Current Incident Locations (`/api/fires`) | IRWIN is the system of record. Cached 5 min. |
| History | tar1090 globe traces (`/api/trace`) | adsb.lol / adsb.fi / adsb.one |

`GET /api/health` shows which feed last succeeded.

Map overlays (layer control, top-right): **Sunset / pumpkin** (live terminator; light gray after sunset, darker after pumpkin; refreshes about every 60 s while on), **Time zones** (CONUS, Alaska, Hawaii), plus GACC, Dispatch, and TFRs.

Coverage gaps at low altitude and remote fields are real. A tanker can blink off receivers mid-mission. Aircraft that shut down on a ramp stay on the board only if this session (or this browser) saw them land.

## Update the roster

Edit `src/data/bases.json` and `src/data/fleet.json`. MAP open/close windows live on each base as `mp` (from the Fixed Wing Daily Report Airtanker Base MAP). LAT, VLAT, and scooper tails carry the same `mp` window plus `do` days off from Airtanker_Status / Scooper_Status. Excel tanker T-140 is this roster’s T-133 (N140CG). If you add or remove a base or tail, update the expected counts in `src/lib/selftest.ts` (`EXPECT_BASES`, `EXPECT_FLEET`, LAT/VLAT/scooper/lead/air-attack counts). The app banners on load if those checks fail — do not ship a silent bad roster.

ETE speeds live in `src/lib/ete.ts`. Change the numbers there when the Standards are revised.

## Tests

```bash
npm test
```

Locks the 67-base / 107-aircraft / 19 / 4 data baseline (LAT, VLAT, scooper, lead/ASM, air attack), DTF ranking from a Springs-area fire, coordinate paste (including west-without-minus), share-link round trip, fleet type/custom filters, and solar pumpkin offset.
