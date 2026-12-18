# Handoff

Branch: `cursor/combined-atv-view-443c` (tracks origin). Base: `main`. Draft PR #4: https://cursor.com/codebase/justin-hroch-dev/atv-tool/pull/4. Do not merge unless Justin asks.

`npm test` is 51 passing. `npx tsc --noEmit` is clean.

## Goal

One running copy of Tanker TV that Justin can look at and edit: Base Finder, Fleet Board, Tac Report, and an Editor. The page title, heading, home-screen name, and copied ranking and Tac Report headers say Tanker TV. The Tac Report and the Lead/ASM rule follow the 2026 MAP and Forest Service airtanker doctrine, not switches the user flips for open/closed.

## How to see the app

`npm run dev` is up in tmux session `atv-dev` (`node server/index.mjs`). It listens on `0.0.0.0:43147`. Confirm `GET /api/health` says `"version":"16.0.0"` and `"fleet":89` before trusting the board. A process started at boot, before this branch was checked out, still reports version 15 and the smaller main roster. If health is not 16 / 89, kill that listen PID (not `pkill -f`) and start `npm run dev` again in `atv-dev`. Frontend edits are Vite-live; reload the page. Restart the server when `server/index.mjs` or the ADS-B hex list in memory is stale.

Do not send Justin to `http://127.0.0.1:43147`. Cursor's port forward never attaches: the tab stays on "Starting remote server" and then `ERR_CONNECTION_REFUSED` (-102). The working view is this agent's **Desktop → Take control**. Reload after code changes.

## Airplanes.live

The roster poll is one `GET https://api.airplanes.live/v2/hex/` with every hex. Headers are the name in `airplanesLiveHeader` (default `auth`), `User-Agent: TankerTV`, and `Accept-Encoding: gzip`. The body is gunzipped before JSON.parse. The key lives only in `server/local-settings.json` (`airplanesLiveKey`). That file is gitignored. Do not put the key in the page, a response, a log, or a commit. `aircraftPollSeconds` defaults to 5. Public ADS-B stays the fallback: adsb.fi, then adsb.lol, one roster request, cached 30 seconds, and a 429 is skipped until Retry-After. Copy `server/local-settings.example.json` if the local file is missing.

## Done

