import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const previewDir = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(previewDir, "../../..");

export default defineConfig({
  root: previewDir,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(repositoryRoot, "src/ui"),
    },
  },
  server: {
    port: 5174,
    fs: {
      allow: [repositoryRoot],
    },
  },
  build: {
    outDir: path.resolve(repositoryRoot, "dist/design-preview"),
    emptyOutDir: true,
  },
});
