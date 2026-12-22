import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: { "#server": fileURLToPath(new URL("./server", import.meta.url)) },
  },
  build: {
    emptyOutDir: false,
    outDir: ".output/runtime-bridge",
    rollupOptions: {
      output: { entryFileNames: "project-runtime-bridge.mjs" },
    },
    ssr: "server/domains/runtime-bridge/project-runtime-bridge-server.ts",
    target: "node22",
  },
  ssr: { noExternal: ["@tali/contracts"] },
});
