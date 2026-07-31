import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import type { Plugin } from "vite";

// Substitutes %CSP% in index.html. The dev server needs a websocket for HMR and
// injects React Refresh as an inline script; the production policy allows
// neither, and nothing in the app makes a network request of its own.
function csp(): Plugin {
  return {
    name: "farglass-csp",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const dev = Boolean(ctx.server);
        const policy = [
          "default-src 'self'",
          `script-src 'self'${dev ? " 'unsafe-inline'" : ""}`,
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:",
          `connect-src 'self'${dev ? " ws:" : ""}`,
          "object-src 'none'",
          "frame-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join("; ");
        return html.replace("%CSP%", policy);
      },
    },
  };
}

// Three separate builds share one config. `externalizeDepsPlugin` keeps runtime
// dependencies (bonjour-service, qrcode) out of the main/preload bundles so
// their own native/optional deps resolve from node_modules at runtime.
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      lib: { entry: resolve(__dirname, "src/main/main.ts") },
      outDir: "out/main",
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      lib: { entry: resolve(__dirname, "src/preload/index.ts") },
      outDir: "out/preload",
    },
  },
  renderer: {
    root: "src/renderer",
    plugins: [react(), csp()],
    build: {
      outDir: "out/renderer",
      rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") },
    },
  },
});
