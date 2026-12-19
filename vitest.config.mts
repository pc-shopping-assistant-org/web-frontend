import {fileURLToPath} from "node:url";
import path from "node:path";

import react from "@vitejs/plugin-react";
import {configDefaults, defineConfig} from "vitest/config";

const configDirectory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {alias: {"@": path.resolve(configDirectory, "./src")}},
  test: {
    environment: "jsdom",
    exclude: [...configDefaults.exclude, "e2e/**"],
    setupFiles: ["./src/test/setup.ts"],
    server: {deps: {inline: ["next-intl"]}},
  },
});
