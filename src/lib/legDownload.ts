import { esc } from "./html";
import { buildBlob, deliver, heightsMissing, savedNote, saveFile, type SavedFile } from "./legFile";

type Ext = "kml" | "csv";
type Job = { key: string; label: string; load: () => Promise<{ file: SavedFile; fireChecking: boolean }> };
type State = { job: Job; step: "menu" | "busy" | "warn" | "ready" | "saved" | "error"; ext?: Ext; file?: SavedFile; blob?: File; note?: string };

/** One download control at a time. Its state outlives redraws of the panel it sits in. */
export function createDownloader() {
  let s: State | null = null;
  const jobs = new Map<string, Job>();

  const inner = (job: Job) => {
    const mine = s && s.job.key === job.key ? s : null;
    const busy = s?.step === "busy";
    const btn = `<button type="button" class="dlbtn" data-dl="open"${busy ? " disabled" : ""} aria-expanded="${!!mine}">${busy && mine ? "Preparing..." : esc(job.label)}</button>`;
    if (!mine || mine.step === "busy") return btn;
    const cancel = `<button type="button" data-dl="cancel">Cancel</button>`;
    if (mine.step === "menu") return `${btn}<div class="dlmenu"><button type="button" data-dl="kml">Map file (KML)</button><button type="button" data-dl="csv">Spreadsheet (CSV)</button></div>`;
    if (mine.step === "saved") return `${btn}<div class="dlmenu" role="status"><span>${esc(mine.note || "")}</span></div>`;
    const act = mine.step === "warn" ? `<button type="button" data-dl="go">Download anyway</button>` : mine.step === "ready" ? `<button type="button" data-dl="go">Share file</button><button type="button" data-dl="save">Save to this phone</button>` : "";
    return `${btn}<div class="dlmenu" role="status"><span>${esc(mine.note || "")}</span>${act}${cancel}</div>`;
  };
  const paint = () => document.querySelectorAll<HTMLElement>("[data-dlkey]").forEach((el) => {
    const job = jobs.get(el.dataset.dlkey!);
    if (job) el.innerHTML = inner(job);
  });
  const set = (next: State | null) => { s = next; paint(); };

  async function hand(job: Job, file: SavedFile, ext: Ext, how: "first" | "retry" | "save" = "first") {
    try {
      const blob = s?.blob || buildBlob(file, ext);
      set({ job, step: "busy" });
      const r = how === "save" ? saveFile(blob) : await deliver(blob, how === "retry");
      const note = r === "saved" ? savedNote(blob) : "";
      if (r === "again") set({ job, step: "ready", file, ext, blob, note: "Your file is ready." });
      else if (note) {
        const shown: State = { job, step: "saved", note };
        set(shown);
        setTimeout(() => { if (s === shown) set(null); }, 8000);
      } else set(null);
    } catch {
      set({ job, step: "error", note: "The file couldn't be made." });
    }
  }

  async function prepare(job: Job, ext: Ext) {
    set({ job, step: "busy" });
    try {
      const { file, fireChecking } = await job.load();
      const notes = [];
      if (heightsMissing(file)) notes.push('Some heights aren\'t ready. Those points will say "height unknown".');
      if (fireChecking) notes.push("The fire check isn't finished, so the file won't include it.");
      if (notes.length) set({ job, step: "warn", file, ext, note: notes.join(" ") });
      else await hand(job, file, ext);
    } catch (e) {
      set({ job, step: "error", note: (e as Error).message || "The track couldn't be loaded." });
    }
  }

  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-dl]");
    const job = b && jobs.get(b.closest<HTMLElement>("[data-dlkey]")?.dataset.dlkey || "");
    if (!b || !job || s?.step === "busy") return;
    const act = b.dataset.dl;
    if (act === "open") set(s?.job.key === job.key && s.step !== "saved" ? null : { job, step: "menu" });
    else if (act === "cancel") set(null);
    else if (act === "go" && s?.file && s.ext) void hand(s.job, s.file, s.ext, s.step === "ready" ? "retry" : "first");
    else if (act === "save" && s?.file && s.ext) void hand(s.job, s.file, s.ext, "save");
    else if (act === "kml" || act === "csv") void prepare(job, act);
  });

  return {
    html(job: Job) {
      jobs.set(job.key, job);
      return `<div class="dl" data-dlkey="${esc(job.key)}">${inner(job)}</div>`;
    },
  };
}
