import { defineConfig } from "vitest/config";

// Only the pure modules are covered: message encoding, stream header parsing
// and adb output parsing. Anything that needs a device, a socket or a DOM is
// out of scope for unit tests.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
