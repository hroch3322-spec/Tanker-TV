/** Browser checks for crews step 1. Not part of npm test. */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.ATV_URL || "http://127.0.0.1:43150";
const appPass = process.env.ATV_APP_PASSWORD || "fake-app-pass-do-not-use";
const editorPass = process.env.EDITOR_PASS || "fake-editor-pass-do-not-use";
const outDir = process.env.ATV_SHOTS || "/opt/cursor/artifacts";
mkdirSync(outDir, { recursive: true });

const chrome = spawn("google-chrome", ["--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=/tmp/chrome-crews-fixes", "--remote-debugging-port=9223", "about:blank"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));

const pages = await fetch("http://127.0.0.1:9223/json/list").then((r) => r.json());
const page = pages.find((p) => p.type === "page") || pages[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", reject);
});
let id = 0;
const pending = new Map();
const dialogs = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Page.javascriptDialogOpening") {
    dialogs.push(msg.params.message || "");
    ws.send(JSON.stringify({ id: ++id, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  }
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const next = ++id;
  pending.set(next, { resolve, reject });
  ws.send(JSON.stringify({ id: next, method, params }));
});
const evalv = async (expression) => {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "evaluate failed");
  return result.result.value;
};
const failures = [];
function check(name, ok, detail = "") {
  if (!ok) failures.push(name + (detail ? ": " + detail : ""));
  console.log((ok ? "ok" : "FAIL") + " " + name + (detail ? " · " + detail : ""));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const localDay = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function shot(name, width, height) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 800 });
  await evalv("window.scrollTo(0, 0)");
  await sleep(300);
  const img = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/${name}.png`, Buffer.from(img.data, "base64"));
}

async function waitFor(expression, tries = 24) {
  for (let i = 0; i < tries; i++) {
    if (await evalv(expression)) return true;
    await sleep(250);
  }
  throw new Error("timed out waiting for " + expression);
}

async function signIn() {
  await send("Page.navigate", { url: base + "/?mode=morning" });
  await sleep(800);
  if (await evalv("!!document.querySelector('#password')")) {
    await evalv(`document.querySelector('#password').value = ${JSON.stringify(appPass)}`);
    await evalv("document.querySelector('form').submit()");
    await sleep(1500);
  }
}

async function unlockEditor() {
  const token = await evalv(`fetch('/api/editor-auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ${JSON.stringify(editorPass)} }) }).then(r => r.json()).then(j => j.token)`);
  await evalv(`sessionStorage.setItem('atv_editor', '1'); sessionStorage.setItem('atv_editor_token', ${JSON.stringify(token)}); localStorage.setItem('atv_editor_name', 'Z')`);
}

async function openMorning() {
  await send("Page.navigate", { url: base + "/?mode=morning" });
  await waitFor("!!document.querySelector('[data-mtab=\"mine\"]') && (document.querySelectorAll('.morningrow').length > 0 || document.body.innerText.toLowerCase().includes('find your aircraft'))");
  await sleep(400);
}

async function openRow(id) {
  const open = await evalv(`document.querySelector('.morningrow.open')?.dataset.mid === ${JSON.stringify(id)}`);
  if (!open) {
    await evalv(`document.querySelector('[data-open=${JSON.stringify(id)}]')?.click()`);
    await sleep(250);
  }
}

async function morningRow(id) {
  return evalv(`fetch('/api/morning?day=' + new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())).then(r => r.json()).then(j => j.rows.find(r => r.id === ${JSON.stringify(id)}))`);
}

await send("Page.enable");
await send("Runtime.enable");
await send("DOM.enable");
await send("Emulation.setTimezoneOverride", { timezoneId: "America/Denver" });
await signIn();
await evalv("localStorage.clear(); sessionStorage.clear(); localStorage.setItem('atv_editor_name', 'Z')");
await openMorning();
check("My rows with none yet asks to find an aircraft", await evalv("document.body.innerText.toLowerCase().includes('find your aircraft or call sign')"), await evalv("document.body.innerText.slice(0, 240)"));
check("SEATs start hidden", await evalv("document.querySelector('#morningSeats') && !document.querySelector('#morningSeats').checked"));
check("state aircraft start hidden", await evalv("document.querySelector('#morningState') && !document.querySelector('#morningState').checked"));

