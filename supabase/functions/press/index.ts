// KALONJI TV — derniers articles de la presse écrite partenaire (Tribune Media Congo), lus dans ses flux RSS.
// Résultat gardé 15 minutes dans la table yt_cache (clé « press »).
// Déploiement : supabase functions deploy press --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const BASE = Deno.env.get("PRESS_URL") ?? "https://www.tribunemediacongo.com";
const SECTIONS = (Deno.env.get("PRESS_SECTIONS") ?? "le-media-congo,afrique,monde-1").split(",").map((s) => s.trim()).filter(Boolean);
const TTL = 15 * 60_000;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const unescape = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const tag = (x: string, t: string) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? unescape(m[1]) : ""; };

type Item = { title: string; link: string; date: string; image: string; section: string; excerpt: string; author: string };
async function readSection(slug: string): Promise<Item[]> {
  const r = await fetch(`${BASE}/${slug}?format=rss`, { headers: { "User-Agent": "Mozilla/5.0 (KALONJI TV)" } });
  if (!r.ok) throw new Error(`${slug} -> ${r.status}`);
  const xml = await r.text();
  const out: Item[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const e = m[1];
    const link = tag(e, "link");
    if (!/^https:\/\//.test(link)) continue;
    const pub = tag(e, "pubDate");
    const img = (e.match(/<media:content[^>]*url="([^"]+)"/) || e.match(/<enclosure[^>]*url="([^"]+)"/) || e.match(/<img[^>]*src="([^"]+)"/) || [])[1] || "";
    // résumé : le début du texte, sans balises ; auteur : dc:creator ou author
    const text = tag(e, "description").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).replace(/&rsquo;|&lsquo;/g, "’").replace(/\s+/g, " ").trim();
    const excerpt = text.length > 220 ? text.slice(0, 220).replace(/\s+\S*$/, "") + "…" : text;
    const author = (tag(e, "dc:creator") || tag(e, "author")).replace(/^[^(]*\(([^)]+)\)$/, "$1").replace(/<[^>]+>/g, "").trim();
    out.push({ title: tag(e, "title").replace(/<[^>]+>/g, ""), link, date: pub ? new Date(pub).toISOString() : "", image: img.replace(/&amp;/g, "&"), section: slug, excerpt, author });
  }
  return out;
}

async function fresh() {
  const all = (await Promise.allSettled(SECTIONS.map(readSection)))
    .flatMap((r) => r.status === "fulfilled" ? r.value : (console.error(r.reason), []));
  if (!all.length) throw new Error("aucun article");
  const seen = new Set<string>();
  return all.filter((i) => !seen.has(i.link) && seen.add(i.link))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)).slice(0, 12);
}

Deno.serve(async (req) => {
  const headers = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json", "Cache-Control": "public, max-age=300" };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const { data } = await db.from("yt_cache").select("data, updated_at").eq("key", "press").maybeSingle();
  if (data && Date.now() - Date.parse(data.updated_at) < TTL) return new Response(JSON.stringify({ items: data.data }), { headers });
  try {
    const items = await fresh();
    await db.from("yt_cache").upsert({ key: "press", data: items, updated_at: new Date().toISOString() });
    return new Response(JSON.stringify({ items }), { headers });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ items: data?.data ?? [] }), { status: data ? 200 : 503, headers });
  }
});
