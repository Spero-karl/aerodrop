import React, { useState } from 'react';
import { Download, Link2, Radio, Smartphone, Wifi } from 'lucide-react';
import type { PeerInfo } from '../types/transfer';
import { buildPairUrl } from '../utils/backendConfig';
import { formatPairingCodeDisplay } from '../utils/transferProtocol';
import { DeviceOSIcon, formatOSLabel } from './DeviceIcons';
import { PWAInstallButton } from './PWAInstallButton';
import { QRCodeCard } from './QRCodeCard';

interface HotspotViewProps {
  selfPeer: PeerInfo | null;
  nearbyPeers: PeerInfo[];
  linkedPeer: PeerInfo | null;
  pairError: string | null;
  onClearPairError: () => void;
  onPairByCode: (code: string) => { ok: boolean; error?: string };
  onPairById: (peerId: string) => void;
  onDisconnectPeer: () => void;
  pairBaseUrl: string;
  basePath: string;
  androidZipUrl: string | null;
  onSwitchToShare: () => void;
}

export const HotspotView: React.FC<HotspotViewProps> = ({
  selfPeer,
  nearbyPeers,
  linkedPeer,
  pairError,
  onClearPairError,
  onPairByCode,
  onPairById,
  onDisconnectPeer,
  pairBaseUrl,
  basePath,
  androidZipUrl,
  onSwitchToShare,
}) => {
  const [role, setRole] = useState<'host' | 'join'>('host');
  const [joinCode, setJoinCode] = useState('');

  const pairUrl = buildPairUrl(pairBaseUrl, basePath, selfPeer?.pairingCode);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onPairByCode(joinCode);
    if (res.ok) {
      setJoinCode('');
      onSwitchToShare();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100 [text-wrap:balance]">
            Partage par Point d'accès (2 appareils · 0 data mobile)
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Créez un réseau Wi-Fi local entre deux téléphones ou avec un ordinateur sans
            consommer votre forfait mobile.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Choisir le rôle du point d'accès"
          className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={role === 'host'}
            onClick={() => setRole('host')}
            className={`min-h-[40px] rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              role === 'host'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Créer (Appareil 1)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={role === 'join'}
            onClick={() => setRole('join')}
            className={`min-h-[40px] rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              role === 'join'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Rejoindre (Appareil 2)
          </button>
        </div>
      </div>

      {role === 'host' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-400">
                <Radio className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Configurer l'appareil émetteur
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Fonctionne en Wi-Fi direct 5 GHz ou 2,4 GHz avec données mobiles coupées
                </p>
              </div>
            </div>

            <ol className="mt-6 space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <li className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  01. Coupez les données mobiles et activez le Point d'accès Wi-Fi
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Dans les réglages rapides Android, activez « Point d'accès mobile » (bande 5 GHz
                  recommandée pour dépasser 100 Mbps). Aucune connexion Internet n'est requise.
                </p>
              </li>

              <li className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  02. Connectez le 2e appareil à ce réseau Wi-Fi
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Le second téléphone ou PC rejoint simplement le Wi-Fi de ce point d'accès, puis
                  scanne le QR code ci-contre.
                </p>
              </li>

              <li className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  03. Échangez instantanément sans limite de taille
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Une fois reliés, les deux appareils apparaissent automatiquement dans « Partage
                  rapide ».
                </p>
              </li>
            </ol>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <QRCodeCard
              url={pairUrl}
              pairingCode={selfPeer?.pairingCode || ''}
              title="QR Code du point d'accès"
              subtitle="Faites scanner ce code par le 2e appareil connecté à votre Wi-Fi."
              size={200}
            />
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Entrer le code de l'appareil 1
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Après avoir rejoint le point d'accès Wi-Fi de l'appareil 1, saisissez son code à 6
              caractères.
            </p>

            <form onSubmit={handleJoinSubmit} className="mt-5 space-y-3">
              <div>
                <label
                  htmlFor="hotspot-join-code"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Code de jumelage
                </label>
                <input
                  id="hotspot-join-code"
                  type="text"
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase());
                    if (pairError) onClearPairError();
                  }}
                  placeholder="Ex. K7M-92P"
                  maxLength={8}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 font-mono text-base uppercase tracking-widest text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:border-[#0066FF] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {pairError && (
                <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                  {pairError}
                </p>
              )}

              <button
                type="submit"
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0066FF] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0052CC]"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>Rejoindre l'appareil</span>
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Appareils détectés sur ce Wi-Fi ({nearbyPeers.length})
            </h2>
            {nearbyPeers.length === 0 ? (
              <div className="mt-4 rounded-xl bg-slate-50 p-6 text-center dark:bg-slate-950">
                <Wifi className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                  Aucun appareil détecté pour l'instant
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Vérifiez que les deux appareils sont bien sur le même Wi-Fi ou point d'accès.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {nearbyPeers.map((peer) => {
                  const isLinked = linkedPeer?.id === peer.id;
                  return (
                    <li
                      key={peer.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          <DeviceOSIcon os={peer.os} className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {peer.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatOSLabel(peer.os)} ·{' '}
                            <span className="font-mono">
                              {formatPairingCodeDisplay(peer.pairingCode)}
                            </span>
                          </p>
                        </div>
                      </div>
                      {isLinked ? (
                        <button
                          type="button"
                          onClick={onDisconnectPeer}
                          className="min-h-[40px] rounded-lg bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
                        >
                          Connecté
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onPairById(peer.id);
                            onSwitchToShare();
                          }}
                          className="min-h-[40px] rounded-lg bg-[#0066FF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0052CC]"
                        >
                          Connecter
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Native Android App (5h+ ForegroundService + WakeLock) & PWA Install Banner */}
      <section className="flex flex-col justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-6 lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-400">
            <Smartphone className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Application Android native (sessions 5h+ écran éteint & arrière-plan)
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Téléchargez le code source complet Android Studio (Kotlin + Jetpack Compose) avec
              service persistant, maintien processeur et Wi-Fi haute performance pour les copies
              jusqu'à 5 heures même écran éteint.
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              TransferForegroundService · PARTIAL_WAKE_LOCK 6h · WIFI_MODE_FULL_LOW_LATENCY ·
              PcConnectServer :8080
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {androidZipUrl ? (
            <a
              href={androidZipUrl}
              download="AeroDrop-Android-Studio.zip"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Projet Android (.zip)</span>
            </a>
          ) : (
            <span
              title="Nécessite le backend Node.js configuré via VITE_API_URL"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>ZIP Android (backend requis)</span>
            </span>
          )}
          <PWAInstallButton />
        </div>
      </section>
    </div>
  );
};
