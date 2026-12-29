import { defineConfig } from "vitest/config";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 43147,
    allowedHosts: true,
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/local-settings.json",
        "**/server/local-settings.json",
      ],
    },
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
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
