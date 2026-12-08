// KALONJI TV — discussion privée entre un visiteur et l'admin (côté visiteur).
// Le visiteur reçoit une clé secrète quand il envoie le formulaire « Nous écrire » ;
// son navigateur la garde et ne voit que SA discussion. L'admin voit tout dans l'espace admin.
// Déploiement : supabase functions deploy chat --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://guykalonji01-dotcom.github.io,https://dmulunda.github.io,https://kalonjitv.com,https://www.kalonjitv.com").split(",").map((s) => s.trim());

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Vary": "Origin",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405, origin);
  if (origin && !ALLOWED.includes(origin)) return json({ error: "Origine non autorisée" }, 403, origin);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Requête invalide" }, 400, origin); }
  const t = typeof b.t === "string" ? b.t : "";
  if (!/^[\w-]{40,64}$/.test(t)) return json({ error: "Discussion introuvable" }, 404, origin);

  const { data: m } = await db.from("messages")
    .select("id, created_at, name, kind, message, visitor_seen_at")
    .eq("thread_hash", await sha256(t)).maybeSingle();
  if (!m) return json({ error: "Discussion introuvable" }, 404, origin);

  if (b.action === "send") {
    const body = typeof b.body === "string" ? b.body.trim().slice(0, 5000) : "";
    if (!body) return json({ error: "Message vide" }, 400, origin);
    // limite : 10 messages par 10 minutes dans une discussion
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count } = await db.from("chat_replies").select("id", { count: "exact", head: true })
      .eq("message_id", m.id).eq("sender", "visitor").gte("created_at", since);
    if ((count ?? 0) >= 10) return json({ error: "Trop de messages. Réessayez dans quelques minutes." }, 429, origin);
    const { error } = await db.from("chat_replies").insert({ message_id: m.id, sender: "visitor", body });
    if (error) { console.error(error); return json({ error: "Envoi impossible pour le moment." }, 500, origin); }
    const now = new Date().toISOString();
    // nouveau message pour l'admin : la discussion repasse en « non lu » et sort des archives
    await db.from("messages").update({ last_at: now, is_read: false, archived: false, visitor_seen_at: now }).eq("id", m.id);
  }

  const { data: replies, error } = await db.from("chat_replies").select("created_at, sender, body")
    .eq("message_id", m.id).order("created_at", { ascending: true }).limit(500);
  if (error) return json({ error: "Chargement impossible." }, 500, origin);
  const unread = (replies ?? []).filter((r) => r.sender === "admin" && Date.parse(r.created_at) > Date.parse(m.visitor_seen_at)).length;
  if (b.seen === true && unread) await db.from("messages").update({ visitor_seen_at: new Date().toISOString() }).eq("id", m.id);

  return json({
    first: { created_at: m.created_at, name: m.name, kind: m.kind, body: m.message },
    replies, unread: b.seen === true ? 0 : unread,
  }, 200, origin);
});