- Combined fleet types/MAP, Tac Report, and time/azimuth fixes onto this branch. Open/closed and day-off come from each base or ship's 2026 MAP (`onMap`, `isDayOff` in `src/lib/mapdates.ts`). No user open/closed switch.
- Tac Report (`src/lib/tac.ts`, `renderTac` in `src/app.ts`): regions then bases, most aircraft to least. Each base shows VLAT, LAT, Scooper, Air Attack, Lead/ASM counts. `+` expands tanker number and duty. Ships in the region but not on a ramp sit at the bottom with the tanker number and the airport they are on. Ships with no region sit under "Not in a region".
- Off-base airport code is the FAA local code within 3 NM (`airportAt` in `src/lib/airports.ts`, catalog `src/data/airports.json`), not the nearest airtanker base. Region (GACC) still comes from the nearest tanker base.
- Tac map: every base is a small house, green when open and red when closed (`baseHouseColor`). A base outside the Tac region is the same house, faded. From zoom 6, and on the selected base at any zoom, the base code sits above the house (`.baselbl`). Clicking a Tac base centers the map on it at zoom 7 or closer. Ramp aircraft are tanker-number labels (`.tnlbl`). Airborne aircraft use the model silhouette.
- Editor (`src/lib/roster.ts`, Editor tab): lookup, add, remove for every aircraft and base field, including ones the board does not print (ADS-B hex, gallons, lat/lon, HR flag). Saves the full roster in `localStorage` key `atv_roster`. Reset restores the bundled JSON clones taken at startup (`BUNDLED_B`, `BUNDLED_F`). Self-test runs on the bundled data before that overlay loads.
- Days off in the editor are Sun–Sat chips, or **7 day staffing** (no days off). Chosen weekdays are expanded to every matching date inside the MAP (`daysOffFromWeekdays`). 7 day staffing omits `do`.
- New-base save keeps the saved record on screen (`edDraft` is set to what was saved, search is cleared). A west longitude typed without a minus is stored negative (`westLon`). Blank lat/lon are NaN, not 0. Validation errors show at the top of the form and in the toast.
- Leaving the Editor calls `map.invalidateSize()` because the map card is `display:none` on that tab and Leaflet otherwise paints a broken frame.
- Lead/ASM (`src/lib/leadAsm.ts`):
  - LAT: `nia` toggle "Non-IA Rated Airtanker (Lead/ASM Required)", default off. `aktp` "AKTP on board (right seat)" shows only when `nia` is on.
  - LAT: `mf` marks a MAFFS ship.
  - VLAT (`k === "vlat"`) and MAFFS (`mf`) hide both toggles. Requirement is automatic. AKTP never clears VLAT or MAFFS.
  - One red label, priority VLAT, then MAFFS, then Non-IA. CSS class `leadflag`, red `#9C1B0F`. Shown on fleet cards, ramp lines, map tooltips, and Tac Report ship rows.
  - Existing `k: "lead"` ships (33) have `role: "leadplane"` in `src/data/fleet.json`. Editor can switch a ship to ASM. They are not a new `FleetKind`, so Tac counts and the Leads/ASMs filter stay as they are. Air Attack (`k: "aa"`) is never included.
  - Lead/ASM fields: `spd` cruise TAS knots (required to rank), `su` startup minutes (default 0, added only when not airborne).
  - ETE panel under a model row that needs a lead (`leadRowPanel`): heading "Closest Lead/ASM", up to two ranked rows `"<id> (<base>) — ETA h:mm"`. ETA is great-circle NM / `spd` × 60, plus `su` if still on the ground. Position is the current base if on a ramp, otherwise the live fix. No fix means that ship is left out. No speed: amber "ETA — no speed set", not ranked. None ranked: red "NO LEAD/ASM AVAILABLE — <VLAT|MAFFS|NON-IA RATED AIRTANKER> CANNOT DROP".
  - HOLD only when the closest Lead/ASM ETA is strictly later than that tanker model's ETA (the existing base-to-fire ETE, which still includes the 10 minute allowance). Otherwise green "Lead/ASM on scene before airtanker".

## Checked 2026-09-26

Desktop reload of the running v16 server. Nothing was saved.

- Base Finder shows the fire box and Rank.
- Fleet Board chips: All 106, LAT 35, VLAT 4, Scooper 7, Leads/ASMs 33, Air Attacks 27, Custom 0.
- Tac Report shows the National and GACC chips and a region list (Great Basin was on screen).
- Editor, T-910 (VLAT, DC-10): the note "Lead/ASM is required for every VLAT drop. The Non-IA toggles stay off." The Non-IA checkbox is not on that form.
- Editor, T-101 (LAT, MD-87): "Non-IA Rated Airtanker (Lead/ASM Required)" is visible. "AKTP on board (right seat)" appears only while that box is checked, then hides when it is cleared. Save was not clicked.
- Bases lookup is present. No new base was saved.
- Fleet Board days off, after `ce30a6a`: T-102 reads "Days off: Wednesday". T-01 reads "Days off: Tuesday, Monday". Neither line shows a month or year.
- ETE, Austin to a point at Kinston: MD-87 and DC-10 show "Aerial supervision needs to be on scene when drop is made." B-737 arrives earlier and does not. The closest-supervision box said no platform had a position, because the live feed had no Air Attack, Lead, ASM, or HLCO fix.
- Wide window (1440): Base Finder, Fleet Board, and Tac Report put the working column on the left and the map on the right. The Editor has no map and spans the window. Narrow window (390): fire box, then map, then the list.

### Fresh agent, same day

This VM booted a snapshot of `main`. `GET /api/health` was `"version":"15.0.0"` and `"fleet":39`. That listen PID was killed and `npm run dev` was started in tmux `atv-dev`. Health is now `"version":"16.0.0"` and `"fleet":89`. `npm test` is 44 passing. `npx tsc --noEmit` is clean. Desktop reload: Fleet Board chips All 106, LAT 35, VLAT 4, Scooper 7, Leads/ASMs 33, Air Attacks 27, Custom 0. Base Finder shows the fire box, Rank, and Hayden Pass (17 of 67). The wide window keeps the list on the left and the map on the right. Nothing was saved. No product code changed.

