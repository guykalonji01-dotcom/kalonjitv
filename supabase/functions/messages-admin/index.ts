// KALONJI TV — lecture et gestion des messages depuis l'espace admin.
// L'accès est vérifié avec la clé GitHub de l'admin : elle doit pouvoir
// modifier le dépôt du site (GITHUB_REPO). Aucune autre connexion à créer.
// Déploiement : supabase functions deploy messages-admin --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const REPO = Deno.env.get("GITHUB_REPO") ?? "guykalonji01-dotcom/kalonjitv";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://guykalonji01-dotcom.github.io,https://dmulunda.github.io,https://kalonjitv.com,https://www.kalonjitv.com").split(",").map((s) => s.trim());

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Vary": "Origin",
  };
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

// garde en mémoire quelques minutes les clés déjà vérifiées
const okTokens = new Map<string, number>();
async function isAdmin(token: string) {
  const until = okTokens.get(token);
  if (until && until > Date.now()) return true;
  const r = await fetch(`https://api.github.com/repos/${REPO}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "kalonjitv-admin" },
  });
  if (!r.ok) return false;
  const repo = await r.json();
  const ok = !!repo?.permissions?.push;
  if (ok) okTokens.set(token, Date.now() + 5 * 60 * 1000);
  return ok;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405, origin);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !(await isAdmin(token))) return json({ error: "Accès refusé" }, 401, origin);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Requête invalide" }, 400, origin); }
  const id = typeof b.id === "string" ? b.id : null;

  switch (b.action) {
    case "list": {
      const view = String(b.view ?? "inbox");
      let q = db.from("messages").select("id, created_at, last_at, name, email, phone, kind, message, is_read, archived, thread_hash, chat_replies(count)")
        .order("last_at", { ascending: false }).limit(200);
      q = view === "archived" ? q.eq("archived", true) : q.eq("archived", false);
      if (view === "unread") q = q.eq("is_read", false);
      const { data, error } = await q;
      if (error) return json({ error: error.message }, 500, origin);
      const { count: unread } = await db.from("messages").select("id", { count: "exact", head: true })
        .eq("archived", false).eq("is_read", false);
      const { count: total } = await db.from("messages").select("id", { count: "exact", head: true });
      const messages = (data ?? []).map(({ thread_hash, chat_replies, ...m }: Record<string, unknown>) => ({
        ...m, chat: !!thread_hash, replies: (chat_replies as { count: number }[] | null)?.[0]?.count ?? 0,
      }));
      return json({ messages, unread: unread ?? 0, total: total ?? 0 }, 200, origin);
    }
    case "thread": {
      if (!id) return json({ error: "id manquant" }, 400, origin);
      const { data, error } = await db.from("chat_replies").select("id, created_at, sender, body")
        .eq("message_id", id).order("created_at", { ascending: true }).limit(500);
      if (error) return json({ error: error.message }, 500, origin);
      const { data: m } = await db.from("messages").select("visitor_seen_at").eq("id", id).maybeSingle();
      return json({ replies: data, visitor_seen_at: m?.visitor_seen_at ?? null }, 200, origin);
    }
    case "reply": {
      const body = typeof b.body === "string" ? b.body.trim().slice(0, 5000) : "";
      if (!id || !body) return json({ error: "Message vide" }, 400, origin);
      const { error } = await db.from("chat_replies").insert({ message_id: id, sender: "admin", body });
      if (error) return json({ error: error.message }, 500, origin);
      await db.from("messages").update({ last_at: new Date().toISOString(), is_read: true }).eq("id", id);
      return json({ ok: true }, 200, origin);
    }
    case "update": {
      if (!id) return json({ error: "id manquant" }, 400, origin);
      const patch: Record<string, boolean> = {};
      if (typeof b.is_read === "boolean") patch.is_read = b.is_read;
      if (typeof b.archived === "boolean") patch.archived = b.archived;
      const { error } = await db.from("messages").update(patch).eq("id", id);
      return error ? json({ error: error.message }, 500, origin) : json({ ok: true }, 200, origin);
    }
    case "delete": {
      if (!id) return json({ error: "id manquant" }, 400, origin);
      const { error } = await db.from("messages").delete().eq("id", id);
      return error ? json({ error: error.message }, 500, origin) : json({ ok: true }, 200, origin);
    }
    default:
      return json({ error: "Action inconnue" }, 400, origin);
  }
});
