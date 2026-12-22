import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: { "#server": fileURLToPath(new URL("./server", import.meta.url)) },
  },
  build: {
    emptyOutDir: false,
    outDir: ".output/hindsight-router",
    rollupOptions: {
      output: { entryFileNames: "hindsight-router.mjs" },
    },
    ssr: "server/domains/hindsight-router/hindsight-router-server.ts",
    target: "node22",
  },
});
