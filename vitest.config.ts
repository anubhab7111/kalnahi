import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // As in Next.js, so that tests can render a component.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
