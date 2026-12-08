// KALONJI TV — état du direct et dernières émissions, lus sur YouTube en temps réel.
// Appelé par le site (toutes les ~90 s) et chaque minute par pg_cron (notifications « en direct »). Résultat gardé en mémoire 60 s (direct)
// et 10 min (liste des vidéos) dans la table yt_cache, pour ne pas solliciter YouTube.
// Déploiement : supabase functions deploy youtube --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const CHANNEL_ID = Deno.env.get("YT_CHANNEL_ID") ?? "UCvR3Xm4lGRN0cYNV1bCI_qA";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://guykalonji01-dotcom.github.io,https://kalonjitv.com,https://www.kalonjitv.com").split(",").map((s) => s.trim());
const LIVE_TTL = 60_000, FEED_TTL = 10 * 60_000;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Vary": "Origin",
});

async function fetchText(url: string) {
  const r = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36",
      "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      "Cookie": "CONSENT=YES+cb; SOCS=CAI",
    },
  });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  // selon la version servie, les données JSON sont parfois échappées (\" au lieu de ")
  return (await r.text()).replaceAll('\\"', '"').replaceAll("\\u0026", "&");
}

const unescapeHtml = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const cleanTitle = (t: string) => unescapeHtml(t).replace(/\s*\(\s*[\w./ -]*\d{4}\s*\)\s*$/, "").trim();

const TITLE_PATTERNS = [
  /<meta name="title" content="([^"]+)"/,
  /"videoDetails"\s*:\s*\{[^{}]*?"title"\s*:\s*"([^"]+)"/,
  /"videoPrimaryInfoRenderer"\s*:\s*\{\s*"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([^"]+)"/,
];
function pageTitle(page: string) {
  for (const p of TITLE_PATTERNS) {
    const m = page.match(p);
    if (m && m[1].trim()) return cleanTitle(m[1]);
  }
  return "";
}

