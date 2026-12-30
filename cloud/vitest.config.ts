import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Chiavi VAPID usate solo nei test.
export default defineConfig({
  plugins: [cloudflareTest({
    main: "./src/index.ts",
    miniflare: {
      compatibilityDate: "2026-12-01",
      durableObjects: { REGISTRO: { className: "Registro", useSQLite: true }, USCITE: { className: "UscitaDO", useSQLite: true } },
      bindings: { VAPID_PUBBLICA: "BLA6-ehU-G3Z4WONAgDNqgROrK8IiG6hMggQEKDystPLRwiuIKmVcYGrSF4QYeBUHWY780MdqbH1UDFo1Ixy4A8", VAPID_PRIVATA: "oUgiA3MvWvteLUlSyJeQW2hOO_gOZYZh6hCfAGTQLl4" },
    },
  })],
  test: { testTimeout: 20_000, include: ["test/*.test.ts"] },
});
