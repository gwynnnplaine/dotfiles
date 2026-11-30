import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "agent/extensions/*/test/**/*.test.ts", "agent/extensions/*/generate/**/*.test.ts"]
  }
})