const PRIMARY_LIVE =
  /"videoPrimaryInfoRenderer"\s*:\s*\{[\s\S]{0,2500}?"videoViewCountRenderer"\s*:\s*\{[\s\S]{0,800}?"isLive"\s*:\s*true/;
function isLiveNow(page: string) {
  if (/"isLiveNow"\s*:\s*true/.test(page) || PRIMARY_LIVE.test(page)) return true;
  const i = page.indexOf('"videoDetails"');
  if (i < 0) return false;
  let seg = page.slice(i, i + 6000);
  const j = seg.indexOf('"shortDescription"');
  if (j > 0) seg = seg.slice(0, j);
  return /"isLive"\s*:\s*true/.test(seg);
}

type Live = { state: "live" | "upcoming" | "none"; id?: string; title?: string; start?: string | null };

function fromWatch(page: string, id: string): Live | null {
  if (isLiveNow(page)) {
    const s = page.match(/"startTimestamp"\s*:\s*"([^"]+)"/);
    return { state: "live", id, title: pageTitle(page), start: s ? s[1] : null };
  }
  const s = page.match(/"scheduledStartTime"\s*:\s*"(\d+)"/) ||
    page.match(/"upcomingEventData"\s*:\s*\{\s*"startTime"\s*:\s*"(\d+)"/);
  if (s) return { state: "upcoming", id, title: pageTitle(page), start: new Date(+s[1] * 1000).toISOString() };
  return null;
}

function detectLivePage(page: string): Live | null {
  const canon = (page.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] || "";
  const v = canon.match(/watch\?v=([\w-]{11})/) ||
    page.match(/<meta property="og:url" content="[^"]*watch\?v=([\w-]{11})/) ||
    page.match(/"videoDetails"\s*:\s*\{\s*"videoId"\s*:\s*"([\w-]{11})"/) ||
    page.match(/"currentVideoEndpoint"\s*:\s*\{[\s\S]{0,400}?\/watch\?v=([\w-]{11})/);
  if (!v) return canon.includes("/channel/") || canon.includes("/@") ? { state: "none" } : null;
  return fromWatch(page, v[1]) ?? { state: "none" };
}

type FeedItem = { id: string; title: string; published: string; views: number };
async function readFeed(): Promise<FeedItem[]> {
  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`);
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = (e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/) || [])[1];
    if (!id) continue;
    out.push({
      id,
      title: cleanTitle((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ""),
      published: (e.match(/<published>([^<]+)<\/published>/) || [])[1] || "",
      views: +((e.match(/<media:statistics views="(\d+)"/) || [])[1] || 0),
    });
  }
  return out;
}

async function cached<T>(key: string, ttl: number, compute: () => Promise<T>): Promise<T> {
  const { data } = await db.from("yt_cache").select("data, updated_at").eq("key", key).maybeSingle();
  if (data && Date.now() - Date.parse(data.updated_at) < ttl) return data.data as T;
  try {
    const fresh = await compute();
    await db.from("yt_cache").upsert({ key, data: fresh, updated_at: new Date().toISOString() });
    return fresh;
  } catch (e) {
    console.error(key, e);
    if (data) return data.data as T;     // YouTube indisponible : dernière valeur connue
    throw e;
  }
}

async function computeLive(): Promise<Live & { checked: string }> {
  const checked = new Date().toISOString();
  let found: Live | null = null;
  try { found = detectLivePage(await fetchText(`https://www.youtube.com/channel/${CHANNEL_ID}/live`)); }
  catch (e) { console.error("live page", e); }
  if (!found || found.state !== "live") {
    // plan B : les vidéos les plus récentes, une par une
    const feed = await cached("feed", FEED_TTL, readFeed);
    const recent = feed.filter((f) => Date.now() - Date.parse(f.published) < 8 * 86400_000).slice(0, 4);
    const res = (await Promise.all(recent.map(async (f) => {
      try { return fromWatch(await fetchText(`https://www.youtube.com/watch?v=${f.id}`), f.id); } catch { return null; }
    }))).filter(Boolean) as Live[];
    const live = res.find((r) => r.state === "live");
    const up = res.filter((r) => r.state === "upcoming" && r.start).sort((a, b) => a.start!.localeCompare(b.start!))[0];
    if (live) found = live;
    else if (!found || (found.state === "none" && up)) found = up ?? { state: "none" };
  }
  return { ...found!, checked };
}

// nouveau direct détecté → une seule notification par vidéo (table yt_cache, clé « notified »)
async function maybeNotify(l: Live) {
  if (l.state !== "live" || !l.id) return;
  if (l.start && Date.now() - Date.parse(l.start) > 3 * 3600_000) return; // direct commencé il y a longtemps
  const now = new Date().toISOString();
  const { data: row } = await db.from("yt_cache").select("data").eq("key", "notified").maybeSingle();
  const prev = row?.data as { id?: string; at?: string } | null;
  if (prev?.id === l.id) return;
  // l'admin vient d'envoyer la notification à la main (sans lien) : ne pas la renvoyer
  const skipSend = prev?.id === "admin" && !!prev.at && Date.now() - Date.parse(prev.at) < 3 * 3600_000;
  if (!row) {
    const { error } = await db.from("yt_cache").insert({ key: "notified", data: { id: l.id, at: now }, updated_at: now });
    if (error) return; // un autre appel vient de s'en charger
  } else {
    const { data: upd } = await db.from("yt_cache").update({ data: { id: l.id, at: now }, updated_at: now })
      .eq("key", "notified").neq("data->>id", l.id).select("key");
    if (!upd?.length) return;
  }
  if (skipSend) return;
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/push`, {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "broadcast", body: l.title || "", url: `https://www.youtube.com/watch?v=${l.id}`, tag: "ktv-live-" + l.id }),
  }).catch((e) => { console.error("notify", e); return null; });
  if (r) console.log("notify", l.id, r.status, await r.text());
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  try {
    const want = new URL(req.url).searchParams.get("want") ?? "live";
    const body: Record<string, unknown> = {};
    if (want.includes("live")) {
      body.live = await cached("live", LIVE_TTL, computeLive);
      try { await maybeNotify(body.live as Live); } catch (e) { console.error("notify", e); }
    }
    if (want.includes("videos")) body.videos = await cached("feed", FEED_TTL, readFeed);
    return new Response(JSON.stringify(body), {
      headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "public, max-age=30" },
    });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: "YouTube indisponible" }), {
      status: 503, headers: { ...cors(origin), "Content-Type": "application/json" },
    });
  }
});
