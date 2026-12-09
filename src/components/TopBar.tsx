import React from 'react';
import { FolderPlus } from 'lucide-react';
import type { AppTab } from '../types/transfer';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onPickFiles: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'share', label: 'Partage rapide' },
  { id: 'pc', label: 'Connexion PC' },
  { id: 'hotspot', label: "Point d'accès" },
  { id: 'history', label: 'Historique' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onPickFiles,
}) => {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:h-16 lg:px-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('share')}
          className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
        >
          AeroDrop
        </button>

        {/* Zone 2: 4 single-line navigation links */}
        <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0066FF] ${
                  isActive
                    ? 'text-[#0066FF] dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-[#0066FF] dark:bg-blue-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onPickFiles}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0066FF] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0052CC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] sm:px-4 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Envoyer</span>
            <span className="hidden sm:inline">Choisir des fichiers</span>
          </button>
        </div>
      </div>
    </header>
  );
};