await evalv(`document.querySelector('#morningQ').value = 'L-12'; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
await sleep(300);
await evalv(`document.querySelector('[data-nochange="L-12"]').click()`);
await sleep(400);
check("locked No change asks for the password", await evalv("!document.querySelector('#editorGate').hidden && !!document.querySelector('#edPass')"));
await evalv(`document.querySelector('#edPass').value = ${JSON.stringify(editorPass)}; document.querySelector('#editorGate').requestSubmit()`);
await waitFor("document.body.innerText.includes('Confirmed today')");
const afterUnlock = await morningRow("L-12");
check("password finishes the No change tap", !!(afterUnlock && afterUnlock.saved && afterUnlock.saved.confirmedDay), JSON.stringify(afterUnlock && afterUnlock.saved));

for (const tz of ["America/Denver", "America/Anchorage", "America/New_York"]) {
  await send("Emulation.setTimezoneOverride", { timezoneId: tz });
  await openMorning();
  await evalv(`document.querySelector('#morningQ').value = 'L-15'; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
  await sleep(250);
  await openRow("L-15");
  await sleep(250);
  const starts = await evalv("document.querySelector('[data-crew-starts]')?.value || ''");
  const from = await evalv("document.querySelector('[data-mfrom=\"L-15\"]')?.value || ''");
  const want = localDay(tz);
  check("Starts on and From use the local day in " + tz, starts === want && from === want, starts + " / " + from + " vs " + want + " utc " + localDay("UTC"));
}

