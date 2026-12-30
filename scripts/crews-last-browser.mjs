/** Browser checks for the last crew and Editor fixes. Not part of npm test. */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.ATV_URL || "http://127.0.0.1:43150";
const appPass = process.env.ATV_APP_PASSWORD || "fake-app-pass-do-not-use";
const editorPass = process.env.EDITOR_PASS || "fake-editor-pass-do-not-use";
const outDir = process.env.ATV_SHOTS || "/opt/cursor/artifacts";
mkdirSync(outDir, { recursive: true });

const chrome = spawn("google-chrome", ["--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=/tmp/chrome-crews-last", "--remote-debugging-port=9234", "about:blank"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const pages = await fetch("http://127.0.0.1:9234/json/list").then((r) => r.json());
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
async function waitFor(expression, tries = 40) {
  for (let i = 0; i < tries; i++) {
    if (await evalv(expression)) return;
    await sleep(250);
  }
  throw new Error("timed out waiting for " + expression);
}
async function setView(width, height) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 800 });
  await sleep(250);
}
async function mouseClick(selector) {
  const box = await evalv(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, top: r.top, bottom: r.bottom, hit: !!(hit && (hit === el || el.contains(hit))) };
  })()`);
  if (!box || box.w < 2 || box.h < 2) throw new Error("Save is not on screen: " + selector);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
  return box;
}
async function shot(name, width, height) {
  await setView(width, height);
  await evalv("document.querySelector('#edRecord')?.scrollIntoView({ block: 'start' })");
  await sleep(300);
  const img = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/${name}.png`, Buffer.from(img.data, "base64"));
}
const localDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function addDays(iso, days) {
  const when = new Date(iso + "T12:00:00Z");
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setTimezoneOverride", { timezoneId: "America/Denver" });
await setView(1300, 900);
await send("Page.navigate", { url: base + "/" });
await sleep(800);
if (await evalv("!!document.querySelector('#password')")) {
  await evalv(`document.querySelector('#password').value = ${JSON.stringify(appPass)}`);
  await evalv("document.querySelector('form').submit()");
  await sleep(1500);
}
const token = await evalv(`fetch('/api/editor-auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ${JSON.stringify(editorPass)} }) }).then(r => r.json()).then(j => j.token)`);
await evalv(`sessionStorage.setItem('atv_editor', '1'); sessionStorage.setItem('atv_editor_token', ${JSON.stringify(token)}); localStorage.setItem('atv_editor_name', 'Z')`);

async function openEditor(kind, key) {
  await send("Page.navigate", { url: base + "/?mode=editor" });
  await waitFor("!!document.querySelector('#edQ')");
  if (kind === "base") {
    await evalv("document.querySelector('#edBases').click()");
    await sleep(300);
    if (!(await evalv("!!document.querySelector('[data-edkey=\"ABI\"], [data-edkey=\"ABQ\"]')"))) {
      await evalv("document.querySelector('#edBases').click()");
      await sleep(300);
    }
  }
  await waitFor("!!document.querySelector('#edQ')");
  await evalv(`(() => { const q = document.querySelector('#edQ'); q.value = ${JSON.stringify(key)}; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await waitFor(`!!document.querySelector('[data-edkey=${JSON.stringify(key)}]')`);
  await evalv(`document.querySelector('[data-edkey=${JSON.stringify(key)}]')?.click()`);
  await waitFor("!!document.querySelector('#edRecord') && !!document.querySelector('#edSave')");
}

for (const [width, height] of [[390, 844], [1024, 700], [1300, 900], [2550, 1250]]) {
  await setView(width, height);
  await openEditor("fleet", "L-15");
  await evalv("document.querySelector('#edRecord')?.scrollIntoView({ block: 'start' })");
  await sleep(200);
  const before = await evalv(`(() => { const el = document.querySelector('#edSave'); const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { top: r.top, bottom: r.bottom, hit: !!(hit && (hit === el || el.contains(hit))), view: window.innerHeight }; })()`);
  check(`Save is in view for L-15 at ${width}x${height}`, before.hit && before.top >= 0 && before.bottom <= before.view + 1, JSON.stringify(before));
  await evalv(width < 800 ? "window.scrollBy(0, 400)" : "document.querySelector('#edForm').scrollTop = 400");
  await sleep(200);
  const afterScroll = await evalv(`(() => { const el = document.querySelector('#edSave'); const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { top: r.top, bottom: r.bottom, hit: !!(hit && (hit === el || el.contains(hit))), view: window.innerHeight }; })()`);
  check(`Save stays in view after scrolling L-15 at ${width}x${height}`, afterScroll.hit && afterScroll.top >= 0 && afterScroll.bottom <= afterScroll.view + 1, JSON.stringify(afterScroll));
  await evalv("document.querySelector('[data-status]').value = 'ana'");
  await mouseClick("#edSave");
  await sleep(900);
  await send("Page.reload");
  await sleep(1200);
  await openEditor("fleet", "L-15");
  check(`mouse Save kept L-15 status at ${width}x${height}`, await evalv("document.querySelector('[data-status]')?.value === 'ana'"), await evalv("document.querySelector('[data-status]')?.value || ''"));
  await evalv("document.querySelector('[data-status]').value = ''");
  await mouseClick("#edSave");
  await sleep(800);
}

await setView(1300, 900);
await openEditor("base", "ABI");
await evalv("document.querySelector('#edRecord')?.scrollIntoView({ block: 'start' })");
await sleep(200);
const baseSave = await evalv(`(() => { const el = document.querySelector('#edSave'); const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { hit: !!(hit && (hit === el || el.contains(hit))), top: r.top, bottom: r.bottom, view: window.innerHeight }; })()`);
check("Save is in view for a base", baseSave.hit && baseSave.top >= 0 && baseSave.bottom <= baseSave.view + 1, JSON.stringify(baseSave));

for (const [width, height] of [[390, 844], [1300, 900], [2550, 1250]]) {
  await setView(width, height);
  await openEditor("fleet", "T-104");
  const order = await evalv(`(() => {
    const heads = [...document.querySelectorAll('#edRecord h3')].map(h => (h.textContent || '').trim().toLowerCase());
    const fo = [...document.querySelectorAll('#edCrew label')].find(label => (label.textContent || '').includes('First Officer'));
    return {
      title: document.querySelector('#edRecord h2')?.textContent || '',
      statusAt: heads.indexOf('status'),
      crewAt: heads.indexOf('crew'),
      mapAt: heads.indexOf('map and days off'),
      detailsAt: heads.indexOf('aircraft details'),
      foOwnsBox: !!(fo && fo.querySelector('[data-crew="fo"]')),
      picOwnsBox: !![...document.querySelectorAll('#edCrew label')].find(label => (label.textContent || '').includes('Captain') && label.querySelector('[data-crew="pic"]')),
      cols: getComputedStyle(document.querySelector('.crewgrid')).gridTemplateColumns.split(' ').length,
    };
  })()`);
  check(`T-104 page order at ${width}`, order.title === "T-104" && order.statusAt >= 0 && order.crewAt > order.statusAt && order.mapAt > order.crewAt && order.detailsAt > order.mapAt, JSON.stringify(order));
  check(`crew labels sit on their own boxes at ${width}`, order.foOwnsBox && order.picOwnsBox, JSON.stringify(order));
  check(`crew boxes are ${width < 800 ? "two" : "four"} across at ${width}`, order.cols === (width < 800 ? 2 : 4), String(order.cols));

  const tomorrow = addDays(localDay(), 1);
  await evalv(`document.querySelector('[data-crew="pic"]').value = 'Z Z'; document.querySelector('[data-crew="fo"]').value = 'Y Y'; document.querySelector('[data-crew-starts]').value = ${JSON.stringify(tomorrow)}`);
  await mouseClick("#edSave");
  await sleep(900);
  const toast = await evalv("document.body.innerText");
  check(`future crew save says the start day at ${width}`, toast.includes("New crew starts"), toast.includes("Saved") ? "saved" : toast.slice(0, 80));
  await send("Page.reload");
  await sleep(1200);
  await openEditor("fleet", "T-104");
  const nextLine = await evalv("document.querySelector('#edNextCrew')?.innerText || ''");
  check(`future crew stays visible after reload at ${width}`, nextLine.includes("Next crew starts") && nextLine.includes("Z Z") && nextLine.includes("Y Y") && nextLine.includes("Change") && nextLine.includes("Remove"), nextLine);
  await evalv("document.querySelector('#edCrewDrop').click()");
  await sleep(800);

  const beforeMove = await evalv(`fetch('/api/roster?day=${localDay()}').then(r => r.json()).then(j => ({ from: j.fleet.find(r => r.id === 'L-33'), to: j.fleet.find(r => r.id === 'L-16') }))`);
  await openEditor("fleet", "L-16");
  await evalv(`(() => { const box = document.querySelector('[data-f="r"]'); box.value = 'N556MC'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const filled = await evalv("document.querySelector('[data-f=\"t\"]').value");
  check(`known tail loads its make and model at ${width}`, !!beforeMove.from.t && filled === beforeMove.from.t, filled || "(blank)");
  dialogs.length = 0;
  await mouseClick("#edSave");
  await sleep(900);
  await send("Page.reload");
  await sleep(1200);
  const moved = await evalv(`fetch('/api/roster?day=${localDay()}').then(r => r.json()).then(j => ({ from: j.fleet.find(r => r.id === 'L-33'), to: j.fleet.find(r => r.id === 'L-16') }))`);
  check(`moved tail keeps its own make and model at ${width}`, !!beforeMove.from.t && moved.to.r === "N556MC" && moved.to.t === beforeMove.from.t && !moved.from.r && !moved.from.t, JSON.stringify({ to: moved.to.r + " " + moved.to.t, from: moved.from.r + " " + moved.from.t }));
  await openEditor("fleet", "L-16");
  await evalv(`(() => { const box = document.querySelector('[data-f="r"]'); box.value = ${JSON.stringify(beforeMove.to.r)}; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  dialogs.length = 0;
  await mouseClick("#edSave");
  await sleep(800);
  await openEditor("fleet", "L-33");
  await evalv(`(() => { const box = document.querySelector('[data-f="r"]'); box.value = 'N556MC'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  dialogs.length = 0;
  await mouseClick("#edSave");
  await sleep(800);

  await openEditor("fleet", "T-104");
  await evalv("document.querySelector('[data-status]').value = 'mech'; document.querySelector('[data-until]').value = '2027-01-03'");
  await mouseClick("#edSave");
  await sleep(800);
  await send("Page.reload");
  await sleep(1200);
  await openEditor("fleet", "T-104");
  const log = await evalv("document.querySelector('#rosterLog')?.innerText || ''");
  check(`recent changes names T-104 and the status at ${width}`, log.includes("T-104 ·") && log.includes("Mechanical until Jan 3") && !log.includes("Z Z"), log.slice(0, 240));
  await evalv("document.querySelector('[data-status]').value = ''; document.querySelector('[data-until]').value = ''");
  await mouseClick("#edSave");
  await sleep(700);
}

await openEditor("fleet", "T-104");
await shot("editor-t104-390", 390, 844);
await shot("editor-t104-2550", 2550, 1250);
await openEditor("fleet", "L-15");
await shot("editor-lead-390", 390, 844);
await shot("editor-lead-2550", 2550, 1250);

const sizes = await evalv(`(async () => {
  const day = ${JSON.stringify(localDay())};
  const full = await fetch('/api/roster?day=' + day).then(r => r.text());
  const body = JSON.parse(full);
  const quiet = await fetch('/api/roster?rev=' + body.rev + '&day=' + day + '&seen=' + encodeURIComponent(body.daySig)).then(r => r.text());
  return { full: full.length, quiet: quiet.length, unchanged: JSON.parse(quiet).unchanged === true };
})()`);
check("quiet roster answer stays small", sizes.unchanged && sizes.quiet < 200 && sizes.full > sizes.quiet * 10, JSON.stringify(sizes));

ws.close();
chrome.kill("SIGTERM");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("browser checks passed");