Desktop after the finder-map change: the Base Finder legend includes the aircraft color key. A marker tooltip read T-12, N476NA, BAe 146-200, airborne, with an ETA. Fleet Board tooltip read T-181, N989AC, DHC-8-400, at Abilene. An empty map click changed the fire coordinate, then Rank put Little Coop back. Nothing was saved.

Desktop after the silhouette change: Base Finder zoomed over central Texas. T-12 (BAe 146-200) and T-169 (Avro RJ85) draw the four-engine jet. T-102 (MD-87) draws the jet with engines on the tail. T-181 (DHC-8-400) draws the long turboprop. L-45 (Leadplane) stays the plain chevron. Clicking T-12 put a dark ring around that icon. Fleet Board used the same shapes. Tac Report still printed tanker numbers on the ramp (Abilene showed T-102, T-107, T-12, and T-181 as text). An empty map click changed the fire coordinate, then Rank put Little Coop (36.2831, -94.6847) back. Nothing was saved.

Desktop after the editor stick: Editor, wide window. A-4 was selected. The left list was scrolled to the bottom and the form still showed On the board for A-4. Clicking the bottom ship switched the form to that DC-10. Bases: Abilene stayed on the form while the base list scrolled. Nothing was saved.

## Checked 2026-09-27

Stayed on `cursor/combined-atv-view-443c`. Did not merge PR #4. No product code changed. Nothing was saved.

`GET /api/health` was already `"version":"16.0.0"` and `"fleet":89` (ADS-B hex count, not the 106-ship board). Listen PID 4648, `node server/index.mjs`, started 18:41 UTC in tmux `atv-dev`. That is this branch. It was not killed.

Desktop reload of that server, wide window:

- Base Finder: fire box `38.8394, -105.043`, Rank, and Hayden Pass (17 of 67). Colorado Springs is first. The list is on the left and the map is on the right.
- Fleet Board chips: All 106, LAT 35, VLAT 4, Scooper 7, Leads/ASMs 33, Air Attacks 27, Custom 0. The line under the chips reads "Tracking all 106 aircraft." T-01 still reads "Days off: Tuesday, Monday".
- Tac Report: National and the GACC chips, then regions from most aircraft to least. The status line read 30 open, 14 closed, 23 no MAP, 3 day off, 106 aircraft. On the first reload the yellow ADS-B line was up: providers failing, last good snapshot from api.adsb.lol, 0 s old. A health check after that was fresh (`aircraft.ok` true, age about 2 s, count 1). The banner is the stale-snapshot path in `refresh()`, not a v15 server.
- Editor: Aircraft lookup, the list, and the form. Add and Reset are there. No row was saved and Reset was not clicked. Leaving the Editor returned to Base Finder with the map painted.

Desktop after the map-button removal: Base Finder, Fleet Board, and Tac Report each show the legend directly under the map. Lower 48, Alaska, and COS are not under any of those maps. The Editor has no map. Nothing was saved.

Desktop after the transponder-type silhouettes: Fleet Board, Leads/ASMs. K-5 (N618, roster type Leadplane) was shut down at Boise, last seen 13 minutes earlier. The list row and the marker tooltip both said K-5, N618, Leadplane, At Boise, shut down. The marker's SVG label was "Beechcraft King Air 200 / 260" (the transponder had sent BE20). Other leads with no known type still labeled "Unknown type". On LAT, a C-130 marker stayed "Lockheed C-130H / MAFFS", and the BAe 146 and MD-87 labels were still there. Nothing was saved.

Desktop after the N-number lookup: Editor, AA201. Before Look up, Make and model was Air Attack and the preview was the chevron. After Look up, Make and model was Cessna Citation II, the silhouette was Cessna Citation II / Bravo, and the preview was the Citation jet. Kind stayed Air Attack. Hex stayed a70712. Save was not clicked. Nothing was saved.

Desktop after the cruise table: Editor, AA201. Before Look up, Make and model was Air Attack, the silhouette was "Match the make and model", and Cruise speed was empty. The note said "No typical speed is on file for this model." After Look up, Make and model was Cessna Citation II, the silhouette was Cessna Citation II / Bravo, Kind stayed Air Attack, hex stayed a70712, and Cruise speed was 370. The note said "Typical cruise for this model. Change it if this ship is different." Save was not clicked. Nothing was saved. Airtanker speeds in `ETE_MODELS` were not changed. A model with no table entry is not given a guessed speed.

