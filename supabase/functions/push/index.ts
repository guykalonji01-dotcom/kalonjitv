// KALONJI TV — notifications « en direct » envoyées aux téléphones et ordinateurs abonnés.
//  GET                        → clé publique (VAPID) pour s'abonner (créée automatiquement la première fois)
//  POST {action:"subscribe"}  → enregistre un abonnement      POST {action:"unsubscribe"} → le retire
//  POST {action:"broadcast"}  → envoi à tous (appel interne, clé service) ou par l'admin (clé GitHub)
//  POST {action:"count"}      → nombre d'abonnés (admin)
// Les clés VAPID sont créées et gardées dans la table push_config : elles ne quittent jamais le serveur.
// Déploiement : supabase functions deploy push --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const REPO = Deno.env.get("GITHUB_REPO") ?? "guykalonji01-dotcom/kalonjitv";
const SITE = Deno.env.get("SITE_URL") ?? "https://guykalonji01-dotcom.github.io/kalonjitv/";
const CONTACT = Deno.env.get("PUSH_CONTACT") ?? "mailto:guykalonji01@gmail.com";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://guykalonji01-dotcom.github.io,https://dmulunda.github.io,https://kalonjitv.com,https://www.kalonjitv.com").split(",").map((s) => s.trim());

const db = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE);

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Vary": "Origin",
});
const json = (body: unknown, status: number, origin: string | null, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", ...extra } });

let keys: { public_key: string; private_key: string } | null = null;
async function vapid() {
  if (keys) return keys;
  const { data } = await db.from("push_config").select("public_key, private_key").eq("id", 1).maybeSingle();
  if (data) return (keys = data);
  const k = webpush.generateVAPIDKeys();
  // si deux appels créent la clé en même temps, on garde celle qui est en base
  await db.from("push_config").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  const { data: d2 } = await db.from("push_config").select("public_key, private_key").eq("id", 1).single();
  return (keys = d2!);
}

const okTokens = new Map<string, number>();
async function isAdmin(token: string) {
  if (!token) return false;
  const until = okTokens.get(token);
  if (until && until > Date.now()) return true;
  const r = await fetch(`https://api.github.com/repos/${REPO}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "kalonjitv-admin" },
  });
  if (!r.ok) return false;
  const ok = !!(await r.json())?.permissions?.push;
  if (ok) okTokens.set(token, Date.now() + 5 * 60 * 1000);
  return ok;
}

type Msg = { title?: string; body?: string; url?: string; tag?: string };
const TEXT = {
  fr: { title: "🔴 KALONJI TV est en direct", body: "Rejoignez l'émission maintenant." },
  en: { title: "🔴 KALONJI TV is live", body: "Join the show now." },
};

async function broadcast(m: Msg) {
  const k = await vapid();
  webpush.setVapidDetails(CONTACT, k.public_key, k.private_key);
  const { data: subs } = await db.from("push_subs").select("endpoint, p256dh, auth, lang").limit(20000);
  let sent = 0, gone = 0, failed = 0;
  const dead: string[] = [], ok: string[] = [];
  const list = subs ?? [];
  for (let i = 0; i < list.length; i += 50) {
    await Promise.all(list.slice(i, i + 50).map(async (s) => {
      const t = TEXT[(s.lang as "fr" | "en")] ?? TEXT.fr;
      const payload = JSON.stringify({
        title: m.title || t.title, body: m.body || t.body, url: m.url || SITE + "#direct", tag: m.tag || "ktv-live",
      });
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
          { TTL: 3 * 3600, urgency: "high" });
        sent++; ok.push(s.endpoint);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { gone++; dead.push(s.endpoint); }
        else { failed++; console.error("push", code, (e as Error).message); }
      }
    }));
  }
  if (dead.length) await db.from("push_subs").delete().in("endpoint", dead);
  if (ok.length) await db.from("push_subs").update({ last_ok: new Date().toISOString() }).in("endpoint", ok.slice(0, 1000));
  return { total: list.length, sent, gone, failed };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  try {
    if (req.method === "GET") {
      const k = await vapid();
      return json({ key: k.public_key }, 200, origin, { "Cache-Control": "public, max-age=3600" });
    }
    if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405, origin);
    let b: Record<string, unknown>;
    try { b = await req.json(); } catch { return json({ error: "Requête invalide" }, 400, origin); }
    const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();

    if (b.action === "subscribe" || b.action === "unsubscribe") {
      if (origin && !ALLOWED.includes(origin)) return json({ error: "Origine non autorisée" }, 403, origin);
      const s = (b.subscription ?? {}) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      const endpoint = typeof s.endpoint === "string" ? s.endpoint : typeof b.endpoint === "string" ? b.endpoint : "";
      if (!/^https:\/\/[\w.-]+\//.test(endpoint) || endpoint.length > 1000) return json({ error: "Abonnement invalide" }, 400, origin);
      if (b.action === "unsubscribe") {
        await db.from("push_subs").delete().eq("endpoint", endpoint);
        return json({ ok: true }, 200, origin);
      }
      const p256dh = s.keys?.p256dh ?? "", auth = s.keys?.auth ?? "";
      if (!p256dh || !auth || p256dh.length > 200 || auth.length > 100) return json({ error: "Abonnement invalide" }, 400, origin);
      const lang = b.lang === "en" ? "en" : "fr";
      const { error } = await db.from("push_subs").upsert({ endpoint, p256dh, auth, lang }, { onConflict: "endpoint" });
      if (error) { console.error(error); return json({ error: "Enregistrement impossible" }, 500, origin); }
      return json({ ok: true }, 200, origin);
    }

    // actions réservées : appel interne (clé service) ou admin (clé GitHub du site)
    const internal = bearer === SERVICE;
    if (!internal && !(await isAdmin(bearer))) return json({ error: "Accès refusé" }, 401, origin);
    if (b.action === "count") {
      const { count } = await db.from("push_subs").select("endpoint", { count: "exact", head: true });
      return json({ count: count ?? 0 }, 200, origin);
    }
    if (b.action === "broadcast") {
      const clean = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
      const url = clean(b.url, 500);
      // un direct annoncé à la main : éviter une 2e notification quand YouTube le détectera
      if (b.live === true) {
        const id = typeof b.live_id === "string" && /^[\w-]{11}$/.test(b.live_id) ? b.live_id : "admin";
        const now = new Date().toISOString();
        await db.from("yt_cache").upsert({ key: "notified", data: { id, at: now }, updated_at: now });
      }
      const r = await broadcast({
        title: clean(b.title, 120), body: clean(b.body, 240), tag: clean(b.tag, 60),
        url: /^https:\/\//.test(url) ? url : "",
      });
      return json(r, 200, origin);
    }
    return json({ error: "Action inconnue" }, 400, origin);
  } catch (e) {
    console.error(e);
    return json({ error: "Erreur du serveur" }, 500, origin);
  }
});
