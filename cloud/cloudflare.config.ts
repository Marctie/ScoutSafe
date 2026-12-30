import { bindings, defineConfig, exports } from "cf/config";
import * as scoutsafe from "./src/index.ts" with { type: "cf-worker" };

const name = "scoutsafe";

/** Un solo Worker: pagina di presentazione (/), app (/app/) e servizi (/api/). */
export default defineConfig(() => ({
  worker: {
    name,
    compatibilityDate: "2026-12-01",
    workersDev: true,
    previewUrls: false,
    observability: { enabled: true },
    entrypoint: scoutsafe,
    assets: { htmlHandling: "auto-trailing-slash", notFoundHandling: "404-page", runWorkerFirst: ["/api/*"] },
    env: {
      REGISTRO: bindings.durableObject({ worker: name, exportName: "Registro" }),
      USCITE: bindings.durableObject({ worker: name, exportName: "UscitaDO" }),
      VAPID_PRIVATA: bindings.secret(), // firma delle notifiche push
      VAPID_PUBBLICA: bindings.secret(),
    },
    exports: {
      Telemetria: exports.worker(), // ingresso interno per il bot Telegram: non e' raggiungibile da Internet
      Registro: exports.durableObject({ storage: "sqlite" }),
      UscitaDO: exports.durableObject({ storage: "sqlite" }),
    },
  },
}));