## Checked 2026-09-28

Stayed on `cursor/combined-atv-view-443c`. Did not merge PR #4. The dev server was restarted after `server/index.mjs` changed. Health is `"version":"16.0.0"` and `"fleet":89`.

Desktop, Editor. Save was not clicked.

- K-7 (N50GG) opened as Beechcraft King Air B200, silhouette Beechcraft King Air 200 / 260, Kind Lead. Look up did not say the registry failed. The form stayed the King Air.
- T-161 (N354AC) stayed Avro RJ85, silhouette BAe 146 / Avro RJ85. Look up said "N354AC is reserved and has no aircraft type on file."

`npm test` is 50 passing. `npx tsc --noEmit` is clean.

Desktop, Tac Report. Nothing was saved.

McClellan was on the map the whole time as a gray radius-3 dot. That is the same size as the fire dots around Sacramento, so it looked missing. It is now the same size as an open base, dark gray `#4E5C67` with a dark ring. Clicking McClellan in the Northern California list centered the map on Sacramento. The letters MCC sit above that dot. The tooltip read "McClellan (MCC) — VLAT · hot load" and "no MAP on the daily report". No MAP dates were added.

The dev server was restarted again after `server/index.mjs` gained `/api/suggest`. Health is still `"version":"16.0.0"` and `"fleet":89`.

Desktop. The mode bar is Base Finder, Fleet Board, and Tac Report. Editor is the top-right button. A wrong password stayed on Base Finder and said "That password is not right." The editor password opened the editor with no map and Back to the board. Back returned to Base Finder. Suggestions refused an empty note ("Say exactly what is broken, and how you found it.") and saved two notes: "The editor used to be a tab" / "Looked at the top of the page", and "A locked editor" / "Top right of the page". Opening Editor again in that tab did not ask for the password. Both notes were listed on the editor screen. Save and Reset were not clicked. The notes are in `uploads/suggestions.jsonl`, which is gitignored.

Desktop reload on 2026-10-08. The heading reads TANKER TV. The browser title is Tanker TV. Save was not clicked.

## In progress

Nothing half-written. Look up can put a typical cruise in an empty Lead or Air Attack box. That number is not on the roster until Save. Fifteen leads and two air attacks have no N-number, so they stay the chevron: L-43, L-50, L-55, L-70, L-71, L-73, L-75, L-76, L-77, L-78, L-79, K-6, A-4, A-5, C-6, AA305, AA515. Do not invent a model for them. Justin has not marked which leads are ASMs. Until `spd` is saved, those ships show "no speed set" and are not ranked, so a real fire will often say no Lead/ASM is available. That is expected.

His browser roster overlay may already contain edits. Chandler was restored after a bad test delete: name Chandler, code CHD, lat 33.2691, lon -111.811, region NWCC, elevation 0. Pits, dispatch, and any other fields from his first attempt were not recovered. T-01's Non-IA toggle was turned on to prove the red label, then turned off and saved.

## Decisions and why

