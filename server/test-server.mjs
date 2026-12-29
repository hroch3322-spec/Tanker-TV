/** Starts server/index.mjs for tests on a port the system hands out. */
import { spawn } from "node:child_process";
import { createServer } from "node:net";

export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function launch(options, port, waitMs) {
  const child = spawn(process.execPath, ["server/index.mjs"], {
    ...options,
    env: { ...(options.env || process.env), PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.outputText = "";
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ child, port, ...result });
    };
    const timer = setTimeout(() => finish({ ready: false }), waitMs);
    child.stdout.on("data", (chunk) => {
      if (options.keepOutput) child.outputText += chunk;
      if (done) return;
      out += chunk;
      if (out.includes("ATV listening on")) finish({ ready: true });
    });
    child.stderr.on("data", (chunk) => {
      if (options.keepOutput) child.outputText += chunk;
      if (!done) err += chunk;
    });
    child.once("error", () => finish({ ready: false }));
    child.once("close", () => finish({ ready: false, taken: err.includes("EADDRINUSE") }));
  });
}

/**
 * Ask the system for a free port and start the server there. If another
 * process took that port first, try again on a new one. Any other failure
 * returns the child so the caller's own start check reports it.
 */
export async function startTestServer(options, { pickPort = freePort, tries = 5, waitMs = 15000 } = {}) {
  const { keepOutput = false, ...spawnOptions } = options;
  let started;
  for (let i = 0; i < tries; i++) {
    started = await launch({ ...spawnOptions, keepOutput }, await pickPort(), waitMs);
    if (!started.taken) break;
  }
  return { child: started.child, port: started.port };
}
