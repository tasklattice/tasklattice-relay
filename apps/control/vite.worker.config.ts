import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: { "#server": fileURLToPath(new URL("./server", import.meta.url)) },
  },
  build: {
    emptyOutDir: false,
    outDir: ".output/workers",
    rollupOptions: {
      external: ["node-pty"],
      output: {
        entryFileNames: "control-worker.mjs",
      },
    },
    ssr: "server/domains/workers/control-worker.ts",
    target: "node22",
  },
  ssr: {
    noExternal: ["@tali/contracts", "@tali/runner"],
  },
});