- Tac order is by aircraft count, then name. Not the old fixed GACC order. Justin asked for most aircraft first.
- Live positions come from adsb.fi, then adsb.lol, in one request for all 89 roster hexes. adsb.one stays out: it answers 403. The server holds a good answer for 30 seconds and skips a host that returns 429 until Retry-After. An empty list is a success when none of those tails are broadcasting. The yellow line uses the server age of that snapshot.
- Every base on the map is a small house. Green (`#2E7D4F`) is open on MAP today. Red (`#C4281C`) is closed, including a base with no MAP window. The ranking rings around the closest bases are gone. A base outside the Tac region is the same house, faded. The tooltip still says OPEN, CLOSED, or no MAP.
- The header mark and the browser icon are the Tanker TV logo: the red and black tanker across a television, with the wordmark under it. `public/logo.png` is the header. `public/favicon.png` is the tab and home-screen icon. The heading image carries the name, so the old text title is not repeated beside it. The “Load & Return · Hold · Release” line, the “DTF: distance to fire” line, and the “How other base / dispatch workers use this” disclosure are gone. The base-count line stays under the logo.
- A fire popup shows every field at once. The card is no longer capped at 300px (210px on a phone). If the card is taller than the map, the map grows so the card is not clipped and the page can move to it. Closing the card returns the map to its usual height.
- The fire card keeps the FireCode and the Forest Service job code (`FSJobCode` plus the FireCode, with `FSOverrideCode`). Under those, every fire with a FireCode also shows the DOI suppression strings built from that code: BLM `LF2000000 HU0000 LFSP` + code + `0000`, FWS `FF.F2000000` + code + `0`, BIA `AF2001010.999900` and `AFSP` + code + `0000.00000`, and NPS functional area `PF200SP85.WW0000`. NPS has no national WBS formula, so the card does not invent one. The home-unit cost center is not on the incident and is not printed. A missing FireCode leaves the four bureau lines as not assigned. Under those codes, FS assist is Yes or No from IRWIN `IsFSAssisted` (1 or 0). A blank flag is “Not listed,” not No. The map hover stays Fire code and FS job only.
- The map uses the standard arrow cursor, including over fires, bases, and while the map is being dragged. Zoom and layer buttons keep the pointer.
- Map layer control overlays: GACC areas and Dispatch areas, from NIFC `DMP_NationalGACCBoundaries_Public` and `DMP_National_Dispatch_Boundaries_Public`, proxied at `/api/bounds/gacc` and `/api/bounds/dispatch`. Both start off. Checkboxes can be on together. Dispatch borders are blue. GACC lines sit above the dispatch lines, and both sit under the fire dots. Geometry uses `maxAllowableOffset=0.01` because the raw outlines are tens of megabytes.
- TFRs are a third overlay, off until checked, and can be on with either boundary layer. `GET /api/tfrs` joins the FAA WFS layer `TFR:V_TFR_LOC` to each `detail_<notam>.xml`. The list is cached 10 minutes and the last good copy is served if the FAA site misses a poll. A TFR with no published shape is counted, not drawn. Rings are purple, on a pane above the GACC lines and under the fire dots. Hover is the NOTAM, type, and altitude. A click opens the FAA fields and does not move the fire point. Altitude is shown as published (AGL, MSL, or flight level) and is not converted. Begin is the effective time, or the issued time when the FAA file has no effective time. The long restriction text stays on the FAA page.
- McClellan has no `mp` on the 2026 daily report, so Tac status stays "no MAP". Do not invent a MAP window. The house is red, the same as a closed base, and the tooltip says no MAP. The base code is drawn from zoom 6, and clicking the Tac row centers the map.
- Off-base label is the airport the ship is sitting on. Nearest tanker base was wrong: L-33 on the ground at CHD was labeled IWA because Gateway is the closest tanker base (~8 NM) and CHD is not a tanker base.
- Days off stay a list of dates in `do` so `isDayOff` and the Tac Report duty line do not change. The editor picks weekdays. The fleet card line is the weekday name only (`daysOffLabel`): "Wednesday", or "Tuesday, Monday" when the weekday changes inside the MAP. No month or year on that line.
- Editor edits stay in this browser. There is no auth and no server write of `bases.json` / `fleet.json`. Reset is the way back to the bundled roster. The ADS-B poll uses only the hexes in `fleet.json`. A tail that exists only in the browser roster never gets a position. AA-1VS (N71VS, hex `a97ba0`, Pilatus PC-12) is in the bundled roster for that reason.
- Editor is a top-right button, not a mode tab. The password is `EDITOR_PASS`, or `editorPass` in `server/local-settings.json` when the environment variable is empty. `POST /api/editor-auth` checks it without regard to case. It is not written in the page. The settings file is gitignored. The unlock lasts until the tab closes (`sessionStorage` key `atv_editor`). A link with `mode=editor` still stops at the password. This stops a casual click. It is not an account.
- Suggestions is the other top-right button. The form asks what is broken and how they found it, or what to add and where they expected it. `POST /api/suggest` appends a line to `uploads/suggestions.jsonl`. `GET /api/suggest` needs the same password in the `x-atv-pass` header. The list shows only on the unlocked editor screen.
- Leadplane vs ASM is `role` on `k: "lead"`, not two new fleet kinds. Splitting `FleetKind` would change Tac counts, filters, and `EXPECT_LEAD` (33).
- All 33 current leads stay `role: "leadplane"`. Justin changes the ones that are ASMs. Do not guess ASM from the K- call signs. A lead or air attack with an N-number now has the registry make and model in `t` and a `sil`. The 17 ships with a blank N-number still say Leadplane or Air Attack and have no silhouette.
- Lead and Air Attack cruise (`spd`) is filled from `src/lib/cruise.ts` when Look up runs and the box is empty. Citation II / Bravo (`C550`) 370, King Air 200 / 260 (`BE20`) 289, King Air 350 (`B350`) 312, King Air 90 (`BE9L`) 247, Twin Commander 690 (`AC90`) 280, OV-10 Bronco (`OV10`) 240. These are typical published cruise figures, not a contract speed. A shape with no entry stays blank. Do not guess. A speed already typed is left alone. Changing the silhouette updates the box only when it is empty or still holds the previous shape's typical number. The cruise box shows for Lead and Air Attack. Startup stays on Lead only. Lead still cannot save without a speed. Air Attack can. Airtanker loaded speeds stay in `ETE_MODELS`. Look up does not change them.
- Lead ETE does not add `ETE_ALLOW_MIN` (10). Justin specified distance/speed plus startup only. The tanker side of the comparison still uses the existing model ETE, including that 10 minutes.
- Sunset aerial supervision (`src/lib/aerial.ts`) is separate from the VLAT/MAFFS/Non-IA Lead/ASM panel. It shows on a loaded ETE row when that model's arrival is from 30 minutes before sunset through pumpkin (civil end in Alaska). The line is "Aerial supervision needs to be on scene when drop is made." Under it, the two closest Air Attack, Lead, ASM, or HLCO ships that have a position, with location and ETE to the fire. Closest means great-circle distance. HLCO is a type or tanker number containing HLCO, or `role: "hlco"`. None are on the roster today. ETE uses live groundspeed above 60 kt when airborne, otherwise cruise `spd` plus startup on the ground. No speed means "ETE — no speed set". Do not invent cruise speeds for these ships. The 10-minute allowance is not added.
- MAFFS is `mf` on a LAT, not a fleet kind. The MAFFS ETE row (`ETE_MODELS` key `maffs`) always shows the Lead/ASM panel even though no roster tail matches that model.
- Positive longitude is west (`westLon`). The rest of the app already accepts a west longitude without a minus.
- Fire lookup is the search on the map card, so Base Finder, Fleet Board, and Tac Report share it and the Editor hides it with the map. `matchFires` in `src/lib/fireSearch.ts` searches the NIFC list already on the board: name, state (full name or US-XX), fire code, IRWIN id, unit id, city, county, GACC, dispatch, category, and complex. Fewer than two characters shows nothing. A row centers the map at zoom 8 or closer and opens the fire popup. On Base Finder it also sets the ranking point, the same as clicking that marker. Fleet Board and Tac Report only show the fire.
- The page is an 880px stack under 1100px: controls, then the map, then the list. At 1100px and wider the window is the width. Base Finder, Fleet Board, and Tac Report keep a 520–760px column on the left and a sticky map on the right. The map card fits the viewport so the legend stays on screen. There are no Lower 48, Alaska, or COS buttons under the map. The Editor hides the map and uses the full width; its field grid is three columns. A window resize calls `map.invalidateSize()`.
- Base Finder map draws every roster ship that has a position. The Fleet Board type filter does not hide those ships, so the "ON RAMP" count and the markers stay in step. ADS-B polls while Base Finder, Fleet Board, or Tac Report is open. A missed feed shows in `#finderErr`.
- Map markers are the model, from `src/lib/silhouettes.ts` (`keyFor` + `svg` inside `acIcon`). Color is still status: red working a fire, blue at a base, amber airborne, gray no signal, purple on a day off. The nose follows the track. A selected ship has a dark ring. Dim and stale ships are faded. Roster type strings map like this: DC-10-30 → DC-10, MD-87 → MD-87, BAe 146-200 and Avro RJ85 → the shared 146 planform, B737-300 → 737-300 (not the NG wing), C-130H and C-130Q → C-130, DHC-8-400 → Dash 8, CL-415 and CL-415EAF → CL-415, Twin Commander 690 → Commander 690. Leadplane and Air Attack are roles, not airframes. When the transponder sends an ICAO type (`t` on the ADS-B record, kept as `icao` and cached in `atv_icao`), that type picks the shape. A King Air 200 reports BE20. A ship that has never sent a known type stays the chevron. Do not invent a model from the role string. The Tac Report still prints the tanker number on the ramp.
- Editor, aircraft: Look up next to the N-number asks `GET /api/reg`. adsbdb is first. Its aircraft file returns "unknown aircraft" for some valid N-numbers (K-7 N50GG, A-10 N2GG, C-7 N9GA, L-51 N508GE, L-74 N250CL, AA101 N548CG, and a few tankers whose roster type was already known). That 404 used to stop the lookup. The FAA N-number page is the fallback, and a bare FAA model is read as the airplane it is: B200 / B200GT is a King Air 200, Cessna 550 is a Citation II. N354AC is reserved at the FAA and has no type record, so Look up says that instead of a generic failure. A ship with a blank N-number cannot be looked up. Look up fills Make and model, the silhouette, a blank hex, and the typical cruise when that box is empty. Kind, tanker number, owner, gallons, and MAP stay. A chosen silhouette (`sil`) wins. Save is still required. The bundled roster already has `sil` for the 89 ships that have a known type. A browser roster saved earlier picks up that `sil`, and the make and model when its type is still Leadplane or Air Attack, only when the N-number still matches (`mergeBundledShapes`). It does not overwrite a model someone already typed.
- Editor, wide window: the aircraft list (`#edList`) and the form (`#edForm`) stay on screen. Scrolling the list does not move the form. Inside the form, "On the board" (`.edstick`) stays at the top while hex, MAP, and days off scroll. The base list uses the same stick. Under 800px the list is a 70vh scroller and the form is not pinned.

