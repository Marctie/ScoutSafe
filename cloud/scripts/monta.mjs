// Manuale -> HTML, app Angular -> cloud/public/app, pagina di presentazione -> cloud/public.
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";

const cloud = join(import.meta.dirname, ".."), app = join(cloud, "..");
const manuale = marked.parse(readFileSync(join(app, "docs/MANUALE-UTENTE.md"), "utf8")).replaceAll("<table>", '<div class="tabella"><table>').replaceAll("</table>", "</table></div>");
writeFileSync(join(app, "src/assets/manuale-utente.html"), `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Manuale · ScoutSafe</title><link rel="stylesheet" href="documento.css"/></head>
<body><main>
${manuale}</main></body></html>
`);
const esci = join(app, "dist/web");
execSync(`npx ng build --configuration production --base-href /app/ --output-path "${esci}"`, { cwd: app, stdio: ["ignore", "inherit", "inherit"] });
const pub = join(cloud, "public"); // sempre rigenerata: non contiene nulla di scritto a mano
rmSync(pub, { recursive: true, force: true });
mkdirSync(pub, { recursive: true });
cpSync(join(cloud, "sito"), pub, { recursive: true });
cpSync(esci, join(pub, "app"), { recursive: true });

// Difetto del service worker di Angular (20.3): la pulizia dopo l'avvio cancella anche la memoria della versione che si sta ancora
// scaricando, e quella versione risulta poi installata ma vuota. Con rete lenta l'app non si riaprirebbe senza rete. Prova: e2e/7-aggiornamento.
const sw = join(pub, "app/ngsw-worker.js");
let codice = readFileSync(sw, "utf8");
for (const [prima, dopo] of [
  ["async setupUpdate(manifest, hash) {\n      try {", "async setupUpdate(manifest, hash) {\n      this.installazioni = (this.installazioni ?? 0) + 1;\n      try {"],
  ["await this.notifyClientsAboutVersionInstallationFailed(manifest, hash, e);\n        throw e;\n      }", "await this.notifyClientsAboutVersionInstallationFailed(manifest, hash, e);\n        throw e;\n      } finally {\n        this.installazioni--;\n      }"],
  ["const usedCaches = new Set(await this.getCacheNames());", "const usedCaches = new Set(await this.getCacheNames());\n        if (this.installazioni) return;"],
]) {
  if (codice.split(prima).length !== 2) throw new Error("ngsw-worker.js e' cambiato: ricontrollare la correzione in monta.mjs (" + prima.slice(0, 40) + ")");
  codice = codice.replace(prima, dopo);
}
writeFileSync(sw, codice);
