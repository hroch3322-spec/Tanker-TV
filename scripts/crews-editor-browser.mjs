/** Browser checks for crews in the Editor. Not part of npm test. */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.ATV_URL || "http://127.0.0.1:43150";
const appPass = process.env.ATV_APP_PASSWORD || "fake-app-pass-do-not-use";
const editorPass = process.env.EDITOR_PASS || "fake-editor-pass-do-not-use";
const outDir = process.env.ATV_SHOTS || "/opt/cursor/artifacts";
const viewW = Number(process.env.ATV_VIEW_W || 1280);
const viewH = Number(process.env.ATV_VIEW_H || 900);
mkdirSync(outDir, { recursive: true });

const chrome = spawn("google-chrome", ["--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=/tmp/chrome-crews-editor", "--remote-debugging-port=9231", "about:blank"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const pages = await fetch("http://127.0.0.1:9231/json/list").then((r) => r.json());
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
async function waitFor(expression, tries = 30) {
  for (let i = 0; i < tries; i++) {
    if (await evalv(expression)) return;
    await sleep(250);
  }
  throw new Error("timed out waiting for " + expression);
}
async function setView(width, height) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 800 });
  await sleep(200);
}
async function shot(name, width, height) {
  await setView(width, height);
  await evalv("document.querySelector('#edRecord')?.scrollIntoView({ block: 'start' })");
  await sleep(300);
  const img = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/${name}.png`, Buffer.from(img.data, "base64"));
  if (width < 800) {
    await evalv("document.querySelector('#edCrew')?.scrollIntoView({ block: 'start' })");
    await sleep(300);
    const crew = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(`${outDir}/${name}-crew.png`, Buffer.from(crew.data, "base64"));
  }
}
const localDay = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function addDays(iso, days) {
  const when = new Date(iso + "T12:00:00Z");
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setTimezoneOverride", { timezoneId: "America/Denver" });
await setView(viewW, viewH);
await send("Page.navigate", { url: base + "/?mode=morning" });
await sleep(800);
if (await evalv("!!document.querySelector('#password')")) {
  await evalv(`document.querySelector('#password').value = ${JSON.stringify(appPass)}`);
  await evalv("document.querySelector('form').submit()");
  await sleep(1500);
}
check("old Morning Update link opens Base Finder", await evalv("document.querySelector('#mFinder').classList.contains('on') && !document.body.innerText.includes('Morning Update')"));
check("three tabs", await evalv("document.querySelectorAll('.modeseg button').length === 3"));

const token = await evalv(`fetch('/api/editor-auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ${JSON.stringify(editorPass)} }) }).then(r => r.json()).then(j => j.token)`);
await evalv(`sessionStorage.setItem('atv_editor', '1'); sessionStorage.setItem('atv_editor_token', ${JSON.stringify(token)}); localStorage.setItem('atv_editor_name', 'Z')`);

async function openEditor(id) {
  await send("Page.navigate", { url: base + "/?mode=editor" });
  await waitFor("!!document.querySelector('#edQ')");
  await evalv(`(() => { const q = document.querySelector('#edQ'); q.value = ${JSON.stringify(id)}; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(300);
  await evalv(`document.querySelector('[data-edkey=${JSON.stringify(id)}]')?.click()`);
  await waitFor("!!document.querySelector('#edRecord')");
}

async function saveEditor() {
  await evalv("document.querySelector('#edSave').click()");
  await sleep(900);
}

await openEditor("T-01");
await waitFor("!!document.querySelector('[data-status]') && !!document.querySelector('#edSave') && !document.body.innerText.includes('Morning Update')");
check("Editor page has Status, crew, and one Save", await evalv("!!document.querySelector('[data-status]') && !!document.querySelector('[data-crew=\"pic\"]') && !!document.querySelector('#edSave') && !document.querySelector('#edCrewSave')"));
check("Starts on is the Denver day", await evalv(`document.querySelector('[data-crew-starts]').value === ${JSON.stringify(localDay("America/Denver"))}`), await evalv("document.querySelector('[data-crew-starts]')?.value || ''"));
await evalv(`(() => {
  const set = (key, value) => { const box = document.querySelector('[data-crew="' + key + '"]:not([data-crew-many])'); if (box) box.value = value; };
  set('pic', 'Z Z'); set('fo', 'Y Y'); set('fe', 'Z Y');
  const add = document.querySelector('[data-add-mech]');
  if (add) add.click();
  const mechs = [...document.querySelectorAll('[data-crew="mech"]')];
  if (mechs[0]) mechs[0].value = 'Z Z';
  if (mechs[1]) mechs[1].value = 'Y Y';
})()`);
await saveEditor();
await send("Page.reload");
await sleep(1200);
await openEditor("T-01");
const crewNow = await evalv(`fetch('/api/roster?day=${localDay("America/Denver")}').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'T-01'))`);
check("whole crew and two mechanics survive reload", crewNow && crewNow.onboard && crewNow.onboard.pic === "Z Z" && Array.isArray(crewNow.onboard.mech) && crewNow.onboard.mech.includes("Z Z") && crewNow.onboard.mech.includes("Y Y"), JSON.stringify(crewNow && crewNow.onboard));
check("saving after 8:57 PM Mountain uses today", crewNow && crewNow.crewEntered === localDay("America/Denver"), String(crewNow && crewNow.crewEntered));
const enteredBefore = crewNow && crewNow.crewEntered;
await evalv("document.querySelector('[data-status]').value = 'ana'");
await saveEditor();
await send("Page.reload");
await sleep(1200);
await openEditor("T-01");
const afterStatusOnly = await evalv(`fetch('/api/roster?day=${localDay("America/Denver")}').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'T-01'))`);
check("saving without touching the crew keeps Crew entered", afterStatusOnly && afterStatusOnly.crewEntered === enteredBefore && afterStatusOnly.onboard && afterStatusOnly.onboard.pic === "Z Z" && afterStatusOnly.ms === "ana", JSON.stringify({ entered: afterStatusOnly && afterStatusOnly.crewEntered, pic: afterStatusOnly && afterStatusOnly.onboard, ms: afterStatusOnly && afterStatusOnly.ms }));
await evalv("document.querySelector('[data-status]').value = ''");
await saveEditor();
await openEditor("T-01");
await evalv("document.querySelector('#edCrewClear').click()");
check("Clear all empties the boxes", await evalv("[...document.querySelectorAll('#edForm [data-crew]')].every(box => !box.value)"));
await openEditor("T-15");
await openEditor("T-01");
const crewAfterClear = await evalv(`fetch('/api/roster?day=${localDay("America/Denver")}').then(r => r.json()).then(j => j.fleet.find(r => r.id === 'T-01').onboard)`);
check("Clear all without Save leaves the crew", crewAfterClear && crewAfterClear.pic === "Z Z", JSON.stringify(crewAfterClear));

const tomorrow = addDays(localDay("America/Denver"), 1);
await evalv(`document.querySelector('[data-crew="pic"]').value = 'Y Z'; document.querySelector('[data-crew-starts]').value = ${JSON.stringify(tomorrow)}`);
await saveEditor();
await openEditor("T-01");
const picToday = await evalv("document.querySelector('[data-crew=\"pic\"]').value");
check("a crew that starts tomorrow does not show today", picToday === "Z Z", picToday);

await openEditor("L-12");
const tails = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => ({ a: j.fleet.find(r => r.id === 'L-12'), b: j.fleet.find(r => r.id === 'L-15') }))`);
await evalv(`document.querySelector('[data-status]').value = 'mech'; document.querySelector('[data-crew="pic"]') && (document.querySelector('[data-crew="pic"]').value = 'Z Z'); document.querySelector('[data-f="r"]').value = ${JSON.stringify(tails.b.r)}`);
dialogs.length = 0;
await saveEditor();
await sleep(600);
check("tail move asks and says the other number will have no aircraft", dialogs.some((text) => text.includes("will have no aircraft")), dialogs.join(" | "));
const moved = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => ({ a: j.fleet.find(r => r.id === 'L-12'), b: j.fleet.find(r => r.id === 'L-15'), log: null }))`);
check("status, crew, and tail saved together", moved.a.ms === "mech" && moved.a.r === tails.b.r && moved.a.onboard && moved.a.onboard.pic === "Z Z" && !moved.b.r, JSON.stringify({ a: moved.a.r, b: moved.b.r, ms: moved.a.ms, pic: moved.a.onboard }));
await evalv("document.querySelector('[data-undo]').click()");
await sleep(900);
const undone = await evalv(`fetch('/api/roster?day=${localDay("America/Denver")}').then(r => r.json()).then(j => ({ a: j.fleet.find(r => r.id === 'L-12'), b: j.fleet.find(r => r.id === 'L-15') }))`);
check("one undo puts status, crew, and tail back", undone.a.r === tails.a.r && undone.b.r === tails.b.r && !undone.a.ms && !(undone.a.onboard && undone.a.onboard.pic === "Z Z"), JSON.stringify({ a: undone.a.r, b: undone.b.r, ms: undone.a.ms, pic: undone.a.onboard }));

await openEditor("L-12");
await evalv(`document.querySelector('[data-status]').value = 'mech'; document.querySelector('[data-until]').value = ${JSON.stringify(addDays(localDay("America/Denver"), -1))}`);
await saveEditor();
await openEditor("L-12");
check("a passed Until date goes back to Automatic", await evalv("document.querySelector('[data-status]').value === ''"));

await openEditor("L-12");
await evalv(`document.querySelector('[data-f="r"]').value = ${JSON.stringify(tails.b.r)}`);
dialogs.length = 0;
await saveEditor();
await sleep(500);
const afterMove = await evalv(`fetch('/api/roster').then(r => r.json()).then(j => ({ a: j.fleet.find(r => r.id === 'L-12').r, b: j.fleet.find(r => r.id === 'L-15').r }))`);
check("moved tail leaves the other Lead with no aircraft", afterMove.a === tails.b.r && !afterMove.b, JSON.stringify(afterMove));

const conflict = await evalv(`(async () => {
  const snap = await fetch('/api/roster').then(r => r.json());
  const row = snap.fleet.find(r => r.id === 'L-15');
  const version = snap.versions.fleet['L-15'] || 0;
  const body = { kind: 'fleet', key: 'L-15', version, name: 'Z', record: row, q: row.q, day: '2026-12-29', status: { status: 'do', until: '' } };
  const headers = { 'Content-Type': 'application/json', 'X-Editor-Token': sessionStorage.getItem('atv_editor_token') };
  const one = await fetch('/api/roster/save', { method: 'POST', headers, body: JSON.stringify(body) });
  const two = await fetch('/api/roster/save', { method: 'POST', headers, body: JSON.stringify({ ...body, status: { status: 'ua', until: '' } }) });
  return { one: one.status, two: two.status };
})()`);
check("second save of the same aircraft is refused", conflict.one === 200 && conflict.two === 409, JSON.stringify(conflict));

await send("Page.addScriptToEvaluateOnNewDocument", { source: "(() => { const fixed = Date.parse('2026-12-29T21:00:00Z'); const RealDate = Date; Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } }; })();" });
await send("Page.navigate", { url: base + "/?mode=fleet" });
await sleep(800);
await evalv("document.querySelector('#refreshBtn')?.click()");
await sleep(2000);
await send("Page.navigate", { url: base + "/" });
await waitFor("document.body && document.body.dataset.mode === 'finder' && !!document.querySelector('#go')");
await sleep(800);
await evalv("document.querySelector('#segV').click()");
await evalv(`document.querySelector('#pos').value = '38.84, -105.04'; document.querySelector('#go').click()`);
await waitFor("document.querySelectorAll('#list [data-ete]').length > 0");
await evalv("document.querySelector('#list [data-ete]').click()");
await waitFor("!!document.querySelector('.ete')");
await evalv("document.querySelector('.leadmore')?.click()");
await sleep(300);
const beforeMech = await evalv("document.querySelector('.ete').innerText");
check("Lead is in the VLAT list before Mechanical", beforeMech.includes("L-12") && beforeMech.includes("CLOSEST LEAD"), beforeMech.includes("CLOSEST LEAD") ? beforeMech.slice(beforeMech.indexOf("Closest Lead"), beforeMech.indexOf("Closest Lead") + 220) : beforeMech.slice(0, 180));
await evalv("document.querySelector('#cM').click()");
await evalv("document.querySelector('#go').click()");
await waitFor("document.querySelectorAll('#list [data-ete]').length > 0");
await sleep(400);
if (!(await evalv("!!document.querySelector('.ete')"))) await evalv("document.querySelector('#list [data-ete]').click()");
await waitFor("!!document.querySelector('.ete')");
await evalv("document.querySelector('.leadmore')?.click()");
await sleep(300);
check("Lead is in the MAFFS list before Mechanical", await evalv("[...document.querySelectorAll('.leadbox')].some(box => box.innerText.includes('L-12'))"), await evalv("[...document.querySelectorAll('.leadbox')].map(box => box.innerText).join(' | ').slice(0, 220)"));

await openEditor("L-12");
await evalv("document.querySelector('[data-status]').value = 'mech'");
await saveEditor();
await send("Page.navigate", { url: base + "/" });
await waitFor("document.body && document.body.dataset.mode === 'finder' && !!document.querySelector('#go')");
await sleep(800);
await evalv("document.querySelector('#segV').click()");
await evalv(`document.querySelector('#pos').value = '38.84, -105.04'; document.querySelector('#go').click()`);
await waitFor("document.querySelectorAll('#list [data-ete]').length > 0");
await evalv("document.querySelector('#list [data-ete]').click()");
await waitFor("!!document.querySelector('.ete')");
await evalv("document.querySelector('.leadmore')?.click()");
await sleep(300);
check("Mechanical Lead is gone from the VLAT panel", !(await evalv("[...document.querySelectorAll('.leadbox')].some(box => box.innerText.includes('L-12'))")), await evalv("[...document.querySelectorAll('.leadbox')].map(box => box.innerText).join(' | ').slice(0, 220)"));
await evalv("document.querySelector('#cM').click()");
await evalv("document.querySelector('#go').click()");
await waitFor("document.querySelectorAll('#list [data-ete]').length > 0");
await sleep(400);
if (!(await evalv("!!document.querySelector('.ete')"))) await evalv("document.querySelector('#list [data-ete]').click()");
await waitFor("!!document.querySelector('.ete')");
await evalv("document.querySelector('.leadmore')?.click()");
await sleep(300);
check("Mechanical Lead is gone from the MAFFS panel", !(await evalv("[...document.querySelectorAll('.leadbox')].some(box => box.innerText.includes('L-12'))")), await evalv("[...document.querySelectorAll('.leadbox')].map(box => box.innerText).join(' | ').slice(0, 220)"));
await send("Page.addScriptToEvaluateOnNewDocument", { source: "(() => { const fixed = Date.parse('2026-12-29T23:30:00Z'); const RealDate = Date; Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } }; })();" });
await send("Page.navigate", { url: base + "/" });
await waitFor("document.body && document.body.dataset.mode === 'finder' && !!document.querySelector('#go')");
await sleep(800);
await evalv("document.querySelector('#segV').click()");
await evalv(`document.querySelector('#pos').value = '38.84, -105.04'; document.querySelector('#go').click()`);
await waitFor("document.querySelectorAll('#list [data-ete]').length > 0");
await evalv("document.querySelector('#list [data-ete]').click()");
await waitFor("!!document.querySelector('.ete')");
const low = await evalv("document.querySelector('.ete')?.innerText || ''");
check("low light list is on screen", low.includes("CLOSEST AERIAL SUPERVISION"), low.slice(0, 120));
check("low light list does not offer Mechanical L-12", low.includes("CLOSEST AERIAL SUPERVISION") && !low.includes("L-12"), low.slice(low.indexOf("CLOSEST AERIAL SUPERVISION"), low.indexOf("CLOSEST AERIAL SUPERVISION") + 180));

await send("Page.navigate", { url: base + "/?mode=fleet" });
await sleep(1500);
await evalv("document.querySelector('#refreshBtn')?.click()");
await sleep(1500);
check("Fleet Board shows Mechanical and flying", await evalv("document.body.innerText.includes('Mechanical') && document.body.innerText.includes('flying now')"), await evalv("document.body.innerText.slice(0, 200)"));

const count = await evalv("fetch('/api/roster').then(r => r.json()).then(j => j.fleet.filter(r => !r.loose).length)");
check("bundled aircraft still present", count === 155, String(count));

await openEditor("T-01");
await waitFor("(document.querySelector('#edUpdated')?.innerText || '').includes('Last updated')");
check("Last updated line is under the title", await evalv("/Last updated [A-Z][a-z]{2} \\d{1,2}, \\d{1,2}:\\d{2} [AP]M, by Z/.test(document.querySelector('#edUpdated')?.innerText || '')"), await evalv("document.querySelector('#edUpdated')?.innerText || ''"));
await shot("editor-lat-390", 390, 844);
await shot("editor-lat-2550", 2550, 1250);
await openEditor("L-12");
await waitFor("!!document.querySelector('#edRecord')");
await shot("editor-lead-390", 390, 844);
await shot("editor-lead-2550", 2550, 1250);

ws.close();
chrome.kill("SIGTERM");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("browser checks passed");
