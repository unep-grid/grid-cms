import { resolve } from "node:path";
import { defineConfig } from "vite";

const here = import.meta.dirname;

// Two ES modules in dist-islands/islands/: boot.js (tiny, on every story
// page) and story.js + story.css (projversor), loaded by boot.js on demand.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: resolve(here, "../dist-islands/islands"),
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: {
        boot: resolve(here, "boot.ts"),
        story: resolve(here, "story.ts"),
        preview: resolve(here, "preview.ts"),
      },
      formats: ["es"],
      fileName: (_format, name) => `${name}.js`,
      cssFileName: "story",
    },
  },
});
