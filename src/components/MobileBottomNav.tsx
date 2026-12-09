import React from 'react';
import { History, MonitorSmartphone, Send, Wifi } from 'lucide-react';
import type { AppTab } from '../types/transfer';

interface MobileBottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  activeTransfersCount: number;
}

const MOBILE_TABS: Array<{
  id: AppTab;
  label: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'share', label: 'Partager', Icon: Send },
  { id: 'pc', label: 'PC', Icon: MonitorSmartphone },
  { id: 'hotspot', label: 'Wi-Fi', Icon: Wifi },
  { id: 'history', label: 'Historique', Icon: History },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
  activeTransfersCount,
}) => {
  return (
    <nav
      aria-label="Navigation mobile"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe dark:border-slate-800 dark:bg-slate-950/95 md:hidden"
    >
      <div className="grid h-16 grid-cols-4 items-center">
        {MOBILE_TABS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 py-1.5 transition-colors ${
                isActive
                  ? 'text-[#0066FF] dark:text-blue-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" aria-hidden={true} />
                {id === 'share' && activeTransfersCount > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0066FF] px-1 text-[10px] font-semibold text-white tabular-nums">
                    {activeTransfersCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