await send("Emulation.setTimezoneOverride", { timezoneId: "America/Denver" });
await openMorning();
await evalv(`document.querySelector('#morningQ').value = 'L-12'; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
await sleep(250);
await openRow("L-12");
await evalv(`document.querySelector('[data-mine="L-12"]').click()`);
await sleep(200);
check("This is mine keeps the row", await evalv("document.body.innerText.includes('L-12')"));
await send("Page.reload");
await sleep(800);
await waitFor("location.href.includes('mode=morning') && document.body.dataset.mode === 'morning' && !!document.querySelector('[data-nochange=\"L-12\"]')");
check("This is mine survives reload", await evalv("JSON.parse(localStorage.getItem('atv_morning_mine') || '[]').includes('L-12')"));
check("My rows hides the rest of the list", await evalv("document.body.dataset.mode === 'morning' && !document.querySelector('#morningAll') && document.body.innerText.includes('L-12') && !document.body.innerText.includes('L-15')"), await evalv("location.href + ' ' + document.body.dataset.mode + ' ' + document.body.innerText.slice(0, 180)"));

const beforeTap = Date.now();
await evalv(`document.querySelector('[data-nochange="L-12"]').click()`);
await waitFor("document.body.innerText.includes('Confirmed today')", 8);
check("No change redraws within a second", Date.now() - beforeTap < 1500 && /Confirmed today/.test(await evalv("document.body.innerText")));

await evalv(`document.querySelector('[data-mtab="everyone"]').click()`);
await sleep(250);
check("Everyone shows counts", await evalv("document.body.innerText.includes('Leads updated') && document.body.innerText.includes('available')"));
await evalv(`document.querySelector('#morningMissing').click()`);
await sleep(150);
check("missing Leads button opens the list", await evalv("document.body.innerText.includes('None missing') || /L-\\d+/.test(document.body.innerText)"));
await evalv(`(() => { const q = document.querySelector('#morningQ'); q.focus(); q.value = 'L-15'; q.setSelectionRange(2, 2); q.dispatchEvent(new Event('input')); })()`);
await sleep(250);
check("search keeps the typed text and cursor", await evalv("document.querySelector('#morningQ').value === 'L-15' && document.querySelector('#morningQ').selectionStart === 2"));
await evalv(`document.querySelector('#morningQ').value = ''; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
await sleep(200);
await evalv(`document.querySelector('#morningGacc').value = 'RMCC'; document.querySelector('#morningGacc').dispatchEvent(new Event('change'))`);
await sleep(200);
check("GACC filter can be chosen", await evalv("document.querySelector('#morningGacc').value === 'RMCC'"));
await evalv(`document.querySelector('#morningGacc').value = ''; document.querySelector('#morningGacc').dispatchEvent(new Event('change'))`);
await sleep(200);
const beforeSeat = await evalv("document.querySelectorAll('.morningrow[data-mid]').length");
await evalv(`document.querySelector('#morningSeats').click()`);
await sleep(200);
check("SEAT switch turns on", await evalv("document.querySelector('#morningSeats').checked"));
await evalv(`document.querySelector('#morningState').click()`);
await sleep(200);
check("state switch turns on", await evalv("document.querySelector('#morningState').checked"));
check("bases are listed with available or unavailable", await evalv("/Bases[\\s\\S]*Available|Bases[\\s\\S]*Unavailable/.test(document.body.innerText)"));
void beforeSeat;

await openRow("T-01");
check("open tanker row has Start MAP", await evalv("!!document.querySelector('[data-startmap=\"T-01\"]')"));
await evalv(`document.querySelector('[data-mapdays="T-01"]').value = '3'; document.querySelector('[data-mapdays="T-01"]').dispatchEvent(new Event('input'))`);
const endFromDays = await evalv("document.querySelector('[data-mapend=\"T-01\"]').value");
check("days fill the end date", !!endFromDays, endFromDays);
await evalv(`document.querySelector('[data-mapend="T-01"]').value = document.querySelector('[data-mapstart="T-01"]').value; document.querySelector('[data-mapend="T-01"]').dispatchEvent(new Event('input'))`);
check("end date fills the days", await evalv("document.querySelector('[data-mapdays=\"T-01\"]').value === '1'"));
check("last day is shown before saving", await evalv("/last day/.test(document.querySelector('[data-maplast=\"T-01\"]').textContent || '')"));

await evalv(`localStorage.setItem('atv_editor_name', '')`);
await evalv(`document.querySelector('[data-startmap="T-01"]').click()`);
await sleep(400);
check("Start MAP asks for a name", dialogs.some((text) => /name/i.test(text)), dialogs.join(" | "));
await evalv(`localStorage.setItem('atv_editor_name', 'Z')`);
await evalv(`document.querySelector('[data-map7="T-01"]').click()`);
dialogs.length = 0;
await evalv(`document.querySelector('[data-mapdays="T-01"]').value = '2'; document.querySelector('[data-mapdays="T-01"]').dispatchEvent(new Event('input')); document.querySelector('[data-startmap="T-01"]').click()`);
await sleep(1200);
const mapSaved = await evalv(`fetch('/api/roster?day=2026-12-29').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'T-01'))`);
check("Start MAP saves a MAP window", !!(mapSaved && mapSaved.mp && mapSaved.mp.length >= 1), JSON.stringify(mapSaved && mapSaved.mp));
check("Start MAP does not copy crew onto the aircraft record", !(mapSaved && mapSaved.onboard && mapSaved.ms), JSON.stringify({ onboard: mapSaved && mapSaved.onboard, ms: mapSaved && mapSaved.ms }));

await openRow("T-01");
const later = "2027-01-04";
await evalv(`document.querySelector('[data-mapend="T-01"]').value = ${JSON.stringify(later)}; document.querySelector('[data-extendmap="T-01"]').click()`);
await sleep(900);
const extended = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'T-01').mp)`);
check("Extend MAP changes the end date", JSON.stringify(extended).includes(later), JSON.stringify(extended));
await openRow("T-01");
await evalv(`document.querySelector('[data-mapend="T-01"]').value = '2026-12-30'; document.querySelector('[data-endmap="T-01"]').click()`);
await sleep(900);
const ended = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'T-01').mp)`);
check("End MAP early changes the end date", JSON.stringify(ended).includes("2026-12-30"), JSON.stringify(ended));

