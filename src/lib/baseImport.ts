import { esc } from "./html";
import { baseTypes } from "./place-rules.mjs";
import { IMPORT_MAX_BYTES, importKind, kindWord, parseImport, type ImportKind, type BaseChange, type ImportFile, type ImportPlan, type ImportRow } from "./roster-rules.mjs";

export type ImportConflict = { key: string; version: number; current: unknown; mine: unknown; changes: BaseChange[]; error: string };
type Reply = { status: number; body: Record<string, unknown> };

export type ImportState = {
  kind: ImportKind;
  file: ImportFile;
  plan: ImportPlan;
  checked: Set<number>;
  farOk: Set<number>;
  conflicts: ImportConflict[];
  /** code -> true to use mine, false to keep theirs. */
  choice: Map<string, boolean>;
  error: string;
  busy: boolean;
};

export function startImport(file: ImportFile, plan: ImportPlan, kind: ImportKind = "base"): ImportState {
  return { kind, file, plan, checked: new Set(plan.added.map((r) => r.index)), farOk: new Set(), conflicts: [], choice: new Map(), error: "", busy: false };
}

const rowsIn = (state: ImportState) => state.file[importKind(state.kind).list] || [];

function rowsOf(state: ImportState): ImportRow[] {
  return [...state.plan.added, ...state.plan.changed, ...state.plan.problems.filter((r) => r.far != null)];
}

export function importPicks(state: ImportState) {
  return rowsOf(state)
    .filter((r) => state.checked.has(r.index))
    .map((r) => ({ record: rowsIn(state)[r.index], version: r.version, ...(state.farOk.has(r.index) ? { jaFar: true } : {}) }));
}

/** Apply the theirs/yours choices to the pending picks. */
export function settleConflicts(state: ImportState) {
  for (const c of state.conflicts) {
    const row = rowsOf(state).find((r) => importKind(state.kind).key(rowsIn(state)[r.index]) === importKind(state.kind).key({ id: c.key, c: c.key }));
    if (!row) continue;
    if (state.choice.get(c.key)) row.version = c.version;
    else state.checked.delete(row.index);
  }
  state.conflicts = [];
  state.choice = new Map();
}

const head = (r: ImportRow) => `<b>${esc(r.code || "Row " + (r.index + 1))}</b> ${esc(r.name)}`;
const changeLines = (changes: BaseChange[] = []) => changes.map((c) => `<div class="impchg">${esc(c.label)}: <s>${esc(c.from)}</s> → ${esc(c.to)}</div>`).join("");
const pick = (state: ImportState, r: ImportRow, body: string) =>
  `<label class="improw"><input type="checkbox" data-imp="${r.index}"${state.checked.has(r.index) ? " checked" : ""}><span>${head(r)}${body}</span></label>`;

export function importHTML(state: ImportState): string {
  const { plan } = state;
  const K = importKind(state.kind);
  const err = state.error ? `<div class="ederr">${esc(state.error)}</div>` : "";
  if (state.conflicts.length) {
    const boxes = state.conflicts.map((c) => {
      const choice = state.choice.get(c.key);
      const lines = c.changes.map((ch) => `<div>${esc(ch.label)}: theirs ${esc(ch.from)}, yours ${esc(ch.to)}</div>`).join("");
      return `<div class="stalewarn" data-impconf="${esc(c.key)}"><b>${esc(c.key)}</b> was changed by someone else.${c.current ? "" : " They removed it."}${lines || (c.error ? `<div>${esc(c.error)}</div>` : "<div>Theirs and yours now match.</div>")}
        <div class="sharebar"><button type="button" data-imptheirs="${esc(c.key)}" aria-pressed="${choice === false}">Keep theirs</button>${c.mine ? `<button type="button" data-impmine="${esc(c.key)}" aria-pressed="${choice === true}">Save mine anyway</button>` : ""}</div></div>`;
    }).join("");
    const done = state.conflicts.every((c) => state.choice.has(c.key));
    return `<div class="impbox"><h3>Choose for each ${esc(K.one)}</h3>${boxes}${err}<div class="sharebar"><button type="button" id="impGo"${done && !state.busy ? "" : " disabled"}>Finish import</button><button type="button" id="impCancel">Cancel</button></div></div>`;
  }
  const problems = plan.problems.map((r) => {
    const far = r.far != null
      ? `<label class="impfar"><input type="checkbox" data-impfar="${r.index}"${state.farOk.has(r.index) ? " checked" : ""}> This point is ${r.far.toFixed(1)} NM from the base. I checked it.</label>${changeLines(r.changes)}`
      : "";
    return `<div class="improw impbad"><input type="checkbox" disabled aria-label="Can't import"><span>${head(r)}<div class="impchg">${esc(r.reason || "")}</div>${far}</span></div>`;
  }).join("");
  const n = state.checked.size;
  return `<div class="impbox"><h3>Check this import</h3>
    <div class="ednote">${plan.src ? "Source: " + esc(plan.src) + ". " : ""}Nothing is saved until you press Save.${plan.same.length ? ` ${plan.same.length} already match.` : ""}</div>
    <h4>New (${plan.added.length})</h4>${plan.added.map((r) => pick(state, r, ` <small>${esc(state.kind === "fleet" ? [kindWord(r.base.k), r.base.t].filter(Boolean).join(" · ") : baseTypes(r.base).join(", "))}</small>`)).join("") || '<div class="ednote">None</div>'}
    <h4>Changed (${plan.changed.length})</h4>${plan.changed.length > 1 ? '<div class="sharebar"><button type="button" id="impAll">Check all changed</button></div>' : ""}${plan.changed.map((r) => pick(state, r, changeLines(r.changes))).join("") || '<div class="ednote">None</div>'}
    <h4>Problems (${plan.problems.length})</h4>${problems || '<div class="ednote">None</div>'}
    ${err}<div class="sharebar"><button type="button" id="impGo"${n && !state.busy ? "" : " disabled"}>${state.busy ? "Saving..." : `Save ${n} ${n === 1 ? K.one : K.noun}`}</button><button type="button" id="impCancel">Cancel</button></div></div>`;
}

