import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { lighthouse } from "./vite/lighthouse.ts";

export default defineConfig(({ mode }) =>
  mode === "background"
    ? {
        // service workers cannot load modules on demand, so this one is built apart, in a single file
        build: {
          emptyOutDir: false,
          copyPublicDir: false,
          chunkSizeWarningLimit: 5000,
          license: { fileName: "licenses/background.md" },
          rolldownOptions: {
            input: "src/background.ts",
            output: {
              entryFileNames: "background.js",
              codeSplitting: false,
              // Lighthouse sends the text of its functions to the page: only whitespace can be removed
              minify: { mangle: false, compress: false, codegen: { removeWhitespace: true } },
            },
          },
        },
        define: { global: "globalThis" },
        plugins: [lighthouse()],
      }
    : {
        base: "./",
        // inlined data: URLs would be blocked by the manifest CSP
        build: {
          assetsInlineLimit: 0,
          license: { fileName: "licenses/pages.md" },
          rolldownOptions: { input: { popup: "index.html", report: "report.html" } },
        },
        plugins: [tailwindcss()],
      },
);
