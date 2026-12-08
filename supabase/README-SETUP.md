# Messages du site — mise en service (une seule fois, ~10 minutes)

> **Déjà fait (5 décembre 2026)** : projet Supabase `kalonjitv` (réf. `kxmyppdibmspgntztpyy`, région us-east-1), table `messages`, fonctions `contact` et `messages-admin` déployées (vérification JWT désactivée, elles font leurs propres contrôles), secrets `GITHUB_REPO`, `ALLOWED_ORIGINS`, `IP_SALT` réglés, site branché. Le mot de passe de la base peut être réinitialisé dans Supabase → Project Settings → Database. Les étapes ci-dessous servent seulement à tout réinstaller.

Les messages envoyés depuis « Nous écrire » sont gardés dans une base Supabase
appartenant à la chaîne. Tant qu'elle n'est pas branchée, le formulaire affiche
« bientôt disponible ».

## 1. Créer le projet (gratuit)
1. Créer un compte sur https://supabase.com avec l'adresse de la chaîne.
2. *New project* → nom : `kalonjitv` → région : *East US* → noter le mot de passe de la base.

## 2. Créer la table
*SQL Editor* → coller le contenu de `supabase/schema.sql` → *Run*.

## 3. Déployer les deux fonctions
Avec la ligne de commande Supabase (ou demander à Claude, avec l'accès au projet) :
```
supabase login
supabase link --project-ref <ID_DU_PROJET>
supabase functions deploy contact --no-verify-jwt
supabase functions deploy messages-admin --no-verify-jwt
supabase secrets set GITHUB_REPO=guykalonji01-dotcom/kalonjitv IP_SALT=<texte-au-hasard>
```
Si le dépôt GitHub est transféré au compte de la chaîne, mettre à jour `GITHUB_REPO`.
Si le site utilise un autre domaine, ajouter `ALLOWED_ORIGINS=https://domaine1,https://domaine2`.

## 4. Brancher le site
Espace admin → onglet **Messages** → coller l'adresse
`https://<ID_DU_PROJET>.supabase.co/functions/v1` → *Enregistrer*.


## Fonction `youtube` (direct et émissions en temps réel)
- Adresse : `https://kxmyppdibmspgntztpyy.supabase.co/functions/v1/youtube?want=live,videos`
- Sans clé YouTube : lit la page « live » et le flux RSS de la chaîne.
- Cache dans la table `public.yt_cache` (direct 60 s, flux 10 min ; sécurité de ligne activée, aucun accès public).
- Secret `YT_CHANNEL_ID` = `UCvR3Xm4lGRN0cYNV1bCI_qA` (chaîne KALONJI TV).
- Testée le 5 déc. 2026 : la détection d'un vrai direct fonctionne depuis les serveurs de Supabase.

## « Mes messages » (réservé à l'admin)
- Sur le site, le bouton « 💬 Mes messages » n'apparaît que sur un appareil connecté à l'espace admin (clé gardée dans le navigateur). Les visiteurs ne le voient pas.
- Il ouvre la liste des messages (fonction `messages-admin`, actions `list`, `thread`, `reply`, `update`). La réponse s'ouvre dans l'application courriel ou WhatsApp, et est gardée dans l'historique (table `public.chat_replies`, aucun accès public).
- La fonction `chat` (discussion côté visiteur) reste déployée mais n'est plus utilisée par le site.

## Notifications « en direct » (fonction `push`)
- Sur le site, le bouton « 🔔 Me prévenir des directs » abonne le téléphone ou l'ordinateur (sur iPhone : seulement depuis l'application installée sur l'écran d'accueil, iOS 16.4 ou plus).
- Abonnements dans la table `public.push_subs` ; clés VAPID créées automatiquement par la fonction et gardées dans `public.push_config` (aucun accès public).
- `pg_cron` appelle la fonction `youtube` chaque minute (tâche `ktv-live-check`) : dès qu'un nouveau direct est détecté, la fonction `push` envoie une seule notification par vidéo.
- Dans l'admin, onglet ● Direct : nombre d'abonnés, notification envoyée avec « Afficher EN DIRECT », et envoi d'un message à tous les abonnés.

## Presse écrite (fonction `press`)
- Lit les flux RSS de Tribune Media Congo (rubriques `le-media-congo`, `afrique`, `monde-1`) et renvoie les 12 derniers articles ; résultat gardé 15 min (table `yt_cache`, clé `press`).
- Réglages facultatifs : secrets `PRESS_URL` et `PRESS_SECTIONS`.
