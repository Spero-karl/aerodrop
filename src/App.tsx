import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { HistoryView } from './components/HistoryView';
import { HotspotView } from './components/HotspotView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PcConnectView } from './components/PcConnectView';
import { ShareWorkspace } from './components/ShareWorkspace';
import { TopBar } from './components/TopBar';
import { useTransferEngine } from './hooks/useTransferEngine';
import type { AppTab } from './types/transfer';
import { buildApiUrl } from './utils/backendConfig';
import { getSavedTheme, saveTheme } from './utils/transferStorage';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('share');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getSavedTheme());
  const globalFileInputRef = useRef<HTMLInputElement | null>(null);

  const engine = useTransferEngine();

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Pick the most useful base URL for QR codes (prefer hotspot/LAN IP when running on localhost)
  const pairBaseUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const origin = window.location.origin;
    const isLocalhost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalhost && engine.networkInfo?.lanUrls && engine.networkInfo.lanUrls.length > 0) {
      const hotspot = engine.networkInfo.lanUrls.find((u) => u.isHotspotLikely);
      return (hotspot || engine.networkInfo.lanUrls[0]).url;
    }
    return origin;
  }, [engine.networkInfo]);

  const activeTransfersCount = useMemo(
    () =>
      engine.transfers.filter(
        (t) => t.status === 'transferring' || t.status === 'paused' || t.status === 'queued'
      ).length,
    [engine.transfers]
  );

  const handleGlobalPickFiles = () => {
    globalFileInputRef.current?.click();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <input
        ref={globalFileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            engine.enqueueFiles(e.target.files);
            setActiveTab('share');
          }
          e.target.value = '';
        }}
      />

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPickFiles={handleGlobalPickFiles}
      />

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 lg:px-8">
        {(engine.backendStatus === 'unavailable' || engine.backendStatus === 'unconfigured') &&
          engine.backendError && (
            <div
              role="alert"
              className="mb-6 flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">
                    {engine.backendStatus === 'unconfigured'
                      ? 'Mode statique (GitHub Pages) — Backend requis pour le jumelage'
                      : 'Serveur backend AeroDrop indisponible'}
                  </p>
                  <p className="mt-0.5 text-xs text-amber-900/90 dark:text-amber-200/90">
                    {engine.backendError}
                  </p>
                </div>
              </div>

              {engine.backendStatus === 'unavailable' && (
                <button
                  type="button"
                  onClick={engine.retryConnection}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Réessayer</span>
                </button>
              )}
            </div>
          )}

        {activeTab === 'share' && (
          <ShareWorkspace
            deviceName={engine.deviceName}
            onUpdateDeviceName={engine.updateDeviceName}
            wsConnected={engine.wsConnected}
            selfPeer={engine.selfPeer}
            nearbyPeers={engine.nearbyPeers}
            linkedPeer={engine.linkedPeer}
            p2pReady={engine.p2pReady}
            pairError={engine.pairError}
            onClearPairError={engine.clearPairError}
            onPairByCode={engine.pairByCode}
            onPairById={engine.pairById}
            onDisconnectPeer={engine.disconnectPeer}
            transfers={engine.transfers}
            onEnqueueFiles={engine.enqueueFiles}
            onSendQueued={engine.sendQueuedFiles}
            onPauseTransfer={engine.pauseTransfer}
            onResumeTransfer={engine.resumeTransfer}
            onCancelTransfer={engine.cancelTransfer}
            onRemoveTransfer={engine.removeTransferItem}
            onClearCompleted={engine.clearCompletedTransfers}
            keepAwakeEnabled={engine.keepAwakeEnabled}
            onToggleKeepAwake={() => engine.setKeepAwakeEnabled((prev) => !prev)}
            wakeLockActive={engine.wakeLockActive}
            sessionElapsedSeconds={engine.sessionElapsedSeconds}
            sessionHasActiveWork={engine.sessionHasActiveWork}
            onPauseAll={engine.pauseAllTransfers}
            onResumeAll={engine.resumeAllTransfers}
            onStopAll={engine.stopAllTransfers}
            pairBaseUrl={pairBaseUrl}
            basePath={engine.basePath}
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenPcTab={() => setActiveTab('pc')}
            onOpenHotspotTab={() => setActiveTab('hotspot')}
          />
        )}

        {activeTab === 'pc' && (
          <PcConnectView
            selfPeer={engine.selfPeer}
            linkedPeer={engine.linkedPeer}
            networkInfo={engine.networkInfo}
            onRefreshNetwork={engine.refreshNetworkInfo}
            onPickFiles={handleGlobalPickFiles}
            pairBaseUrl={pairBaseUrl}
            basePath={engine.basePath}
          />
        )}

        {activeTab === 'hotspot' && (
          <HotspotView
            selfPeer={engine.selfPeer}
            nearbyPeers={engine.nearbyPeers}
            linkedPeer={engine.linkedPeer}
            pairError={engine.pairError}
            onClearPairError={engine.clearPairError}
            onPairByCode={engine.pairByCode}
            onPairById={engine.pairById}
            onDisconnectPeer={engine.disconnectPeer}
            pairBaseUrl={pairBaseUrl}
            basePath={engine.basePath}
            androidZipUrl={buildApiUrl(engine.apiBaseUrl, '/api/android-project.zip')}
            onSwitchToShare={() => setActiveTab('share')}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            history={engine.history}
            onDownloadHistoryFile={engine.downloadFromHistory}
            onClearHistory={engine.clearHistory}
            onGoToShare={() => setActiveTab('share')}
          />
        )}
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeTransfersCount={activeTransfersCount}
      />
    </div>
  );
}
