import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const ocrFile = "ocr/por-v1/por.traineddata";
const language = () =>
  gunzipSync(
    readFileSync(
      "node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz",
    ),
  );
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "nia-portuguese",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: ocrFile, source: language() });
      },
      configureServer(server) {
        server.middlewares.use("/" + ocrFile, (_request, response) => {
          response.setHeader("Content-Type", "application/octet-stream");
          response.end(language());
        });
      },
    },
  ],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    pool: "vmThreads",
    maxWorkers: 2,
    testTimeout: 10000,
  },
});
