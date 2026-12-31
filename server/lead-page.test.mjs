import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };
import bases from "../src/data/bases.json" with { type: "json" };
import { createRosterStore } from "./roster-store.mjs";
import { countLead, defaultOrg, leadShown } from "../src/lib/leadPage.mjs";

function store() {
  return createRosterStore({ dataDir: mkdtempSync(join(tmpdir(), "atv-lead-")), fleet, bases, nowMs: () => Date.parse("2026-12-30T20:00:00Z") });
}

describe("lead page", () => {
  it("defaults the organization from the number letter", () => {
    expect(defaultOrg("L-12")).toBe("fs");
    expect(defaultOrg("K-3")).toBe("blm");
    expect(defaultOrg("C-7")).toBe("cal");
    expect(defaultOrg("A-4")).toBe("ak");
  });

  it("counts a qualified pilot alone as a Leadplane", async () => {
    const roster = store();
    const live = roster.snapshot().fleet.find((row) => row.id === "L-12");
    await roster.save({ kind: "fleet", key: "L-12", version: 0, name: "Z", record: live, q: { lead: true } });
    const saved = await roster.saveLead({ key: "L-12", version: 0, name: "Z", day: "2026-12-30", first: "Z", last: "Y", org: "fs", crew: { setup: 1, seats: { left: { id: "L-12" } } } });
    expect(saved.status).toBe(200);
    const row = roster.snapshot({ day: "2026-12-30" }).fleet.find((item) => item.id === "L-12");
    expect(row.leadRole).toBe("leadplane");
    expect(row.leadShow).toBe("Lead 1-2");
  });

  it("does not count a trainee alone", () => {
    const counted = countLead({ setup: 1, seats: { left: { id: "L-12" } } }, { "L-12": { q: { training: true } } });
    expect(counted.role).toBe("");
  });

  it("saves only the days that changed and refuses a phone field", async () => {
    const roster = store();
    const saved = await roster.saveLeadDays({ key: "L-12", name: "Z", day: "2026-12-30", days: [{ day: "2026-12-30", status: "do", version: 0 }, { day: "2026-12-31", status: "do", version: 0 }] });
    expect(saved.status).toBe(200);
    expect(roster.snapshot({ day: "2026-12-30" }).fleet.find((row) => row.id === "L-12").ms).toBe("do");
    const refused = await roster.saveLead({ key: "L-15", version: 0, name: "Z", phone: "555", first: "Z", last: "Z" });
    expect(refused.status).toBe(400);
  });

  it("shows Bravo for a Forest Service ASM setup", () => {
    expect(leadShown({ id: "L-12", k: "lead", leadRole: "asm", leadOrg: { org: "fs" } })).toBe("Bravo 1-2");
  });
});
