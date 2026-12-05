# KALONJI TV — site web

Site officiel de la chaîne **KALONJI TV** (Kalonji Wa-Mulumba) : émissions récentes, direct, coffre vidéo, galerie, articles et réseaux sociaux.

**Site en ligne :** https://guykalonji01-dotcom.github.io/kalonjitv/

## Code QR
Scannez `kalonjitv-qr.png` avec l'appareil photo du téléphone pour ouvrir le site (à imprimer ou partager).

## Installer sur un téléphone
- **Android (Chrome)** : ouvrir le site, toucher « Installer l'application » (ou menu ⋮ → *Installer l'application*).
- **iPhone (Safari)** : ouvrir le site, toucher *Partager* → *Sur l'écran d'accueil* → *Ajouter*.

## Espace admin (ajouter photos, articles, émissions)
Ouvrir **https://guykalonji01-dotcom.github.io/kalonjitv/admin.html** (lien « Espace admin » en bas du site).

Première fois : créer une clé d'accès GitHub
1. github.com → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
2. Repository access : *Only select repositories* → **kalonjitv**
3. Permissions → Repository permissions → **Contents : Read and write**
4. Copier la clé et la coller dans la page admin (elle reste sur l'appareil, ne la partagez pas)

Ensuite, la page propose de créer un **code court** (au moins 4 chiffres) : sur cet appareil, il suffit d'entrer ce code. Sur un nouvel appareil, collez la clé une fois puis choisissez un code. Après 5 codes faux, le code est effacé et il faut recoller la clé.

Chaque modification est publiée sur le site en environ une minute.

## Direct et compte à rebours
- En temps réel : le site interroge la fonction Supabase `youtube` (`supabase/functions/youtube/`) toutes les 90 secondes. Elle vérifie la chaîne (direct, direct programmé, dernières émissions et vues) et garde le résultat 1 minute en mémoire (table `yt_cache`).
- Les dernières émissions de YouTube s'ajoutent toutes seules à la liste, par date de publication.
- Secours : `live.json` (mis à jour par GitHub ou par l'admin) est utilisé si la fonction ne répond pas.
- En direct : bandeau rouge « EN DIRECT » en haut du site et lecteur du direct. Direct programmé sur YouTube : bandeau doré avec compte à rebours.
- Dans l'espace admin, onglet **● Direct** : afficher « EN DIRECT » tout de suite, annoncer un direct (compte à rebours) ou retirer le bandeau.

## Messages des visiteurs
Le formulaire « Nous écrire » enregistre les messages dans une base Supabase appartenant à la chaîne ; ils se lisent dans l'espace admin, onglet **Messages** (lu / non lu, archiver, supprimer, répondre par courriel ou WhatsApp).
Base Supabase : projet **kalonjitv** (organisation KalonjiTV, compte guykalonji01@gmail.com), branchée sur le site. Détails et réinstallation : `supabase/README-SETUP.md`.

## Modifier le contenu
Le contenu est dans `content.json` (géré par l'espace admin) :
- `SOCIAL` — liens des réseaux sociaux (ajouter le WhatsApp ici)
- `VIDEOS` — liste des dernières émissions
- `ARTICLES` — articles et idées

## Fichiers
- `index.html` — le site
- `manifest.webmanifest`, `sw.js`, `icons/` — application installable (PWA) et fonctionnement hors connexion
