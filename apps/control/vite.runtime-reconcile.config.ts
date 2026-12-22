import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: { "#server": fileURLToPath(new URL("./server", import.meta.url)) },
  },
  build: {
    emptyOutDir: false,
    outDir: ".output/tools",
    rollupOptions: {
      output: {
        entryFileNames: "project-runtime-reconcile.mjs",
      },
    },
    ssr: "server/domains/tools/project-runtime-reconcile.ts",
    target: "node22",
  },
  ssr: {
    noExternal: ["@tali/contracts"],
  },
});
