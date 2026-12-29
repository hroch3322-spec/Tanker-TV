import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function finalCopies(dockerfile) {
  const lines = dockerfile.split("\n");
  let lastFrom = 0;
  lines.forEach((line, index) => {
    if (/^\s*FROM\s+/i.test(line)) lastFrom = index;
  });
  const copies = [];
  for (const line of lines.slice(lastFrom + 1)) {
    const match = line.match(/^\s*COPY\s+(?:--from=\S+\s+)?(\S+)\s+(\S+)\s*$/i);
    if (!match) continue;
    const dest = match[2].replace(/^\.\//, "").replace(/\/$/, "");
    copies.push(dest === "." ? "" : dest);
  }
  return copies;
}

function covered(file, copies) {
  return copies.some((dest) => dest === "" || file === dest || file.startsWith(dest + "/"));
}

function localImports(file) {
  const text = readFileSync(file, "utf8");
  const found = [];
  const pattern = /(?:import|export)\s+(?:[^'"\n]*?\s+from\s+)?["'](\.[^"']+)["']/g;
  let match;
  while ((match = pattern.exec(text))) found.push(match[1]);
  return found;
}

function resolveImport(fromFile, spec) {
  const base = join(dirname(fromFile), spec);
  const candidates = [base, base + ".mjs", base + ".js", base + ".json"];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

describe("docker final stage", () => {
  it("copies every local file imported from the server", () => {
    const copies = finalCopies(readFileSync(join(ROOT, "Dockerfile"), "utf8"));
    const start = join(ROOT, "server/index.mjs");
    const seen = new Set();
    const missing = [];
    const queue = [start];
    while (queue.length) {
      const file = queue.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      const rel = relative(ROOT, file).replaceAll("\\", "/");
      if (!covered(rel, copies)) missing.push(rel);
      for (const spec of localImports(file)) {
        const resolved = resolveImport(file, spec);
        expect(resolved, spec + " from " + rel).toBeTruthy();
        if (resolved) queue.push(resolved);
      }
    }
    expect(missing).toEqual([]);
    expect([...seen].some((file) => file.endsWith("src/lib/tz-shared.mjs"))).toBe(true);
    expect([...seen].some((file) => file.endsWith("src/lib/roster-rules.mjs"))).toBe(true);
  });
});
