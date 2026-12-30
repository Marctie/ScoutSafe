/**
 * Prova e pubblica ScoutSafe su Cloudflare:  node cloud/scripts/pubblica.mjs [--prova]
 * --prova: fa tutto tranne la pubblicazione.
 * Lavora su una copia fuori da OneDrive (%LOCALAPPDATA%\scoutsafe\costruzione, rifatta ogni volta: non modificarla a mano):
 * dentro OneDrive installazione e compilazione sono lentissime. Se cloud/node_modules c'e' gia', lavora sul posto.
 */
import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const base = join(process.env.LOCALAPPDATA, "scoutsafe"), sorgente = resolve(import.meta.dirname, "../..");
const copia = existsSync(join(sorgente, "cloud", "node_modules")) ? sorgente : join(base, "costruzione");
const fai = (cmd, cwd) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, CLOUDFLARE_AUTH_USE_KEYRING: "true" } });

if (sorgente !== copia) {
  const r = spawnSync("robocopy", [sorgente, copia, "/MIR", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/R:3", "/W:2",
    "/XD", "node_modules", ".git", ".angular", ".cloudflare", "android", "dist", join(copia, "cloud", "public"), join(sorgente, "cloud", "public"), "/XF", ".installato", ".dev.vars"], { stdio: "inherit" });
  if (r.status >= 8) throw new Error("Copia non riuscita");
}
for (const d of [copia, join(copia, "cloud")]) {
  const h = createHash("sha256").update(readFileSync(join(d, "package-lock.json"))).digest("hex"), segno = join(d, "node_modules", ".installato");
  if (d.startsWith(sorgente) && sorgente === copia && existsSync(join(d, "node_modules"))) continue;
  if (existsSync(segno) && readFileSync(segno, "utf8") === h) continue;
  fai("npm ci --no-audit --no-fund", d);
  writeFileSync(segno, h);
}
const cloud = join(copia, "cloud");
fai("node scripts/monta.mjs", cloud);
fai("npx tsc --noEmit", cloud);
fai("npx vitest run", cloud);
if (process.argv.includes("--prova")) { console.log("Tutto a posto. Non ho pubblicato niente."); process.exit(0); }

// Chiavi delle notifiche: si creano una volta sola. Se cambiassero, tutti dovrebbero riattivare le notifiche.
// Stanno fuori da OneDrive e da git, cifrate da Windows per questo utente.
const file = join(base, "vapid.dpapi");
const ps = (script, input) => {
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { input, encoding: "utf8" });
  if (r.status !== 0 || !r.stdout.trim()) throw new Error("Chiavi delle notifiche non leggibili: " + r.stderr);
  return r.stdout.trim();
};
if (!existsSync(file)) {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const chiavi = JSON.stringify({ VAPID_PUBBLICA: Buffer.from(await crypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), VAPID_PRIVATA: (await crypto.subtle.exportKey("jwk", k.privateKey)).d });
  mkdirSync(base, { recursive: true });
  writeFileSync(file, ps("$t=[Console]::In.ReadToEnd().Trim(); ConvertFrom-SecureString (ConvertTo-SecureString $t -AsPlainText -Force)", chiavi));
}
const chiavi = ps("$s=ConvertTo-SecureString ([Console]::In.ReadToEnd().Trim()); [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))", readFileSync(file, "utf8"));
JSON.parse(chiavi);
const temp = mkdtempSync(join(tmpdir(), "scoutsafe-"));
try {
  writeFileSync(join(temp, "s.json"), chiavi);
  fai(`npx cf deploy --secrets-file "${join(temp, "s.json")}"`, cloud);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
