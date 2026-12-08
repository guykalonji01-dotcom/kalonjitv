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

## Fonction `chat` (discussion privée visiteur ↔ admin)
- Quand un visiteur envoie « Nous écrire », la fonction `contact` lui renvoie une clé secrète de discussion, gardée par son navigateur (seule son empreinte est en base, colonne `messages.thread_hash`).
- Sur le site, le bouton « 💬 Mes messages » n'apparaît que pour ce visiteur ; il y lit les réponses et peut répondre (fonction `chat`, 10 messages / 10 min au plus).
- Dans l'espace admin, onglet Messages → « Discussion / répondre » (fonction `messages-admin`, actions `thread` et `reply`). Une réponse du visiteur remet la discussion en « non lu ».
- Réponses stockées dans la table `public.chat_replies` (sécurité de ligne activée, aucun accès public).
