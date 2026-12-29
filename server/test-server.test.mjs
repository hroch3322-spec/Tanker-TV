import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { freePort, startTestServer } from "./test-server.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

describe("test server ports", () => {
  it("tries a new port when the first one is taken", async () => {
    const blocker = createServer();
    await new Promise((resolve) => blocker.listen(0, "0.0.0.0", resolve));
    const taken = blocker.address().port;
    const asked = [];
    const { child, port } = await startTestServer(
      {
        cwd: ROOT,
        env: {
          ...process.env,
          ATV_PROD: "1",
          ATV_RECORDER: "0",
          ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
          ATV_DATA_DIR: mkdtempSync(join(tmpdir(), "atv-port-")),
        },
      },
      {
        pickPort: async () => {
          const next = asked.length ? await freePort() : taken;
          asked.push(next);
          return next;
        },
      },
    );
    try {
      expect(asked[0]).toBe(taken);
      expect(asked.length).toBeGreaterThan(1);
      expect(port).not.toBe(taken);
      expect((await fetch(`http://127.0.0.1:${port}/api/health`)).ok).toBe(true);
    } finally {
      if (child.exitCode == null) {
        child.kill("SIGTERM");
        await new Promise((resolve) => child.once("exit", resolve));
      }
      blocker.close();
    }
  });
});
