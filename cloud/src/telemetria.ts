import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "./tipi.ts";

/**
 * Coda degli eventi per il bot Telegram "Scout Safe", con le stesse chiamate che gli altri bot Track fanno a Supabase.
 * Si raggiunge solo con un collegamento interno tra Worker: da Internet questo ingresso non esiste.
 */
export class Telemetria extends WorkerEntrypoint<Env> {
  override async fetch(r: Request): Promise<Response> {
    const { pathname, searchParams: q } = new URL(r.url);
    const reg = this.env.REGISTRO.getByName("main");
    switch (`${r.method} ${pathname}`) {
      case "GET /rest/v1/app_events": {
        const righe: unknown[] = (await reg.leggi(q.get("delivered_at") === "not.is.null", Number(/^gt\.(\d+)$/.exec(q.get("id") ?? "")?.[1] ?? 0), Math.min(Number(q.get("limit")) || 100, 500))) as never;
        const totale = r.headers.get("prefer")?.includes("count=exact") ? await reg.conta() : "*";
        return Response.json(righe, { headers: { "content-range": `${righe.length ? `0-${righe.length - 1}` : "*"}/${totale}` } });
      }
      case "PATCH /rest/v1/app_events": {
        const ids = (/^in\.\(([\d,]+)\)$/.exec(q.get("id") ?? "")?.[1] ?? "").split(",").filter(Boolean).map(Number);
        for (const [k, v] of Object.entries(await r.json<Record<string, string>>())) if (k === "delivered_at" || k === "resolved_at") await reg.segna(ids, k, String(v));
        return new Response(null, { status: 204 });
      }
      case "POST /rest/v1/rpc/telemetry_users": return Response.json(await reg.utenti());
      case "POST /rest/v1/rpc/telemetry_purge": return Response.json(await reg.pulisci(Number((await r.json<{ p_days?: number }>()).p_days) || 90));
    }
    return new Response("Not found", { status: 404 });
  }
}
