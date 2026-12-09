import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Download,
  Edit3,
  FolderOpen,
  Link2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Sun,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import type { PeerInfo, TransferItem } from '../types/transfer';
import { buildPairUrl } from '../utils/backendConfig';
import {
  formatBytes,
  formatDurationHms,
  formatPairingCodeDisplay,
  formatSpeedMBps,
  formatSpeedMbps,
} from '../utils/transferProtocol';
import { DeviceOSIcon, FileTypeIcon, formatOSLabel } from './DeviceIcons';
import { PWAInstallButton } from './PWAInstallButton';
import { QRCodeCard } from './QRCodeCard';

interface ShareWorkspaceProps {
  deviceName: string;
  onUpdateDeviceName: (name: string) => void;
  wsConnected: boolean;
  selfPeer: PeerInfo | null;
  nearbyPeers: PeerInfo[];
  linkedPeer: PeerInfo | null;
  p2pReady: boolean;
  pairError: string | null;
  onClearPairError: () => void;
  onPairByCode: (code: string) => { ok: boolean; error?: string };
  onPairById: (peerId: string) => void;
  onDisconnectPeer: () => void;
  transfers: TransferItem[];
  onEnqueueFiles: (files: FileList | File[]) => void;
  onSendQueued: () => void;
  onPauseTransfer: (id: string) => void;
  onResumeTransfer: (id: string) => void;
  onCancelTransfer: (id: string) => void;
  onRemoveTransfer: (id: string) => void;
  onClearCompleted: () => void;
  keepAwakeEnabled: boolean;
  onToggleKeepAwake: () => void;
  wakeLockActive: boolean;
  sessionElapsedSeconds: number;
  sessionHasActiveWork: boolean;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onStopAll: () => void;
  pairBaseUrl: string;
  basePath: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenPcTab: () => void;
  onOpenHotspotTab: () => void;
}

type QueueFilter = 'all' | 'active' | 'received';

