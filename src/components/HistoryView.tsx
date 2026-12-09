import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download, Search, Trash2 } from 'lucide-react';
import type { TransferHistoryEntry } from '../types/transfer';
import {
  type FileCategory,
  formatBytes,
  formatSpeedMbps,
} from '../utils/transferProtocol';
import { FileTypeIcon } from './DeviceIcons';

interface HistoryViewProps {
  history: TransferHistoryEntry[];
  onDownloadHistoryFile: (entry: TransferHistoryEntry) => Promise<boolean>;
  onClearHistory: () => Promise<void>;
  onGoToShare: () => void;
}

type CategoryFilter = 'all' | 'video' | 'image' | 'audio' | 'app_doc';

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'Tout' },
  { id: 'video', label: 'Vidéos' },
  { id: 'image', label: 'Photos' },
  { id: 'audio', label: 'Audio' },
  { id: 'app_doc', label: 'Docs & APK' },
];

function matchesCategory(cat: FileCategory, filter: CategoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'app_doc') {
    return cat === 'app' || cat === 'document' || cat === 'archive' || cat === 'other';
  }
  return cat === filter;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  onDownloadHistoryFile,
  onClearHistory,
  onGoToShare,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((entry) => {
      if (!matchesCategory(entry.category, categoryFilter)) return false;
      if (q && !entry.name.toLowerCase().includes(q) && !entry.peerName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [history, categoryFilter, searchQuery]);

  const stats = useMemo(() => {
    let totalBytes = 0;
    let speedSum = 0;
    let speedCount = 0;
    for (const item of history) {
      totalBytes += item.size;
      if (item.averageSpeedBytesPerSec > 0) {
        speedSum += item.averageSpeedBytesPerSec;
        speedCount += 1;
      }
    }
    return {
      count: history.length,
      totalBytes,
      avgSpeed: speedCount > 0 ? speedSum / speedCount : 0,
    };
  }, [history]);

  const handleDownload = async (entry: TransferHistoryEntry) => {
    const ok = await onDownloadHistoryFile(entry);
    if (!ok) {
      setDownloadNotice(
        `Le fichier « ${entry.name} » dépasse le cache local du navigateur et doit être re-transféré.`
      );
      setTimeout(() => setDownloadNotice(null), 4000);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
            Historique et fichiers reçus
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Retrouvez vos transferts récents, débits mesurés et fichiers enregistrés localement.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Effacer l'historique</span>
          </button>
        )}
      </div>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Transferts effectués
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {stats.count}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Volume total échangé
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatBytes(stats.totalBytes)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Vitesse moyenne mesurée
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#0066FF] tabular-nums dark:text-blue-400">
            {stats.avgSpeed > 0 ? formatSpeedMbps(stats.avgSpeed) : '—'}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div
          role="tablist"
          aria-label="Filtrer par catégorie de fichier"
          className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800"
        >
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={categoryFilter === tab.id}
              onClick={() => setCategoryFilter(tab.id)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="history-search" className="sr-only">
            Rechercher dans l'historique
          </label>
          <input
            id="history-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher un fichier ou appareil..."
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0066FF] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {downloadNotice && (
        <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
          {downloadNotice}
        </p>
      )}

      {/* History List */}
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {history.length === 0
                ? "Aucun transfert enregistré dans l'historique"
                : 'Aucun fichier ne correspond à votre filtre'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {history.length === 0
                ? 'Vos prochains envois et réceptions apparaîtront ici avec leur vitesse réelle.'
                : 'Essayez une autre catégorie ou effacez la recherche.'}
            </p>
            {history.length === 0 && (
              <button
                type="button"
                onClick={onGoToShare}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-[#0066FF] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0052CC]"
              >
                Démarrer un partage
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((entry) => {
              const dateLabel = new Intl.DateTimeFormat('fr-FR', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              }).format(new Date(entry.timestamp));

              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      <FileTypeIcon category={entry.category} className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {entry.name}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          {entry.direction === 'send' ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#0066FF]" aria-hidden="true" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          )}
                          {entry.direction === 'send' ? 'Envoyé à' : 'Reçu de'} {entry.peerName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatBytes(entry.size)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                          {formatSpeedMbps(entry.averageSpeedBytesPerSec)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{dateLabel}</span>
                      </p>
                    </div>
                  </div>

                  {entry.direction === 'receive' && entry.hasLocalBlob && (
                    <button
                      type="button"
                      onClick={() => handleDownload(entry)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Télécharger</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
