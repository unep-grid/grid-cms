import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The site whose templates power the live preview (unepgrid.static later).
const site = resolve(
  process.env.GRIDCMS_SITE ??
    resolve(import.meta.dirname, "../../examples/site"),
);
const api = `http://localhost:${process.env.PORT ?? "8787"}`;
const escaped = site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default defineConfig({
  // Site templates are Preact (pragma in each file), not React.
  plugins: [react({ exclude: [new RegExp(escaped)] }), tailwindcss()],
  resolve: {
    alias: { "@site": site, "@": resolve(import.meta.dirname, "src") },
  },
  server: {
    port: Number(process.env.CMS_PORT ?? 5280),
    strictPort: true,
    // `^/media/` (files), not `/media` (the editor's own media page).
    proxy: Object.fromEntries(
      ["/api", "/auth", "^/media/", "/mock-gitlab", "/health"].map((path) => [
        path,
        api,
      ]),
    ),
  },
  build: { outDir: "dist", sourcemap: true },
});
