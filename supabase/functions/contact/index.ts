// KALONJI TV — reçoit les messages du formulaire « Nous écrire » (public).
// Déploiement : supabase functions deploy contact --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://guykalonji01-dotcom.github.io,https://dmulunda.github.io,https://kalonjitv.com,https://www.kalonjitv.com").split(",").map((s) => s.trim());
const KINDS = ["Message", "Information / témoignage", "Invitation / interview", "Autre"];

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin",
  };
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405, origin);
  if (origin && !ALLOWED.includes(origin)) return json({ error: "Origine non autorisée" }, 403, origin);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Requête invalide" }, 400, origin); }

  // champ piège invisible : rempli seulement par les robots
  if (clean(b.website, 200)) return json({ ok: true }, 200, origin);

  const name = clean(b.name, 100), email = clean(b.email, 200), phone = clean(b.phone, 40);
  const message = clean(b.message, 5000);
  const kind = KINDS.includes(String(b.kind)) ? String(b.kind) : "Message";
  if (!name || !message) return json({ error: "Nom et message sont obligatoires." }, 400, origin);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Adresse courriel invalide." }, 400, origin);
  if (!email && !phone) return json({ error: "Indiquez un courriel ou un téléphone pour qu'on puisse vous répondre." }, 400, origin);

  // limite : 3 messages par 10 minutes depuis la même connexion
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const ipHash = ip ? await sha256(ip + (Deno.env.get("IP_SALT") ?? "ktv")) : null;
  if (ipHash) {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count } = await db.from("messages").select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash).gte("created_at", since);
    if ((count ?? 0) >= 3) return json({ error: "Trop de messages envoyés. Réessayez dans quelques minutes." }, 429, origin);
  }

  // clé secrète de la discussion : gardée par le navigateur du visiteur, seule son empreinte est en base
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const thread = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const { error } = await db.from("messages").insert({
    name, email: email || null, phone: phone || null, kind, message, ip_hash: ipHash,
    thread_hash: await sha256(thread),
  });
  if (error) {
    console.error("insert", error);
    return json({ error: "Envoi impossible pour le moment." }, 500, origin);
  }
  return json({ ok: true, thread }, 200, origin);
});
