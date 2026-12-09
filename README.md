# AeroDrop

Application de partage de fichiers haute vitesse par Wi-Fi, Point d'accès mobile et WebRTC entre **Android, iOS, Windows, macOS et Linux**, prête à l'emploi sur GitHub Pages :

- **Application publique** : `https://spero-karl.github.io/aerodrop/`

---

## Fonctionnalités complètes incluses

- **Transferts P2P directs WebRTC haute vitesse** : découpage binaire en blocs de 256 Ko avec contrôle de saturation (*backpressure*), débit en temps réel (Mbps / Mo/s) et temps restant (ETA).
- **Jumelage instantané sur GitHub Pages (sans serveur externe)** : code direct à 6 caractères sans ambiguïté (`0/O`, `1/I/L` exclus), QR code dynamique (`/aerodrop/?pair=...`), signalisation WebRTC P2P automatique et détection des onglets locaux.
- **Connexion PC (style Xender)** : partage de fichiers rapide entre smartphone Android/iOS et PC Windows, Mac ou Linux par QR code ou code à 6 caractères (ainsi qu'URL Wi-Fi locales lorsque exécuté via `npm run dev`).
- **Mode Point d'accès (0 data mobile)** : guidage Appareil 1 / Appareil 2 sur réseau Wi-Fi direct 5 GHz ou 2,4 GHz.
- **Résilience sessions longues (5h+)** : maintien WakeLock navigateur, compteur de session actif, pause / reprise / annulation individuelle ou groupée.
- **Historique & stockage local** : persistance `localStorage` + cache `IndexedDB` et téléchargement direct des fichiers reçus.
- **Export Android Studio (`.zip`) directement dans le navigateur** : téléchargez l'archive complète `AeroDrop-Android-Studio.zip` (`android/`) contenant `TransferForegroundService` (`PARTIAL_WAKE_LOCK` 6h, `WIFI_MODE_FULL_LOW_LATENCY`), `WifiHotspotEngine` et `PcConnectServer` depuis n'importe quel navigateur, directement sur GitHub Pages.
- **PWA installable & thème clair/sombre** : manifest `/aerodrop/manifest.webmanifest`, icônes 192/512/maskable/iOS, mode `standalone` et support hors ligne de l'interface.

---

## Déploiement automatique sur GitHub Pages (3 étapes)

1. Téléchargez le projet et poussez le dépôt vers `github.com/spero-karl/aerodrop` sur la branche `main`.
2. Sur GitHub, ouvrez **Settings > Pages**, puis sélectionnez **Source : GitHub Actions**.
3. Le workflow `.github/workflows/deploy.yml` vérifie TypeScript (`npm run lint`), exécute les tests (`npm test`), compile `dist/` pour `/aerodrop/` et publie automatiquement l'application sur **`https://spero-karl.github.io/aerodrop/`**.

Aucune configuration de variable d'environnement ni d'hébergement tiers n'est requise.

---

## Développement local (optionnel)

```bash
npm install
npm run dev
```

L'application démarre sur `http://localhost:3000/aerodrop/`.

---

## Scripts disponibles

| Commande | Action |
| --- | --- |
| `npm run dev` | Démarre l'environnement de développement sous `/aerodrop/` |
| `npm run build` | Compile le frontend dans `dist/` avec `base: '/aerodrop/'` |
| `npm run preview` | Prévisualise le build `dist/` sous `/aerodrop/` (mode statique identique à GitHub Pages) |
| `npm run lint` | Exécute la vérification stricte TypeScript (`tsc --noEmit`) |
| `npm test` | Exécute la suite de tests unitaires |

---

## Licence

Apache-2.0