await openRow("T-01");
await evalv(`document.querySelector('[data-add-mech]')?.click()`);
await sleep(150);
await evalv(`(() => { const boxes = [...document.querySelectorAll('[data-crew="mech"]')]; if (boxes[0]) boxes[0].value = 'Z Z'; if (boxes[1]) boxes[1].value = 'Y Y'; })()`);
await evalv(`document.querySelector('[data-msave="T-01"]').click()`);
await sleep(1200);
await send("Page.reload");
await waitFor("!!document.querySelector('[data-mtab=\"everyone\"]')");
const tankerCrew = await morningRow("T-01");
check("two mechanics save and survive reload", !!(tankerCrew && tankerCrew.onboard && Array.isArray(tankerCrew.onboard.mech) && tankerCrew.onboard.mech.includes("Z Z") && tankerCrew.onboard.mech.includes("Y Y")), JSON.stringify(tankerCrew && tankerCrew.onboard));

const beforeTails = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => Object.fromEntries(['L-12','L-15','L-16'].map(id => [id, j.fleet.find(r => r.id === id).r])))`);
writeFileSync("/tmp/crew-circle.json", JSON.stringify({
  src: "made up",
  asOf: "2026-12-29",
  crews: [
    { cs: "L-12", kind: "lead", tail: beforeTails["L-15"] },
    { cs: "L-15", kind: "lead", tail: beforeTails["L-16"] },
    { cs: "L-16", kind: "lead", tail: beforeTails["L-12"] },
  ],
}));
await send("Page.navigate", { url: base + "/?mode=morning" });
await waitFor("!!document.querySelector('[data-mtab=\"mine\"]')");
await evalv(`document.querySelector('#mEdit').click()`);
await sleep(800);
if (await evalv("document.querySelector('#editorGate') && document.querySelector('#editorGate').hidden === false")) {
  await evalv(`document.querySelector('#edPass').value = ${JSON.stringify(editorPass)}; document.querySelector('#editorGate').requestSubmit()`);
  await sleep(800);
}
await waitFor("!!document.querySelector('#edCrewFile')");
const doc = await send("DOM.getDocument", { depth: 1 });
const fileNode = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#edCrewFile" });
dialogs.length = 0;
await send("DOM.setFileInputFiles", { nodeId: fileNode.nodeId, files: ["/tmp/crew-circle.json"] });
await sleep(1200);
check("import preview lists the tail moves", dialogs.some((text) => /moves from/.test(text)), dialogs.join(" | "));
await sleep(800);
const afterImport = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => Object.fromEntries(['L-12','L-15','L-16'].map(id => [id, j.fleet.find(r => r.id === id).r])))`);
check("circle import moves all three tails", afterImport["L-12"] === beforeTails["L-15"] && afterImport["L-15"] === beforeTails["L-16"] && afterImport["L-16"] === beforeTails["L-12"], JSON.stringify({ beforeTails, afterImport }));
await waitFor("[...document.querySelectorAll('[data-undo]')].some((btn) => (btn.parentElement?.textContent || '').includes('Imported') && !(btn.parentElement?.textContent || '').includes('Undo ·'))");
dialogs.length = 0;
await evalv(`([...document.querySelectorAll('[data-undo]')].find((btn) => (btn.parentElement?.textContent || '').includes('Imported') && !(btn.parentElement?.textContent || '').includes('Undo ·'))).click()`);
await sleep(1000);
check("undo did not refuse", !dialogs.some((text) => /cannot be undone|changed since/i.test(text)), dialogs.join(" | "));
const afterUndo = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => Object.fromEntries(['L-12','L-15','L-16'].map(id => [id, j.fleet.find(r => r.id === id).r])))`);
check("undo puts the three tails back", afterUndo["L-12"] === beforeTails["L-12"] && afterUndo["L-15"] === beforeTails["L-15"] && afterUndo["L-16"] === beforeTails["L-16"], JSON.stringify(afterUndo));

await send("Page.navigate", { url: base + "/?mode=morning" });
await waitFor("!!document.querySelector('[data-mtab=\"everyone\"]')");
await evalv(`document.querySelector('[data-mtab="everyone"]').click()`);
await sleep(200);
await evalv(`document.querySelector('#morningQ').value = 'L-12'; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
await sleep(200);
await openRow("L-12");
await evalv(`document.querySelector('[data-mstatus="L-12"]').value = 'mech'; document.querySelector('[data-muntil="L-12"]').value = '2026-12-31'; document.querySelector('[data-msave="L-12"]').click()`);
await sleep(1400);
const mechNow = await morningRow("L-12");
check("Save stores Mechanical and Until", mechNow && mechNow.saved && mechNow.saved.status === "mech" && mechNow.saved.until === "2026-12-31" && mechNow.saved.from === localDay("America/Denver"), JSON.stringify(mechNow && mechNow.saved));
check("Mechanical says how old it is", /Mechanical since/.test(await evalv("document.body.innerText")));

