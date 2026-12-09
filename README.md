# AeroDrop

Application de partage de fichiers haute vitesse par Wi-Fi, Point d'accès mobile et WebRTC entre **Android, iOS, Windows, macOS et Linux**, sans consommation de données mobiles.

- **Frontend public (GitHub Pages)** : `https://spero-karl.github.io/aerodrop/`
- **Backend Node.js (Express + WebSocket)** : déployable indépendamment sur Render, Railway ou un serveur local.

---

## Fonctionnalités principales

- **Transferts P2P directs WebRTC & relais binaire haute vitesse** : découpage en blocs de 256 Ko avec contrôle de saturation (*backpressure*), débit en temps réel (Mbps / Mo/s) et temps restant (ETA).
- **Jumelage instantané** : code direct à 6 caractères sans ambiguïté (`0/O`, `1/I/L` exclus), découverte automatique sur le réseau local et QR code dynamique (`/aerodrop/?pair=...`).
- **Connexion PC (style Xender)** : affichage automatique des URL Wi-Fi / Hotspot locales pour connecter un smartphone et un ordinateur sans câble USB.
- **Mode Point d'accès (0 data mobile)** : guidage Appareil 1 / Appareil 2 sur réseau Wi-Fi direct 5 GHz ou 2,4 GHz.
- **Résilience sessions longues (5h+)** : maintien WakeLock navigateur, heartbeat WebSocket 15 s, pause / reprise / annulation individuelle ou groupée.
- **Historique & stockage local** : persistance `localStorage` + cache `IndexedDB` (jusqu'à 120 Mo) et téléchargement direct des fichiers reçus.
- **PWA installable & thème clair/sombre** : manifest, icônes 192/512/maskable/iOS, mode `standalone`, cache hors ligne sécurisé (les routes `/api/*` et `/ws` ne sont jamais mises en cache).
- **Projet natif Android Studio (`android/`)** : application Kotlin + Jetpack Compose avec `TransferForegroundService` (`PARTIAL_WAKE_LOCK` 6h, `WIFI_MODE_FULL_LOW_LATENCY`), `WifiHotspotEngine` et `PcConnectServer`, téléchargeable au format `.zip` depuis le backend.

---

## Architecture Frontend / Backend

GitHub Pages héberge uniquement des fichiers statiques (`dist/`). Le serveur Node.js (`server.ts`) qui assure la signalisation WebRTC (`/ws`), la découverte des appareils, l'inspection réseau (`/api/network-info`) et la génération du ZIP Android (`/api/android-project.zip`) doit être hébergé séparément (par exemple sur **Render** ou **Railway**).

- **Sans backend configuré** : l'interface détecte l'absence de serveur WebSocket sur GitHub Pages, affiche une bannière explicite et évite les erreurs réseau en boucle.
- **Avec backend configuré** (`VITE_API_URL` / `VITE_WS_URL`) : le frontend communique en **HTTPS** et **WSS** avec le backend distant tout en transférant les fichiers directement en P2P via WebRTC lorsque le réseau le permet.

---

## Technologies utilisées

- **Frontend** : React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, `qrcode`, `vite-plugin-pwa`
- **Backend** : Node.js >= 22.18 LTS, Express 4, `ws` (WebSocket binaire + signalisation WebRTC)
- **Mobile natif** : Kotlin, Jetpack Compose, Android ForegroundService & Wi-Fi Direct (`android/`)
- **Tests** : Node Test Runner (`node:test`) avec `tsx`

---

## Prérequis

- **Node.js** `>= 22.18.0` (LTS v22 recommandé)
- **npm** `>= 10`
- Navigateur moderne compatible WebRTC / PWA (Chrome, Edge, Safari, Firefox)

---

## Installation locale

1. Clonez le dépôt puis installez les dépendances :

```bash
git clone https://github.com/spero-karl/aerodrop.git
cd aerodrop
npm install
```

2. Créez votre fichier `.env` à partir du modèle (optionnel en local) :

```bash
cp .env.example .env
```

3. Lancez l'application complète (backend + frontend Vite sous `/aerodrop/`) :

```bash
npm run dev
```

L'application est accessible sur `http://localhost:3000/aerodrop/` (la racine `http://localhost:3000/` redirige automatiquement vers `/aerodrop/`).

---

## Variables d'environnement

### Backend (`server.ts`)

| Variable | Description | Exemple |
| --- | --- | --- |
| `PORT` | Port HTTP/WebSocket d'écoute | `3000` |
| `NODE_ENV` | `development` ou `production` | `production` |
| `CORS_ORIGINS` | Origines autorisées (séparées par des virgules) | `https://spero-karl.github.io` |
| `APP_URL` | URL publique du backend (optionnelle) | `https://aerodrop-backend.onrender.com` |

### Frontend (`vite build`)

| Variable | Description | Exemple |
| --- | --- | --- |
| `VITE_API_URL` | URL HTTPS publique du backend (vide en local) | `https://aerodrop-backend.onrender.com` |
| `VITE_WS_URL` | URL WSS explicite (optionnelle, déduite de `VITE_API_URL` sinon) | `wss://aerodrop-backend.onrender.com/ws` |

> **Sécurité** : aucune clé secrète ni variable privée ne doit être préfixée par `VITE_`. Le fichier `.env` est ignoré par Git via `.gitignore`.

---

## Scripts disponibles

| Commande | Action |
| --- | --- |
| `npm run dev` | Démarre le serveur backend + Vite en mode développement |
| `npm run build` | Compile le frontend dans `dist/` avec `base: '/aerodrop/'` |
| `npm run preview` | Prévisualise le build `dist/` localement sous `/aerodrop/` |
| `npm run start` | Lance le serveur Node.js en production (`node server.ts`) |
| `npm run lint` | Exécute la vérification stricte TypeScript (`tsc --noEmit`) |
| `npm test` | Exécute la suite de tests unitaires |

---

## Déploiement du Backend (Render ou Railway)

### Option A — Render (recommandée, fichier `render.yaml` inclus)

1. Créez un compte sur [Render](https://render.com) et connectez votre dépôt GitHub `spero-karl/aerodrop`.
2. Choisissez **New + > Blueprint** (ou **Web Service**) : Render détecte automatiquement `render.yaml`.
3. Vérifiez les paramètres :
   - **Build Command** : `npm ci`
   - **Start Command** : `NODE_ENV=production node server.ts`
   - **Health Check Path** : `/api/health`
   - **Variables d'environnement** :
     - `NODE_ENV=production`
     - `NODE_VERSION=22.23.5`
     - `CORS_ORIGINS=https://spero-karl.github.io`
4. Déployez et notez l'URL HTTPS générée, par exemple :
   `https://aerodrop-backend.onrender.com`

### Option B — Railway

1. Créez un projet sur [Railway](https://railway.app) depuis le dépôt GitHub.
2. Définissez la commande de démarrage : `NODE_ENV=production node server.ts`.
3. Ajoutez les variables :
   - `NODE_ENV=production`
   - `CORS_ORIGINS=https://spero-karl.github.io`
4. Générez un domaine public HTTPS dans **Settings > Networking**.

---

## Déploiement du Frontend sur GitHub Pages (GitHub Actions)

Le workflow `.github/workflows/deploy.yml` vérifie TypeScript, exécute les tests, compile Vite pour `/aerodrop/` et déploie `dist/` à chaque push sur `main`.

### Étapes de configuration dans GitHub

1. Dans votre dépôt GitHub, allez dans **Settings > Pages**.
2. Dans **Build and deployment > Source**, sélectionnez **GitHub Actions**.
3. Allez dans **Settings > Secrets and variables > Actions > Variables** (onglet **Variables**, car ces URL sont publiques côté navigateur) et ajoutez :
   - `VITE_API_URL` = `https://votre-backend.onrender.com`
   - `VITE_WS_URL` = `wss://votre-backend.onrender.com/ws` *(optionnel si `VITE_API_URL` est défini)*
4. Poussez sur `main` (ou lancez le workflow manuellement depuis l'onglet **Actions**).
5. Ouvrez ensuite `https://spero-karl.github.io/aerodrop/`.

---

## Sécurité appliquée

- Validation stricte des origines (`CORS_ORIGINS`) pour les appels API HTTP et les connexions WebSocket `/ws`.
- Contrôle de propriété sur le relais binaire (`senderId` vérifié par transfert) et bornes sur les métadonnées (`MAX_PEERS`, taille max et nombre de chunks).
- Aucune clé secrète ni donnée sensible exposée dans le bundle JavaScript compilé.
- Service worker configuré en `NetworkOnly` sur `/api/*` et `/ws` pour ne jamais mettre en cache les données réseau dynamiques.

---

## Licence

Apache-2.0