export const ShareWorkspace: React.FC<ShareWorkspaceProps> = ({
  deviceName,
  onUpdateDeviceName,
  wsConnected,
  selfPeer,
  nearbyPeers,
  linkedPeer,
  p2pReady,
  pairError,
  onClearPairError,
  onPairByCode,
  onPairById,
  onDisconnectPeer,
  transfers,
  onEnqueueFiles,
  onSendQueued,
  onPauseTransfer,
  onResumeTransfer,
  onCancelTransfer,
  onRemoveTransfer,
  onClearCompleted,
  keepAwakeEnabled,
  onToggleKeepAwake,
  wakeLockActive,
  sessionElapsedSeconds,
  sessionHasActiveWork,
  onPauseAll,
  onResumeAll,
  onStopAll,
  pairBaseUrl,
  basePath,
  theme,
  onToggleTheme,
  onOpenPcTab,
  onOpenHotspotTab,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(deviceName);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const pairUrl = buildPairUrl(pairBaseUrl, basePath, selfPeer?.pairingCode);

  const queuedCount = useMemo(
    () => transfers.filter((t) => t.status === 'queued').length,
    [transfers]
  );

  const filteredTransfers = useMemo(() => {
    if (queueFilter === 'active') {
      return transfers.filter(
        (t) => t.status === 'transferring' || t.status === 'paused' || t.status === 'queued'
      );
    }
    if (queueFilter === 'received') {
      return transfers.filter((t) => t.direction === 'receive');
    }
    return transfers;
  }, [transfers, queueFilter]);

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onPairByCode(codeInput);
    if (res.ok) {
      setCodeInput('');
    }
  };

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    if (nameDraft.trim()) {
      onUpdateDeviceName(nameDraft.trim());
    }
    setEditingName(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onEnqueueFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-6">
      {/* Workspace utility strip */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3.5 dark:border-slate-800">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          {editingName ? (
            <form onSubmit={handleSaveName} className="flex items-center gap-2">
              <label htmlFor="device-name-input" className="sr-only">
                Nom de cet appareil
              </label>
              <input
                id="device-name-input"
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={40}
                autoFocus
                className="h-9 w-36 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0066FF] focus:outline-none sm:w-48 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                aria-label="Enregistrer le nom de l'appareil"
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#0066FF] px-3 text-xs font-medium text-white hover:bg-[#0052CC]"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                OK
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {deviceName}
              </span>
              <button
                type="button"
                onClick={() => {
                  setNameDraft(deviceName);
                  setEditingName(true);
                }}
                aria-label="Modifier le nom de cet appareil"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <span className="hidden text-slate-300 sm:inline dark:text-slate-700" aria-hidden="true">
            ·
          </span>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
            <Wifi
              className={`h-3.5 w-3.5 shrink-0 ${
                wsConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              {wsConnected
                ? linkedPeer
                  ? p2pReady
                    ? 'Lien Wi-Fi P2P direct'
                    : 'Lien local actif'
                  : 'Prêt sur le réseau'
                : 'Reconnexion...'}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre'}
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:px-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Clair</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sombre</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Primary Column (7 cols) */}
        <div className="space-y-6 lg:col-span-7">
          {/* Pairing / Connected Peer Card */}
          <section
            aria-labelledby="pairing-heading"
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            {linkedPeer ? (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                    <DeviceOSIcon os={linkedPeer.os} className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="pairing-heading"
                      className="font-display text-lg font-semibold text-slate-900 truncate dark:text-slate-100"
                    >
                      Connecté à {linkedPeer.name}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {formatOSLabel(linkedPeer.os)}
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      Code {formatPairingCodeDisplay(linkedPeer.pairingCode)}
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      {p2pReady ? 'Canal direct Wi-Fi P2P' : 'Canal binaire rapide'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {queuedCount > 0 && (
                    <button
                      type="button"
                      onClick={onSendQueued}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0066FF] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0052CC] whitespace-nowrap shrink-0"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>Envoyer ({queuedCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onDisconnectPeer}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Déconnecter
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                  <h2
                    id="pairing-heading"
                    className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
                  >
                    Jumeler un deuxième appareil
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Zéro données mobiles requises
                  </span>
                </div>

                <form onSubmit={handleCodeSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <div className="flex-1">
                    <label htmlFor="quick-pair-code" className="sr-only">
                      Code à 6 caractères de l'appareil cible
                    </label>
                    <input
                      id="quick-pair-code"
                      type="text"
                      value={codeInput}
                      onChange={(e) => {
                        setCodeInput(e.target.value.toUpperCase());
                        if (pairError) onClearPairError();
                      }}
                      placeholder="Code à 6 caractères (ex. K7M-92P)"
                      maxLength={8}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 font-mono text-sm uppercase tracking-wider text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:border-[#0066FF] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    <span>Connecter</span>
                  </button>
                </form>

                {pairError && (
                  <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                    {pairError}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Dropzone Card */}
          <section
            aria-label="Zone d'envoi de fichiers"
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-8 ${
              isDragging
                ? 'border-[#0066FF] bg-blue-50/70 dark:bg-blue-950/30'
                : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) onEnqueueFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files) onEnqueueFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-[#0066FF] dark:bg-blue-950/70 dark:text-blue-400">
              <Upload className="h-7 w-7" aria-hidden="true" />
            </div>

            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              Partagez des fichiers légers ou très lourds à pleine vitesse Wi-Fi
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600 dark:text-slate-400">
              Vidéos 4K, APK, photos RAW, dossiers complets et archives multi-gigaoctets sans
              compression ni données mobiles.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0066FF] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0052CC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Sélectionner des fichiers</span>
              </button>

              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                <span>Sélectionner un dossier</span>
              </button>
            </div>
          </section>

          {/* Transfers List */}
          <section
            aria-labelledby="transfers-heading"
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="transfers-heading"
                className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
              >
                Transferts ({transfers.length})
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Filtrer les transferts"
                  className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
                >
                  {(
                    [
                      { id: 'all', label: 'Tout' },
                      { id: 'active', label: 'En cours' },
                      { id: 'received', label: 'Reçus' },
                    ] as Array<{ id: QueueFilter; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={queueFilter === tab.id}
                      onClick={() => setQueueFilter(tab.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        queueFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {transfers.some((t) => t.status === 'completed' || t.status === 'cancelled') && (
                  <button
                    type="button"
                    onClick={onClearCompleted}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Nettoyer</span>
                  </button>
                )}
              </div>
            </div>

            {/* 5-hour background & screen-off session control bar */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <ShieldCheck
                  className={`h-4 w-4 shrink-0 ${
                    keepAwakeEnabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  Session continue (jusqu'à 5h)
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatDurationHms(sessionElapsedSeconds)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {wakeLockActive
                    ? 'Verrouillage actif (écran/arrière-plan)'
                    : keepAwakeEnabled
                      ? 'Maintien prêt dès le début de la copie'
                      : 'Maintien automatique désactivé'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleKeepAwake}
                  aria-pressed={keepAwakeEnabled}
                  className={`inline-flex min-h-[36px] items-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    keepAwakeEnabled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {keepAwakeEnabled ? 'Maintien 5h activé' : 'Activer maintien 5h'}
                </button>

                {sessionHasActiveWork && (
                  <>
                    {transfers.some((t) => t.status === 'transferring') && (
                      <button
                        type="button"
                        onClick={onPauseAll}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
                      >
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tout suspendre</span>
                      </button>
                    )}
                    {transfers.some((t) => t.status === 'paused') && (
                      <button
                        type="button"
                        onClick={onResumeAll}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0066FF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0052CC] whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tout reprendre</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onStopAll}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 whitespace-nowrap shrink-0"
                    >
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tout arrêter</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {filteredTransfers.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Aucun transfert actif pour le moment
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Sélectionnez des fichiers ou glissez-les ci-dessus pour démarrer l'envoi.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTransfers.map((item) => {
                  const pct =
                    item.size > 0
                      ? Math.min(100, Math.round((item.transferredBytes / item.size) * 100))
                      : item.status === 'completed'
                        ? 100
                        : 0;

                  return (
                    <li key={item.id} className="py-4 first:pt-2 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            <FileTypeIcon category={item.category} className="h-5 w-5" />
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {item.name}
                              </span>
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                {item.direction === 'send' ? (
                                  <ArrowUpRight className="h-3.5 w-3.5 text-[#0066FF]" aria-hidden="true" />
                                ) : (
                                  <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                )}
                                {item.direction === 'send' ? 'Envoi' : 'Réception'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatBytes(item.size)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.peerName}</span>
                              {item.speedBytesPerSec > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                                    {formatSpeedMbps(item.speedBytesPerSec)} (
                                    {formatSpeedMBps(item.speedBytesPerSec)})
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{item.etaText}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.status === 'transferring' && item.direction === 'send' && (
                            <button
                              type="button"
                              onClick={() => onPauseTransfer(item.id)}
                              aria-label={`Mettre en pause ${item.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Pause className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          {item.status === 'paused' && item.direction === 'send' && (
                            <button
                              type="button"
                              onClick={() => onResumeTransfer(item.id)}
                              aria-label={`Reprendre ${item.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-[#0066FF] hover:bg-blue-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <Play className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          {(item.status === 'transferring' || item.status === 'paused') && (
                            <button
                              type="button"
                              onClick={() => onCancelTransfer(item.id)}
                              aria-label={`Annuler ${item.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 dark:border-slate-700 dark:hover:bg-red-950/40"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          {item.status === 'completed' && item.downloadUrl && (
                            <a
                              href={item.downloadUrl}
                              download={item.name}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Enregistrer</span>
                            </a>
                          )}
                          {(item.status === 'queued' ||
                            item.status === 'completed' ||
                            item.status === 'cancelled' ||
                            item.status === 'error') && (
                            <button
                              type="button"
                              onClick={() => onRemoveTransfer(item.id)}
                              aria-label={`Retirer ${item.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Progress bar */}
                      <div className="mt-3 flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className={`h-full transition-all duration-150 ${
                              item.status === 'completed'
                                ? 'bg-emerald-600'
                                : item.status === 'error' || item.status === 'cancelled'
                                  ? 'bg-red-500'
                                  : item.status === 'paused'
                                    ? 'bg-amber-500'
                                    : 'bg-[#0066FF]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-10 text-right font-mono text-xs font-medium text-slate-600 tabular-nums dark:text-slate-400">
                          {pct}%
                        </span>
                      </div>

                      {/* Inline preview for small received images/audio/video */}
                      {item.status === 'completed' &&
                        item.direction === 'receive' &&
                        item.downloadUrl &&
                        item.category === 'image' &&
                        item.size <= 25 * 1024 * 1024 && (
                          <div className="mt-3">
                            <img
                              src={item.downloadUrl}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="max-h-40 rounded-xl border border-slate-200 object-contain dark:border-slate-800"
                            />
                          </div>
                        )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right Secondary Column (5 cols) */}
        <div className="space-y-6 lg:col-span-5">
          {/* Nearby Devices Card */}
          <section
            aria-labelledby="nearby-devices-heading"
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="nearby-devices-heading"
                className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
              >
                Appareils à proximité ({nearbyPeers.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Même Wi-Fi / Point d'accès
              </span>
            </div>

            {nearbyPeers.length === 0 ? (
              <div className="mt-4 rounded-xl bg-slate-50 p-4 text-center dark:bg-slate-950/60">
                <RefreshCw className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                  En attente d'un second appareil
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Ouvrez AeroDrop sur un autre téléphone ou sur un PC via le lien Wi-Fi ou le QR
                  code ci-dessous.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenPcTab}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Connexion PC
                  </button>
                  <button
                    type="button"
                    onClick={onOpenHotspotTab}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Mode Point d'accès
                  </button>
                </div>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {nearbyPeers.map((peer) => {
                  const isCurrentLink = linkedPeer?.id === peer.id;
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
                            {formatOSLabel(peer.os)}
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono">
                              {formatPairingCodeDisplay(peer.pairingCode)}
                            </span>
                          </p>
                        </div>
                      </div>

                      {isCurrentLink ? (
                        <button
                          type="button"
                          onClick={onDisconnectPeer}
                          className="inline-flex min-h-[40px] items-center rounded-lg bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-400 whitespace-nowrap shrink-0"
                        >
                          Connecté
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onPairById(peer.id)}
                          className="inline-flex min-h-[40px] items-center rounded-lg bg-[#0066FF] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0052CC] whitespace-nowrap shrink-0"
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

          {/* Local Device QR Code Card */}
          <section
            aria-label="Code QR et code direct de cet appareil"
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <QRCodeCard
              url={pairUrl}
              pairingCode={selfPeer?.pairingCode || ''}
              title="Code de cet appareil"
              subtitle="Scannez avec un smartphone ou ouvrez ce lien sur PC pour jumeler instantanément."
              size={172}
            />
          </section>
        </div>
      </div>
    </div>
  );
};
