import { fileURLToPath, URL } from "node:url";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  ssr: {
    // Candidate evaluation and OpenShell runtime execution run in-process
    // inside Control so there is no separate runner service hop.
    noExternal: ["@tali/expert-agent-runtime", "@tali/runner"],
    external: ["node-pty"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "#server": fileURLToPath(new URL("./server", import.meta.url)),
    },
  },
  plugins: [
    nitro({
      serverDir: "server",
      // Colocated tests must never be registered as routes or middleware.
      ignore: ["**/*.test.ts"],
      features: { websocket: true },
    }),
    tailwindcss(),
    tanstackStart(),
    react(),
  ],
});