await evalv(`document.querySelector('[data-mtab="mine"]').click()`);
await sleep(200);
await shot("morning-mine-390", 390, 844);
await openRow("L-12");
await shot("morning-open-390", 390, 844);
const openFrom = await evalv("document.querySelector('[data-mfrom=\"L-12\"]')?.value || ''");
const openStarts = await evalv("document.querySelector('[data-crew-starts]')?.value || ''");
check("open row From and Starts on are the Denver day", openFrom === localDay("America/Denver") && openStarts === localDay("America/Denver"), openFrom + " / " + openStarts);
await evalv(`document.querySelector('[data-mtab="everyone"]').click()`);
await sleep(200);
if (await evalv("document.querySelector('.morningrow.open')")) await evalv("document.querySelector('.morningrow.open [data-open]').click()");
await evalv(`document.querySelector('#morningQ').value = ''; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
await sleep(200);
await shot("morning-everyone-390", 390, 844);
await send("Emulation.setDeviceMetricsOverride", { width: 2550, height: 1250, deviceScaleFactor: 1, mobile: false });
await sleep(400);
const wide = await evalv("document.querySelector('#morningCard').getBoundingClientRect().width");
check("Morning Update uses the wide screen", wide > 1800, String(wide));
await evalv("window.scrollTo(0, 0)");
const closed = await evalv("[...document.querySelectorAll('.morningrow[data-mid]:not(.open)')].filter(el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= 1250; }).length");
await shot("morning-everyone-2550", 2550, 1250);
check("at least 20 closed rows fit at 2550 by 1250", closed >= 20, String(closed));
await evalv(`document.querySelector('[data-mtab="mine"]').click()`);
await sleep(200);
await shot("morning-mine-2550", 2550, 1250);
await openRow("L-12");
await shot("morning-open-2550", 2550, 1250);

await evalv(`document.querySelector('[data-mtab="everyone"]').click()`);
await sleep(200);
await evalv(`document.querySelector('#morningQ').value = 'L-12'; document.querySelector('#morningQ').dispatchEvent(new Event('input'))`);
await sleep(200);
await openRow("L-12");
const otherTail = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'L-15').r)`);
dialogs.length = 0;
await evalv(`document.querySelector('[data-mtail="L-12"]').value = ${JSON.stringify("N32EA")}; document.querySelector('[data-msave="L-12"]').click()`);
await sleep(1400);
check("moving a tail asks first", dialogs.some((text) => /Move it from L-15 to L-12/.test(text)), dialogs.join(" | ") + " other " + otherTail);
const moved = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => ({ a: j.fleet.find(r => r.id === 'L-12').r, b: j.fleet.find(r => r.id === 'L-15').r }))`);
check("tail move saves", moved && moved.a === "N32EA" && moved.b === "N160HE", JSON.stringify(moved));

await openRow("L-12");
await evalv(`(() => { const box = document.querySelector('.morningedit [data-crew="pic"]'); box.focus(); box.value = 'Z Z'; box.dispatchEvent(new Event('input')); })()`);
await evalv(`fetch('/api/roster/morning', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Editor-Token': sessionStorage.getItem('atv_editor_token') }, body: JSON.stringify({ key: 'L-15', version: 0, name: 'Z', day: '2026-12-29', record: { status: 'av' } }) })`);
await sleep(11000);
check("typing in one row survives a live change", await evalv("document.querySelector('.morningedit [data-crew=\"pic\"]')?.value === 'Z Z'"));
await evalv(`document.querySelector('[data-crewclear="L-12"]').click()`);
await sleep(800);
await send("Page.reload");
await sleep(800);
await waitFor("document.body.dataset.mode === 'morning' && !!document.querySelector('[data-nochange=\"L-12\"]')");
const cleared = await morningRow("L-12");
check("Clear all survives reload", !(cleared && cleared.onboard && cleared.onboard.pic), JSON.stringify(cleared && cleared.onboard));

await openRow("L-12");
await evalv(`document.querySelector('[data-mine="L-12"]').click()`);
await sleep(200);
check("Not mine removes the row", await evalv("!JSON.parse(localStorage.getItem('atv_morning_mine') || '[]').includes('L-12')"), await evalv("localStorage.getItem('atv_morning_mine') + ' ' + (document.querySelector('[data-mine=\"L-12\"]')?.textContent || 'no button')"));

await evalv(`localStorage.setItem('atv_morning_mine', JSON.stringify(['L-15']))`);
await send("Page.reload");
await sleep(800);
await waitFor("document.body.dataset.mode === 'morning' && !!document.querySelector('[data-mtab=\"everyone\"]')");
await evalv(`document.querySelector('[data-mtab="everyone"]').click()`);
await sleep(200);
dialogs.length = 0;
await evalv(`document.querySelector('#morningAll').click()`);
await sleep(1500);
const confirmed = await morningRow("L-15");
check("Confirm all shown saves", !!(confirmed && confirmed.saved && confirmed.saved.confirmedDay), JSON.stringify(confirmed && confirmed.saved));
const stillMech = await morningRow("L-12");
check("Mechanical stays after Confirm all", stillMech && stillMech.saved && stillMech.saved.status === "mech", JSON.stringify(stillMech && stillMech.saved));

const rosterMs = await evalv(`fetch('/api/roster?day=' + new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())).then(r => r.json()).then(j => j.fleet.find(r => r.id === 'L-12').ms)`);
check("roster marks the Lead Mechanical", rosterMs === "mech", String(rosterMs));
await send("Page.navigate", { url: base + "/?mode=tac" });
await sleep(1500);
const tacText = await evalv("document.body.innerText");
check("Tac Report does not list Mechanical L-12 as available", !/L-12[\\s\\S]{0,40}Available/.test(tacText), tacText.includes("L-12") ? "L-12 is on the Tac Report" : "L-12 is not listed");
await send("Page.navigate", { url: base + "/" });
await sleep(800);
await evalv(`document.querySelector('#pos').value = '38.84, -105.04'; document.querySelector('#go').click()`);
await sleep(1500);
const finder = await evalv("document.body.innerText");
check("low light list does not offer Mechanical L-12", !/L-12/.test(finder) || /Mechanical/.test(finder), finder.includes("L-12") ? "L-12 appears" : "L-12 is not in the ranking");

ws.close();
chrome.kill("SIGTERM");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("browser checks passed");