export function logGroupHTML(summary: string, group: { text: string }[], undo: string): string {
  return `<details class="loggroup"><summary>${summary} ${undo}</summary>${group.map((g) => `<div>${esc(g.text)}</div>`).join("")}</details>`;
}

export function mountImport(opts: {
  box: HTMLElement;
  button: HTMLElement;
  fleetButton?: HTMLElement;
  input: HTMLInputElement;
  post: (path: string, body: Record<string, unknown>) => Promise<Reply>;
  name: () => string;
  saved: (body: Record<string, unknown>, message: string) => void;
}) {
  let state: ImportState | null = null;
  let kind: ImportKind = "base";
  const paint = () => {
    const top = opts.box.querySelector(".impbox")?.scrollTop || 0;
    opts.box.innerHTML = state ? importHTML(state) : "";
    const inner = opts.box.querySelector(".impbox");
    if (inner) inner.scrollTop = top;
  };
  const fail = (msg: string) => {
    state = null;
    opts.box.innerHTML = `<div class="ederr">${esc(msg)}</div>`;
  };

  async function save() {
    const s = state;
    if (!s || s.busy) return;
    const name = opts.name();
    if (!name) {
      s.error = "Type your name before the first save.";
      return paint();
    }
    if (s.conflicts.length) settleConflicts(s);
    const picks = importPicks(s);
    if (!picks.length) {
      state = null;
      opts.box.innerHTML = `<div class="ednote">Kept theirs. Nothing was saved.</div>`;
      return;
    }
    s.busy = true;
    s.error = "";
    paint();
    const reply = await opts.post("/api/roster/import", { kind: s.kind, name, src: s.plan.src, picks });
    s.busy = false;
    if (reply.status === 409 && reply.body.importConflict) {
      s.conflicts = reply.body.conflicts as ImportConflict[];
      s.choice = new Map();
      return paint();
    }
    if (reply.status !== 200 || reply.body.ok !== true) {
      s.error = "Not saved. " + String(reply.body.error || "The server did not save it.");
      return paint();
    }
    state = null;
    paint();
    opts.saved(reply.body, "Saved for everyone.");
  }

  opts.button.onclick = () => { kind = "base"; opts.input.click(); };
  if (opts.fleetButton) opts.fleetButton.onclick = () => { kind = "fleet"; opts.input.click(); };
  opts.input.onchange = async () => {
    const chosen = opts.input.files?.[0];
    opts.input.value = "";
    if (!chosen) return;
    const k = kind;
    if (chosen.size > IMPORT_MAX_BYTES) return fail("That file is over 1 MB.");
    const parsed = parseImport(await chosen.text(), k);
    if (!parsed.file) return fail(parsed.error);
    opts.box.innerHTML = `<div class="ednote">Checking the file...</div>`;
    const reply = await opts.post("/api/roster/import-preview", { kind: k, file: parsed.file });
    if (reply.status !== 200 || !reply.body.plan) return fail(String(reply.body.error || "The file could not be checked."));
    state = startImport(parsed.file, reply.body.plan as ImportPlan, k);
    paint();
  };
  opts.box.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement;
    if (!state) return;
    if (el.dataset.imp != null) {
      const i = Number(el.dataset.imp);
      if (el.checked) state.checked.add(i);
      else state.checked.delete(i);
      paint();
    } else if (el.dataset.impfar != null) {
      const i = Number(el.dataset.impfar);
      for (const set of [state.farOk, state.checked]) {
        if (el.checked) set.add(i);
        else set.delete(i);
      }
      paint();
    }
  });
  opts.box.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest("button");
    if (!el || !state) return;
    if (el.id === "impCancel") {
      state = null;
      paint();
    } else if (el.id === "impGo") void save();
    else if (el.id === "impAll") {
      for (const r of state.plan.changed) state.checked.add(r.index);
      paint();
    } else if (el.dataset.imptheirs != null) {
      state.choice.set(el.dataset.imptheirs, false);
      paint();
    } else if (el.dataset.impmine != null) {
      state.choice.set(el.dataset.impmine, true);
      paint();
    }
  });
}
