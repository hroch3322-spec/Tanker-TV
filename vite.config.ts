import { defineConfig } from "vitest/config";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 43147,
    allowedHosts: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 43147,
  },
  build: {
    sourcemap: true,
  },
  test: {
    environment: "node",
  },
});
