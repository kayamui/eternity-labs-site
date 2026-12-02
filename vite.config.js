import { defineConfig } from "vite";
import { readdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Every generated language page (tools/i18n.mjs) is a build entry.
const pages = { main: resolve(__dirname, "index.html") };
for (const d of readdirSync(__dirname, { withFileTypes: true })) {
  if (d.isDirectory() && /^[a-z]{2}$/.test(d.name) && existsSync(resolve(__dirname, d.name, "index.html"))) {
    pages[d.name] = resolve(__dirname, d.name, "index.html");
  }
}

export default defineConfig({ build: { rollupOptions: { input: pages } } });
