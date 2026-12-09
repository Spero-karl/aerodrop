import React, { useState } from 'react';
import { Check, Copy, FolderPlus, Laptop, RefreshCw, Wifi } from 'lucide-react';
import type { NetworkInfo, PeerInfo } from '../types/transfer';
import { buildPairUrl } from '../utils/backendConfig';
import { QRCodeCard } from './QRCodeCard';

interface PcConnectViewProps {
  selfPeer: PeerInfo | null;
  linkedPeer: PeerInfo | null;
  networkInfo: NetworkInfo | null;
  onRefreshNetwork: () => Promise<void>;
  onPickFiles: () => void;
  pairBaseUrl: string;
  basePath: string;
}

export const PcConnectView: React.FC<PcConnectViewProps> = ({
  selfPeer,
  linkedPeer,
  networkInfo,
  onRefreshNetwork,
  onPickFiles,
  pairBaseUrl,
  basePath,
}) => {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const primaryUrl = buildPairUrl(pairBaseUrl, basePath, selfPeer?.pairingCode);

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await onRefreshNetwork();
    setTimeout(() => setRefreshing(false), 300);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100 [text-wrap:balance]">
            Connexion PC sans câble USB
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Connectez votre téléphone Android ou iPhone à n'importe quel PC Windows, Mac ou Linux
            via le Wi-Fi ou votre point d'accès mobile.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Actualiser les adresses</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Steps & Local Wi-Fi URLs (7 cols) */}
        <div className="space-y-6 lg:col-span-7">
          {linkedPeer && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Laptop className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    PC connecté : {linkedPeer.name}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Vous pouvez envoyer et recevoir des fichiers immédiatement.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onPickFiles}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0066FF] px-4 py-2 text-sm font-medium text-white hover:bg-[#0052CC] whitespace-nowrap shrink-0"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <span>Envoyer vers ce PC</span>
              </button>
            </div>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Adresses réseau local disponibles
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Ouvrez l'une des adresses suivantes dans le navigateur de votre PC (Chrome, Edge,
              Firefox, Safari).
            </p>

            <div className="mt-4 space-y-3">
              {networkInfo?.lanUrls.map((entry) => {
                const fullUrl = buildPairUrl(entry.url, basePath, selfPeer?.pairingCode);
                const isCopied = copiedUrl === fullUrl;
                return (
                  <div
                    key={entry.address}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <Wifi className="h-3.5 w-3.5 text-[#0066FF]" aria-hidden="true" />
                        <span>Interface {entry.interfaceName}</span>
                        {entry.isHotspotLikely && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              Point d'accès Wi-Fi
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {fullUrl}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopy(fullUrl)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          <span>Copié</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copier l'URL</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}

              {/* Primary current origin URL */}
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Adresse de session active
                  </div>
                  <p className="mt-1 truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {primaryUrl}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(primaryUrl)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#0066FF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0052CC] whitespace-nowrap shrink-0"
                >
                  {copiedUrl === primaryUrl ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copié</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copier le lien</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Comment connecter votre PC en 3 étapes
            </h2>
            <ol className="mt-4 space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <li>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  01. Reliez les deux appareils :
                </span>{' '}
                Connectez votre PC au point d'accès Wi-Fi de votre téléphone (données mobiles
                désactivées) ou au même routeur Wi-Fi.
              </li>
              <li>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  02. Ouvrez l'adresse ou scannez le QR :
                </span>{' '}
                Saisissez le lien ci-dessus dans le navigateur du PC ou scannez le QR code pour
                associer automatiquement les deux écrans.
              </li>
              <li>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  03. Transférez sans limite :
                </span>{' '}
                Glissez vos vidéos, dossiers ou fichiers APK dans la fenêtre : le transfert
                s'effectue directement à la vitesse maximale du Wi-Fi.
              </li>
            </ol>
          </section>
        </div>

        {/* Right: Scannable QR Code (5 cols) */}
        <div className="lg:col-span-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <QRCodeCard
              url={primaryUrl}
              pairingCode={selfPeer?.pairingCode || ''}
              title="Lien direct Connexion PC"
              subtitle="Ouvrez l'appareil photo ou le lecteur QR, ou recopiez le code à 6 caractères sur votre ordinateur."
              size={220}
            />
          </section>
        </div>
      </div>
    </div>
  );
};