## What did not work

- Port forward to the user's browser. The app is healthy inside the VM. The tunnel is not. Desktop → Take control is the view path.
- Labeling off-base aircraft with the nearest tanker base.
- Saving a new base looked like a no-op: `render()` rebuilt the form from the blank `edDraft` after the write. The record was in `localStorage`. Fixed by copying the saved object into `edDraft` and clearing the search.
- `hidden` on editor blocks did nothing while `.edcheck` / `.edchecks` set `display:flex`. `[hidden]{display:none !important}` is required. Without it, VLAT ships still showed the Non-IA toggles.
- Hiding `#mapCard` while Leaflet was live left a bad tile frame until `invalidateSize()`.
- A verification pass deleted Chandler (CHD) because it was already on the roster from the "failed" save. It was put back with only the fields listed above.
- Headless Chrome against the desktop profile hangs or hits `SingletonLock`. Do not kill the user's Chrome. Do not use `pkill -f`.

## Next steps

1. Stay on `cursor/combined-atv-view-443c`. Do not merge PR #4.
2. To look at the tool, use Desktop → Take control and reload. Ignore `127.0.0.1:43147` on Justin's machine. First confirm `/api/health` is version 16.0.0 and fleet 89. A v15 health payload is the boot copy of `main`, not this branch.
3. Do not invent a model or silhouette for the 17 ships with no N-number, and do not guess a type for reserved N354AC beyond the Avro RJ85 already on the roster. Do not guess a cruise speed for a model that is not in `src/lib/cruise.ts`, and do not change `ETE_MODELS`. Do not flip Non-IA / MAFFS / ASM unless Justin names the ship and the value. Save is still required.
4. If a save "does nothing", check the toast and `#edErr` first, then `localStorage["atv_roster"]`. A duplicate code returns "already on the roster" and still leaves the form filled.
5. If he reports another airport labeled as the wrong base, confirm the ship is on the ground and more than 3 NM from the real field before changing `AT_BASE_NM`. Airborne ships still use the nearest tanker base.
6. After any UI change, reload Desktop and check the Editor plus the surface that reads the same data (Fleet Board, Tac Report, or ETE). `npm test` and `npx tsc --noEmit` before pushing.
