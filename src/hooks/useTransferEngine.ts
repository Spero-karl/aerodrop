import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import type {
  NetworkInfo,
  PeerInfo,
  TransferHistoryEntry,
  TransferItem,
  TransportChannel,
} from '../types/transfer';
import {
  TRANSFER_CHUNK_SIZE,
  classifyFileCategory,
  computeSmoothedThroughput,
  decodeBinaryChunkFrame,
  detectDeviceProfile,
  encodeBinaryChunkFrame,
  formatEta,
  generatePairingCode,
  normalizePairingCode,
  shouldKeepSessionAlive,
  type ThroughputSample,
} from '../utils/transferProtocol';
import {
  clearAllStoredBlobs,
  getOrCreatePeerId,
  getReceivedBlob,
  getSavedDeviceName,
  loadTransferHistory,
  saveDeviceName,
  saveTransferHistory,
  storeReceivedBlob,
} from '../utils/transferStorage';
import {
  fromPeerJsId,
  getRuntimeNetworkConfig,
  toPeerJsId,
  type BackendStatus,
  type SignalingMode,
} from '../utils/backendConfig';

interface IncomingTransferState {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  totalChunks: number;
  chunks: Array<Uint8Array | undefined>;
  receivedChunksCount: number;
  receivedBytes: number;
  startedAt: number;
  samples: ThroughputSample[];
  peakSpeed: number;
  peerId: string;
  peerName: string;
  transport: TransportChannel;
  finalized: boolean;
}

interface OutgoingQueuedFile {
  id: string;
  file: File;
}

function getOrCreateSessionPairingCode(): string {
  try {
    const saved = sessionStorage.getItem('aerodrop_p2p_code');
    if (saved) {
      const checked = normalizePairingCode(saved);
      if (checked.valid) return checked.normalized;
    }
  } catch {
    // ignore storage restriction
  }
  const fresh = generatePairingCode();
  try {
    sessionStorage.setItem('aerodrop_p2p_code', fresh);
  } catch {
    // ignore
  }
  return fresh;
}

function saveSessionPairingCode(code: string): void {
  try {
    sessionStorage.setItem('aerodrop_p2p_code', code);
  } catch {
    // ignore
  }
}

export function useTransferEngine() {
  const deviceProfileRef = useRef(
    detectDeviceProfile(typeof navigator !== 'undefined' ? navigator.userAgent : '')
  );
  const peerIdRef = useRef<string>(getOrCreatePeerId());
  const networkConfigRef = useRef(getRuntimeNetworkConfig());

  const [signalingMode, setSignalingMode] = useState<SignalingMode>(
    networkConfigRef.current.initialMode
  );
  const signalingModeRef = useRef<SignalingMode>(networkConfigRef.current.initialMode);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>('connecting');
  const [backendError, setBackendError] = useState<string | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const [deviceName, setDeviceNameState] = useState<string>(() =>
    getSavedDeviceName(deviceProfileRef.current.label)
  );
  const deviceNameRef = useRef(deviceName);
  useEffect(() => {
    deviceNameRef.current = deviceName;
  }, [deviceName]);

  const [wsConnected, setWsConnected] = useState(false);
  const [selfPeer, setSelfPeer] = useState<PeerInfo | null>(null);
  const selfPeerRef = useRef<PeerInfo | null>(null);
  useEffect(() => {
    selfPeerRef.current = selfPeer;
  }, [selfPeer]);

  const [nearbyPeers, setNearbyPeers] = useState<PeerInfo[]>([]);
  const nearbyPeersRef = useRef<PeerInfo[]>([]);
  useEffect(() => {
    nearbyPeersRef.current = nearbyPeers;
  }, [nearbyPeers]);

  const [linkedPeer, setLinkedPeer] = useState<PeerInfo | null>(null);
  const linkedPeerRef = useRef<PeerInfo | null>(null);
  useEffect(() => {
    linkedPeerRef.current = linkedPeer;
  }, [linkedPeer]);

  const [p2pReady, setP2pReady] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [history, setHistory] = useState<TransferHistoryEntry[]>(() => loadTransferHistory());
  const [keepAwakeEnabled, setKeepAwakeEnabled] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [sessionElapsedSeconds, setSessionElapsedSeconds] = useState(0);
  const wakeLockRef = useRef<{ release: () => Promise<void>; released?: boolean } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const peerJsRef = useRef<Peer | null>(null);
  const peerConnRef = useRef<DataConnection | null>(null);
  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const bcLinkedPeerIdRef = useRef<string | null>(null);
  const bcFallbackTimerRef = useRef<number | null>(null);
  const tabPresenceRef = useRef<Map<string, { peer: PeerInfo; lastSeen: number }>>(new Map());

  const queuedFilesRef = useRef<Map<string, OutgoingQueuedFile>>(new Map());
  const incomingRef = useRef<Map<string, IncomingTransferState>>(new Map());
  const pausedSetRef = useRef<Set<string>>(new Set());
  const cancelledSetRef = useRef<Set<string>>(new Set());
  const pendingUrlPairRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);
  const hasEverConnectedWsRef = useRef(false);

  // WebSocket 15s heartbeat in local-ws mode to keep 5-hour background sessions alive
  useEffect(() => {
    if (!wsConnected || signalingMode !== 'local-ws') return;
    const timer = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ws:ping' }));
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [signalingMode, wsConnected]);

  // Track session duration & maintain WakeLock while transfers are active or paused (up to 5h+)
  const sessionHasActiveWork = shouldKeepSessionAlive(transfers.map((t) => t.status));

  useEffect(() => {
    if (!sessionHasActiveWork) {
      setSessionElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setSessionElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionHasActiveWork]);

  useEffect(() => {
    let cancelled = false;
    const nav = navigator as unknown as {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener?: (ev: string, cb: () => void) => void;
        }>;
      };
    };

    const releaseLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
      if (!cancelled) setWakeLockActive(false);
    };

    const acquireLock = async () => {
      if (!keepAwakeEnabled || !sessionHasActiveWork || !nav.wakeLock) {
        await releaseLock();
        return;
      }
      try {
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release();
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener?.('release', () => {
          if (!cancelled) setWakeLockActive(false);
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };

    void acquireLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquireLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      void releaseLock();
    };
  }, [keepAwakeEnabled, sessionHasActiveWork]);

  // Check ?pair=XXXXXX on startup
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const pairParam = params.get('pair');
    if (pairParam) {
      const validated = normalizePairingCode(pairParam);
      if (validated.valid) {
        pendingUrlPairRef.current = validated.normalized;
      }
      params.delete('pair');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  const fetchNetworkInfo = useCallback(async () => {
    if (networkConfigRef.current.isStaticHost || signalingModeRef.current === 'p2p-cloud') {
      setNetworkInfo(null);
      return;
    }
    try {
      const res = await fetch('/api/network-info');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as NetworkInfo;
        setNetworkInfo(data);
      } else {
        setNetworkInfo(null);
      }
    } catch {
      setNetworkInfo(null);
    }
  }, []);

  const appendHistory = useCallback((entry: TransferHistoryEntry) => {
    setHistory((prev) => {
      const withoutDup = prev.filter((item) => item.id !== entry.id);
      const next = [entry, ...withoutDup].slice(0, 100);
      saveTransferHistory(next);
      return next;
    });
  }, []);

  const cleanupPeerConnection = useCallback(() => {
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        // ignore
      }
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (peerConnRef.current) {
      try {
        peerConnRef.current.close();
      } catch {
        // ignore
      }
      peerConnRef.current = null;
    }
    if (bcFallbackTimerRef.current !== null) {
      window.clearTimeout(bcFallbackTimerRef.current);
      bcFallbackTimerRef.current = null;
    }
    bcLinkedPeerIdRef.current = null;
    setP2pReady(false);
  }, []);

  const finalizeIncomingTransfer = useCallback(
    async (state: IncomingTransferState) => {
      if (state.finalized) return;
      state.finalized = true;

      const orderedParts: Uint8Array[] = [];
      for (let i = 0; i < state.totalChunks; i++) {
        const chunk = state.chunks[i];
        if (chunk) orderedParts.push(chunk);
      }

      const blob = new Blob(orderedParts as BlobPart[], {
        type: state.mimeType || 'application/octet-stream',
      });
      const downloadUrl = URL.createObjectURL(blob);
      const storedInDb = await storeReceivedBlob(state.id, blob);
      const now = Date.now();
      const totalDurationSec = Math.max(0.1, (now - state.startedAt) / 1000);
      const avgSpeed = state.size / totalDurationSec;

      setTransfers((prev) =>
        prev.map((item) =>
          item.id === state.id
            ? {
                ...item,
                status: 'completed',
                transferredBytes: state.size,
                speedBytesPerSec: avgSpeed,
                peakSpeedBytesPerSec: Math.max(state.peakSpeed, avgSpeed),
                etaText: 'Terminé',
                completedAt: now,
                downloadUrl,
                hasLocalBlob: storedInDb,
              }
            : item
        )
      );

      appendHistory({
        id: state.id,
        name: state.name,
        size: state.size,
        mimeType: state.mimeType,
        category: classifyFileCategory(state.name, state.mimeType),
        direction: 'receive',
        peerName: state.peerName,
        status: 'completed',
        averageSpeedBytesPerSec: avgSpeed,
        peakSpeedBytesPerSec: Math.max(state.peakSpeed, avgSpeed),
        transport: state.transport,
        timestamp: now,
        hasLocalBlob: storedInDb,
      });

      incomingRef.current.delete(state.id);
    },
    [appendHistory]
  );

  const handleIncomingBinaryFrame = useCallback(
    (buffer: ArrayBuffer | Uint8Array, transport: TransportChannel) => {
      try {
        const { transferId, chunkIndex, payload } = decodeBinaryChunkFrame(buffer);
        const state = incomingRef.current.get(transferId);
        if (!state || state.finalized) return;

        if (!state.chunks[chunkIndex]) {
          state.chunks[chunkIndex] = new Uint8Array(payload);
          state.receivedChunksCount += 1;
          state.receivedBytes += payload.byteLength;
          state.transport = transport;

          const now = Date.now();
          state.samples.push({ timestampMs: now, bytes: payload.byteLength });
          if (state.samples.length > 64) {
            state.samples = state.samples.filter((s) => s.timestampMs >= now - 1800);
          }

          const speed = computeSmoothedThroughput(state.samples, now, 1500);
          if (speed > state.peakSpeed) state.peakSpeed = speed;
          const remaining = Math.max(0, state.size - state.receivedBytes);
          const etaText = formatEta(remaining, speed);

          setTransfers((prev) =>
            prev.map((item) =>
              item.id === transferId
                ? {
                    ...item,
                    status: 'transferring',
                    transport,
                    transferredBytes: Math.min(state.size, state.receivedBytes),
                    speedBytesPerSec: speed,
                    peakSpeedBytesPerSec: state.peakSpeed,
                    etaText,
                  }
                : item
            )
          );
        }

        if (state.receivedChunksCount >= state.totalChunks || state.receivedBytes >= state.size) {
          void finalizeIncomingTransfer(state);
        }
      } catch {
        // ignore malformed binary frames
      }
    },
    [finalizeIncomingTransfer]
  );

  const handleProtocolControlMessage = useCallback(
    (msg: Record<string, unknown>, transport: TransportChannel) => {
      const type = String(msg.type || '');

      if (type === 'peer:hello') {
        const remote = msg.peer as PeerInfo | undefined;
        if (remote && remote.id) {
          setLinkedPeer(remote);
          setPairError(null);
        }
        return;
      }

      if (type === 'peer:rename') {
        const nextName = String(msg.name || '').trim();
        if (nextName && linkedPeerRef.current) {
          setLinkedPeer((prev) => (prev ? { ...prev, name: nextName } : prev));
        }
        return;
      }

      if (type === 'pair:disconnect' || type === 'pair:disconnected') {
        const fromId = String(msg.peerId || '');
        if (!fromId || linkedPeerRef.current?.id === fromId) {
          setLinkedPeer(null);
          cleanupPeerConnection();
        }
        return;
      }

      if (type === 'transfer:offer') {
        const transferId = String(msg.transferId || '');
        const name = String(msg.name || 'Fichier');
        const size = Number(msg.size || 0);
        const mimeType = String(msg.mimeType || 'application/octet-stream');
        const totalChunks = Math.max(1, Number(msg.totalChunks || 1));
        const fromPeerId = String(msg.fromPeerId || linkedPeerRef.current?.id || '');
        const peerName = String(msg.peerName || linkedPeerRef.current?.name || 'Appareil distant');

        const incoming: IncomingTransferState = {
          id: transferId,
          name,
          size,
          mimeType,
          totalChunks,
          chunks: new Array<Uint8Array | undefined>(totalChunks),
          receivedChunksCount: 0,
          receivedBytes: 0,
          startedAt: Date.now(),
          samples: [],
          peakSpeed: 0,
          peerId: fromPeerId,
          peerName,
          transport,
          finalized: false,
        };
        incomingRef.current.set(transferId, incoming);

        const newItem: TransferItem = {
          id: transferId,
          name,
          size,
          mimeType,
          category: classifyFileCategory(name, mimeType),
          direction: 'receive',
          peerId: fromPeerId,
          peerName,
          status: 'transferring',
          transferredBytes: 0,
          speedBytesPerSec: 0,
          peakSpeedBytesPerSec: 0,
          etaText: 'Démarrage...',
          transport,
          startedAt: incoming.startedAt,
        };

        setTransfers((prev) => [newItem, ...prev]);

        if (size === 0) {
          void finalizeIncomingTransfer(incoming);
        }
        return;
      }

      if (type === 'transfer:complete') {
        const transferId = String(msg.transferId || '');
        const state = incomingRef.current.get(transferId);
        if (state && !state.finalized && state.receivedChunksCount >= state.totalChunks) {
          void finalizeIncomingTransfer(state);
        }
        return;
      }

      if (type === 'transfer:cancel') {
        const transferId = String(msg.transferId || '');
        cancelledSetRef.current.add(transferId);
        incomingRef.current.delete(transferId);
        setTransfers((prev) =>
          prev.map((item) =>
            item.id === transferId ? { ...item, status: 'cancelled', etaText: 'Annulé' } : item
          )
        );
        return;
      }

      if (type === 'transfer:pause') {
        const transferId = String(msg.transferId || '');
        pausedSetRef.current.add(transferId);
        setTransfers((prev) =>
          prev.map((item) =>
            item.id === transferId && item.status === 'transferring'
              ? { ...item, status: 'paused', etaText: 'En pause' }
              : item
          )
        );
        return;
      }

      if (type === 'transfer:resume') {
        const transferId = String(msg.transferId || '');
        pausedSetRef.current.delete(transferId);
        setTransfers((prev) =>
          prev.map((item) =>
            item.id === transferId && item.status === 'paused'
              ? { ...item, status: 'transferring' }
              : item
          )
        );
      }
    },
    [cleanupPeerConnection, finalizeIncomingTransfer]
  );

  // Send JSON control message over active transport (PeerJS DataConnection, BroadcastChannel bridge, or local WS)
  const sendControlMessage = useCallback((payload: Record<string, unknown>) => {
    if (signalingModeRef.current === 'p2p-cloud') {
      if (peerConnRef.current?.open) {
        peerConnRef.current.send(payload);
      } else if (bcLinkedPeerIdRef.current && broadcastRef.current) {
        broadcastRef.current.postMessage({
          type: 'bc:control',
          targetPeerId: bcLinkedPeerIdRef.current,
          payload,
        });
      }
      return;
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // Attach PeerJS WebRTC DataConnection
  const attachPeerJsConnection = useCallback(
    (conn: DataConnection) => {
      if (peerConnRef.current && peerConnRef.current !== conn) {
        try {
          peerConnRef.current.close();
        } catch {
          // ignore
        }
      }
      peerConnRef.current = conn;
      setPairError(null);

      const resolveRemotePeer = (): PeerInfo => {
        const metaPeer = (conn.metadata as { peer?: PeerInfo } | undefined)?.peer;
        if (metaPeer?.id) return metaPeer;
        const remoteCode = fromPeerJsId(conn.peer);
        return {
          id: conn.peer,
          name: `Appareil ${remoteCode}`,
          os: 'other',
          isMobile: false,
          pairingCode: remoteCode,
          connectedAt: Date.now(),
        };
      };

      const onOpen = () => {
        if (bcFallbackTimerRef.current !== null) {
          window.clearTimeout(bcFallbackTimerRef.current);
          bcFallbackTimerRef.current = null;
        }
        bcLinkedPeerIdRef.current = null;
        const remotePeer = resolveRemotePeer();
        linkedPeerRef.current = remotePeer;
        setLinkedPeer(remotePeer);
        setP2pReady(true);
        setPairError(null);
        if (selfPeerRef.current) {
          conn.send({ type: 'peer:hello', peer: selfPeerRef.current });
        }
      };

      if (conn.open) {
        onOpen();
      } else {
        conn.on('open', onOpen);
      }

      conn.on('data', (data: unknown) => {
        if (data instanceof ArrayBuffer) {
          handleIncomingBinaryFrame(data, 'webrtc-p2p');
          return;
        }
        if (ArrayBuffer.isView(data)) {
          const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          handleIncomingBinaryFrame(view, 'webrtc-p2p');
          return;
        }
        if (data instanceof Blob) {
          void data.arrayBuffer().then((buf) => handleIncomingBinaryFrame(buf, 'webrtc-p2p'));
          return;
        }
        if (data && typeof data === 'object') {
          handleProtocolControlMessage(data as Record<string, unknown>, 'webrtc-p2p');
        }
      });

      conn.on('close', () => {
        if (peerConnRef.current === conn) {
          peerConnRef.current = null;
          setLinkedPeer(null);
          setP2pReady(false);
        }
      });

      conn.on('error', () => {
        if (peerConnRef.current === conn && !conn.open) {
          setPairError('Impossible d’établir la connexion WebRTC directe avec cet appareil.');
          peerConnRef.current = null;
          setLinkedPeer(null);
          setP2pReady(false);
        }
      });
    },
    [handleIncomingBinaryFrame, handleProtocolControlMessage]
  );

  // Attach native WebRTC DataChannel (used in local-ws mode)
  const attachDataChannel = useCallback(
    (dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer';
      dcRef.current = dc;

      dc.onopen = () => {
        setP2pReady(true);
      };
      dc.onclose = () => {
        setP2pReady(false);
      };
      dc.onerror = () => {
        setP2pReady(false);
      };
      dc.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          handleIncomingBinaryFrame(event.data, 'webrtc-p2p');
        } else if (event.data instanceof Blob) {
          void event.data.arrayBuffer().then((buf) => {
            handleIncomingBinaryFrame(buf, 'webrtc-p2p');
          });
        }
      };
    },
    [handleIncomingBinaryFrame]
  );

  const createWebRTCPeerConnection = useCallback(
    (targetPeerId: string, isInitiator: boolean) => {
      cleanupPeerConnection();
      if (typeof RTCPeerConnection === 'undefined') return;

      try {
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        pcRef.current = pc;

        pc.onicecandidate = (event) => {
          if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'webrtc:ice-candidate',
                targetPeerId,
                candidate: event.candidate.toJSON(),
              })
            );
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            setP2pReady(false);
          }
        };

        if (isInitiator) {
          const dc = pc.createDataChannel('aerodrop-highspeed', { ordered: true });
          attachDataChannel(dc);
          void pc
            .createOffer()
            .then((offer) => pc.setLocalDescription(offer))
            .then(() => {
              if (pc.localDescription && wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(
                  JSON.stringify({
                    type: 'webrtc:offer',
                    targetPeerId,
                    sdp: pc.localDescription,
                  })
                );
              }
            })
            .catch(() => {
              setP2pReady(false);
            });
        } else {
          pc.ondatachannel = (event) => {
            attachDataChannel(event.channel);
          };
        }
      } catch {
        setP2pReady(false);
      }
    },
    [attachDataChannel, cleanupPeerConnection]
  );

  // Establish signaling transport (local Node WebSocket when available, or serverless PeerJS P2P)
  useEffect(() => {
    unmountedRef.current = false;
    let bcPruneTimer: number | null = null;
    let bcPresenceTimer: number | null = null;

    const cleanupBroadcast = () => {
      if (bcPruneTimer !== null) window.clearInterval(bcPruneTimer);
      if (bcPresenceTimer !== null) window.clearInterval(bcPresenceTimer);
      if (broadcastRef.current) {
        try {
          broadcastRef.current.postMessage({ type: 'bye', peerId: peerIdRef.current });
          broadcastRef.current.close();
        } catch {
          // ignore
        }
        broadcastRef.current = null;
      }
    };

    const startPeerJsMode = () => {
      if (unmountedRef.current) return;
      signalingModeRef.current = 'p2p-cloud';
      setSignalingMode('p2p-cloud');
      setNetworkInfo(null);
      setBackendStatus('connecting');
      setBackendError(null);

      // Same-browser tab discovery via BroadcastChannel (zero server needed)
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const bc = new BroadcastChannel('aerodrop-peers-v1');
          broadcastRef.current = bc;
          const syncNearbyFromTabs = () => {
            const now = Date.now();
            const list: PeerInfo[] = [];
            for (const [id, entry] of tabPresenceRef.current.entries()) {
              if (now - entry.lastSeen > 12_000) {
                tabPresenceRef.current.delete(id);
              } else {
                list.push(entry.peer);
              }
            }
            setNearbyPeers(list);
          };

          bc.onmessage = (ev) => {
            const msg = ev.data as {
              type?: string;
              peer?: PeerInfo;
              peerId?: string;
              targetPeerId?: string;
              fromPeer?: PeerInfo;
              payload?: Record<string, unknown>;
              frame?: Uint8Array;
            } | null;
            if (!msg) return;
            if (msg.type === 'presence' && msg.peer && msg.peer.id !== peerIdRef.current) {
              tabPresenceRef.current.set(msg.peer.id, {
                peer: msg.peer,
                lastSeen: Date.now(),
              });
              syncNearbyFromTabs();
            } else if (msg.type === 'discover' && selfPeerRef.current) {
              bc.postMessage({ type: 'presence', peer: selfPeerRef.current });
            } else if (msg.type === 'bye' && msg.peerId) {
              tabPresenceRef.current.delete(msg.peerId);
              if (bcLinkedPeerIdRef.current === msg.peerId) {
                bcLinkedPeerIdRef.current = null;
                setLinkedPeer(null);
                setP2pReady(false);
              }
              syncNearbyFromTabs();
            } else if (
              msg.type === 'bc:pair' &&
              msg.targetPeerId === peerIdRef.current &&
              msg.fromPeer &&
              !peerConnRef.current?.open
            ) {
              bcLinkedPeerIdRef.current = msg.fromPeer.id;
              linkedPeerRef.current = msg.fromPeer;
              setLinkedPeer(msg.fromPeer);
              setP2pReady(true);
              setPairError(null);
              if (selfPeerRef.current) {
                bc.postMessage({
                  type: 'bc:pair-ack',
                  targetPeerId: msg.fromPeer.id,
                  fromPeer: selfPeerRef.current,
                });
              }
            } else if (
              msg.type === 'bc:pair-ack' &&
              msg.targetPeerId === peerIdRef.current &&
              msg.fromPeer &&
              !peerConnRef.current?.open
            ) {
              bcLinkedPeerIdRef.current = msg.fromPeer.id;
              linkedPeerRef.current = msg.fromPeer;
              setLinkedPeer(msg.fromPeer);
              setP2pReady(true);
              setPairError(null);
            } else if (
              msg.type === 'bc:control' &&
              msg.targetPeerId === peerIdRef.current &&
              msg.payload
            ) {
              handleProtocolControlMessage(msg.payload, 'webrtc-p2p');
            } else if (
              msg.type === 'bc:chunk' &&
              msg.targetPeerId === peerIdRef.current &&
              msg.frame
            ) {
              handleIncomingBinaryFrame(msg.frame, 'webrtc-p2p');
            } else if (
              msg.type === 'bc:disconnect' &&
              msg.targetPeerId === peerIdRef.current
            ) {
              bcLinkedPeerIdRef.current = null;
              setLinkedPeer(null);
              setP2pReady(false);
            }
          };

          bcPresenceTimer = window.setInterval(() => {
            if (selfPeerRef.current && broadcastRef.current) {
              broadcastRef.current.postMessage({
                type: 'presence',
                peer: selfPeerRef.current,
              });
            }
          }, 4000);
          bcPruneTimer = window.setInterval(syncNearbyFromTabs, 5000);
        } catch {
          // BroadcastChannel optional
        }
      }

      const initPeer = (desiredCode: string, retryCount = 0) => {
        if (unmountedRef.current) return;
        if (peerJsRef.current) {
          try {
            peerJsRef.current.destroy();
          } catch {
            // ignore
          }
          peerJsRef.current = null;
        }

        const peer = new Peer(toPeerJsId(desiredCode), {
          debug: 0,
          secure: true,
          config: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' },
            ],
          },
        });
        peerJsRef.current = peer;

        peer.on('open', (assignedId) => {
          if (unmountedRef.current) return;
          const activeCode = fromPeerJsId(assignedId);
          saveSessionPairingCode(activeCode);

          const self: PeerInfo = {
            id: peerIdRef.current,
            name: deviceNameRef.current,
            os: deviceProfileRef.current.os,
            isMobile: deviceProfileRef.current.isMobile,
            pairingCode: activeCode,
            connectedAt: Date.now(),
          };
          selfPeerRef.current = self;
          setSelfPeer(self);
          setWsConnected(true);
          setBackendStatus('online');
          setBackendError(null);

          try {
            broadcastRef.current?.postMessage({ type: 'presence', peer: self });
            broadcastRef.current?.postMessage({ type: 'discover' });
          } catch {
            // ignore
          }

          if (pendingUrlPairRef.current) {
            const targetCode = pendingUrlPairRef.current;
            pendingUrlPairRef.current = null;
            if (targetCode !== activeCode) {
              const conn = peer.connect(toPeerJsId(targetCode), {
                reliable: true,
                metadata: { peer: self },
              });
              attachPeerJsConnection(conn);
            }
          }
        });

        peer.on('connection', (conn) => {
          attachPeerJsConnection(conn);
        });

        peer.on('disconnected', () => {
          if (!unmountedRef.current && !peer.destroyed) {
            setWsConnected(false);
            try {
              peer.reconnect();
            } catch {
              // ignore
            }
          }
        });

        peer.on('error', (err) => {
          if (unmountedRef.current) return;
          const errType = (err as { type?: string }).type || '';
          if (errType === 'unavailable-id' && retryCount < 4) {
            const freshCode = generatePairingCode();
            saveSessionPairingCode(freshCode);
            initPeer(freshCode, retryCount + 1);
            return;
          }
          if (errType === 'peer-unavailable') {
            setPairError('Aucun appareil connecté avec ce code de jumelage.');
            if (peerConnRef.current && !peerConnRef.current.open) {
              peerConnRef.current = null;
              setLinkedPeer(null);
              setP2pReady(false);
            }
            return;
          }
          setWsConnected(false);
          setBackendStatus('unavailable');
          setBackendError(
            "Signalisation WebRTC P2P inaccessible. Vérifiez votre accès Internet pour le jumelage initial (le transfert s'effectue ensuite directement en Wi-Fi)."
          );
        });
      };

      initPeer(getOrCreateSessionPairingCode());
    };

    const startLocalWsMode = (wsUrl: string) => {
      if (unmountedRef.current) return;
      signalingModeRef.current = 'local-ws';
      setSignalingMode('local-ws');
      void fetchNetworkInfo();

      const connect = () => {
        if (unmountedRef.current) return;
        setBackendStatus((prev) => (prev === 'online' ? 'online' : 'connecting'));

        let ws: WebSocket;
        try {
          ws = new WebSocket(wsUrl);
        } catch {
          startPeerJsMode();
          return;
        }

        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        ws.onopen = () => {
          hasEverConnectedWsRef.current = true;
          setWsConnected(true);
          setBackendStatus('online');
          setBackendError(null);
          ws.send(
            JSON.stringify({
              type: 'peer:register',
              id: peerIdRef.current,
              name: deviceNameRef.current,
              os: deviceProfileRef.current.os,
              isMobile: deviceProfileRef.current.isMobile,
            })
          );
        };

        ws.onmessage = async (event) => {
          if (event.data instanceof ArrayBuffer) {
            handleIncomingBinaryFrame(event.data, 'ws-binary');
            return;
          }
          if (event.data instanceof Blob) {
            const buf = await event.data.arrayBuffer();
            handleIncomingBinaryFrame(buf, 'ws-binary');
            return;
          }

          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          const type = String(msg.type || '');

          if (type === 'peer:registered') {
            const self = msg.self as PeerInfo;
            selfPeerRef.current = self;
            setSelfPeer(self);
            if (pendingUrlPairRef.current) {
              const targetCode = pendingUrlPairRef.current;
              pendingUrlPairRef.current = null;
              if (targetCode !== self.pairingCode) {
                ws.send(JSON.stringify({ type: 'pair:by-code', code: targetCode }));
              }
            }
            return;
          }

          if (type === 'peers:list') {
            const list = (msg.peers as PeerInfo[]) || [];
            setNearbyPeers(list);
            if (linkedPeerRef.current && !list.some((p) => p.id === linkedPeerRef.current?.id)) {
              setLinkedPeer(null);
              cleanupPeerConnection();
            }
            return;
          }

          if (type === 'pair:error') {
            setPairError(String(msg.message || 'Impossible de jumeler cet appareil.'));
            return;
          }

          if (type === 'pair:linked') {
            const peer = msg.peer as PeerInfo;
            const initiator = Boolean(msg.initiator);
            setPairError(null);
            setLinkedPeer(peer);
            createWebRTCPeerConnection(peer.id, initiator);
            return;
          }

          if (type === 'webrtc:offer') {
            const fromId = String(msg.fromPeerId || '');
            const sdp = msg.sdp as RTCSessionDescriptionInit;
            if (!pcRef.current) {
              createWebRTCPeerConnection(fromId, false);
            }
            const pc = pcRef.current;
            if (pc && sdp) {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(sdp));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                ws.send(
                  JSON.stringify({
                    type: 'webrtc:answer',
                    targetPeerId: fromId,
                    sdp: pc.localDescription,
                  })
                );
              } catch {
                setP2pReady(false);
              }
            }
            return;
          }

          if (type === 'webrtc:answer') {
            const sdp = msg.sdp as RTCSessionDescriptionInit;
            const pc = pcRef.current;
            if (pc && sdp) {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(sdp));
              } catch {
                setP2pReady(false);
              }
            }
            return;
          }

          if (type === 'webrtc:ice-candidate') {
            const candidate = msg.candidate as RTCIceCandidateInit;
            const pc = pcRef.current;
            if (pc && candidate) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
              } catch {
                // ignore late ICE candidate errors
              }
            }
            return;
          }

          handleProtocolControlMessage(msg, 'ws-binary');
        };

        ws.onerror = () => {
          setWsConnected(false);
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (!hasEverConnectedWsRef.current) {
            // Fall back cleanly to serverless PeerJS if local WS cannot connect
            startPeerJsMode();
            return;
          }
          if (!unmountedRef.current) {
            reconnectTimerRef.current = window.setTimeout(connect, 2500);
          }
        };
      };

      connect();
    };

    const bootstrap = async () => {
      const { initialMode, localWsUrl } = networkConfigRef.current;
      if (initialMode === 'p2p-cloud' || !localWsUrl) {
        startPeerJsMode();
        return;
      }

      // Probe local Node server before opening WebSocket (avoids 404/WS errors in static vite preview)
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1200);
      try {
        const res = await fetch('/api/health', { signal: controller.signal });
        window.clearTimeout(timeout);
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean };
          if (data?.ok) {
            startLocalWsMode(localWsUrl);
            return;
          }
        }
      } catch {
        window.clearTimeout(timeout);
      }

      startPeerJsMode();
    };

    void bootstrap();

    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      cleanupBroadcast();
      cleanupPeerConnection();
      wsRef.current?.close();
      if (peerJsRef.current) {
        try {
          peerJsRef.current.destroy();
        } catch {
          // ignore
        }
        peerJsRef.current = null;
      }
    };
  }, [
    attachPeerJsConnection,
    cleanupPeerConnection,
    createWebRTCPeerConnection,
    fetchNetworkInfo,
    handleIncomingBinaryFrame,
    handleProtocolControlMessage,
    reconnectAttempt,
  ]);

  const updateDeviceName = useCallback((nextName: string) => {
    const trimmed = nextName.trim().slice(0, 40);
    if (!trimmed) return;
    setDeviceNameState(trimmed);
    deviceNameRef.current = trimmed;
    saveDeviceName(trimmed);

    if (selfPeerRef.current) {
      const updated = { ...selfPeerRef.current, name: trimmed };
      selfPeerRef.current = updated;
      setSelfPeer(updated);
      try {
        broadcastRef.current?.postMessage({ type: 'presence', peer: updated });
      } catch {
        // ignore
      }
    }

    if (signalingModeRef.current === 'p2p-cloud') {
      if (peerConnRef.current?.open) {
        peerConnRef.current.send({ type: 'peer:rename', name: trimmed });
      }
    } else if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'peer:rename', name: trimmed }));
    }
  }, []);

  const pairByCode = useCallback(
    (rawCode: string): { ok: boolean; error?: string } => {
      const validation = normalizePairingCode(rawCode);
      if (!validation.valid) {
        setPairError(validation.error || 'Code invalide.');
        return { ok: false, error: validation.error };
      }

      if (signalingModeRef.current === 'p2p-cloud') {
        const peer = peerJsRef.current;
        if (!peer || !peer.open) {
          const msg = 'Connexion P2P en cours d’initialisation. Réessayez dans un instant.';
          setPairError(msg);
          return { ok: false, error: msg };
        }
        if (selfPeerRef.current?.pairingCode === validation.normalized) {
          const msg = 'Impossible de jumeler cet appareil avec lui-même.';
          setPairError(msg);
          return { ok: false, error: msg };
        }
        setPairError(null);
        const conn = peer.connect(toPeerJsId(validation.normalized), {
          reliable: true,
          metadata: { peer: selfPeerRef.current },
        });
        attachPeerJsConnection(conn);

        // If target is another tab in this same browser and WebRTC UDP ICE is blocked, fall back to direct BroadcastChannel bridge
        const localTabMatch = Array.from(tabPresenceRef.current.values()).find(
          (entry) => entry.peer.pairingCode === validation.normalized
        );
        if (bcFallbackTimerRef.current !== null) {
          window.clearTimeout(bcFallbackTimerRef.current);
        }
        if (localTabMatch && broadcastRef.current) {
          bcFallbackTimerRef.current = window.setTimeout(() => {
            if (!conn.open && !unmountedRef.current && broadcastRef.current && selfPeerRef.current) {
              bcLinkedPeerIdRef.current = localTabMatch.peer.id;
              linkedPeerRef.current = localTabMatch.peer;
              setLinkedPeer(localTabMatch.peer);
              setP2pReady(true);
              broadcastRef.current.postMessage({
                type: 'bc:pair',
                targetPeerId: localTabMatch.peer.id,
                fromPeer: selfPeerRef.current,
              });
            }
          }, 1200);
        }
        return { ok: true };
      }

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        const msg = 'Connexion réseau indisponible. Réessayez dans un instant.';
        setPairError(msg);
        return { ok: false, error: msg };
      }
      setPairError(null);
      wsRef.current.send(JSON.stringify({ type: 'pair:by-code', code: validation.normalized }));
      return { ok: true };
    },
    [attachPeerJsConnection]
  );

  const pairById = useCallback(
    (targetPeerId: string) => {
      if (signalingModeRef.current === 'p2p-cloud') {
        const target = nearbyPeersRef.current.find((p) => p.id === targetPeerId);
        if (target?.pairingCode) {
          pairByCode(target.pairingCode);
        } else {
          setPairError('Cet appareil n’est plus joignable.');
        }
        return;
      }

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setPairError('Connexion locale indisponible.');
        return;
      }
      setPairError(null);
      wsRef.current.send(JSON.stringify({ type: 'pair:by-id', targetPeerId }));
    },
    [pairByCode]
  );

  const disconnectPeer = useCallback(() => {
    const target = linkedPeerRef.current;
    if (signalingModeRef.current === 'p2p-cloud') {
      if (peerConnRef.current?.open && selfPeerRef.current) {
        try {
          peerConnRef.current.send({ type: 'pair:disconnect', peerId: selfPeerRef.current.id });
        } catch {
          // ignore
        }
      }
      if (bcLinkedPeerIdRef.current && broadcastRef.current) {
        try {
          broadcastRef.current.postMessage({
            type: 'bc:disconnect',
            targetPeerId: bcLinkedPeerIdRef.current,
          });
        } catch {
          // ignore
        }
      }
    } else if (target && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'pair:disconnect', targetPeerId: target.id }));
    }
    setLinkedPeer(null);
    cleanupPeerConnection();
  }, [cleanupPeerConnection]);

  const sendSingleFile = useCallback(
    async (transferId: string, file: File, peer: PeerInfo) => {
      const isPeerJs = signalingModeRef.current === 'p2p-cloud';
      const peerConn = peerConnRef.current;
      const ws = wsRef.current;

      if (isPeerJs) {
        const deadline = Date.now() + 8000;
        while (
          peerConnRef.current &&
          !peerConnRef.current.open &&
          !bcLinkedPeerIdRef.current &&
          Date.now() < deadline
        ) {
          if (cancelledSetRef.current.has(transferId)) return;
          await new Promise((r) => setTimeout(r, 80));
        }
        const openConn = peerConnRef.current;
        const bcPeerId = bcLinkedPeerIdRef.current;
        if ((!openConn || !openConn.open) && !bcPeerId) {
          setTransfers((prev) =>
            prev.map((item) =>
              item.id === transferId
                ? { ...item, status: 'error', errorMessage: 'Connexion WebRTC P2P perdue' }
                : item
            )
          );
          return;
        }
      } else if (!ws || ws.readyState !== WebSocket.OPEN) {
        setTransfers((prev) =>
          prev.map((item) =>
            item.id === transferId
              ? { ...item, status: 'error', errorMessage: 'Connexion perdue' }
              : item
          )
        );
        return;
      }

      const totalChunks = Math.max(1, Math.ceil(file.size / TRANSFER_CHUNK_SIZE));
      const useWebRTC = isPeerJs || dcRef.current?.readyState === 'open';
      const activeTransport: TransportChannel = useWebRTC ? 'webrtc-p2p' : 'ws-binary';
      const startedAt = Date.now();

      setTransfers((prev) =>
        prev.map((item) =>
          item.id === transferId
            ? {
                ...item,
                peerId: peer.id,
                peerName: peer.name,
                status: 'transferring',
                transport: activeTransport,
                startedAt,
                etaText: 'Envoi...',
              }
            : item
        )
      );

      const offerPayload = {
        type: 'transfer:offer',
        targetPeerId: peer.id,
        fromPeerId: selfPeerRef.current?.id || peerIdRef.current,
        transferId,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        totalChunks,
        peerName: deviceNameRef.current,
      };

      if (isPeerJs) {
        if (peerConnRef.current?.open) {
          peerConnRef.current.send(offerPayload);
        } else if (bcLinkedPeerIdRef.current && broadcastRef.current) {
          broadcastRef.current.postMessage({
            type: 'bc:control',
            targetPeerId: bcLinkedPeerIdRef.current,
            payload: offerPayload,
          });
        }
      } else {
        ws!.send(JSON.stringify(offerPayload));
      }

      let sentBytes = 0;
      let peakSpeed = 0;
      let samples: ThroughputSample[] = [];
      let lastUiUpdate = 0;

      for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
        if (cancelledSetRef.current.has(transferId)) {
          return;
        }

        while (pausedSetRef.current.has(transferId)) {
          if (cancelledSetRef.current.has(transferId)) return;
          await new Promise((r) => setTimeout(r, 120));
        }

        const start = chunkIdx * TRANSFER_CHUNK_SIZE;
        const end = Math.min(file.size, start + TRANSFER_CHUNK_SIZE);
        const sliceBuffer =
          file.size === 0 ? new ArrayBuffer(0) : await file.slice(start, end).arrayBuffer();
        const frame = encodeBinaryChunkFrame(transferId, chunkIdx, new Uint8Array(sliceBuffer));

        if (isPeerJs) {
          const activeConn = peerConnRef.current;
          const bcTarget = bcLinkedPeerIdRef.current;
          if (activeConn && activeConn.open) {
            while (
              (activeConn.dataChannel?.bufferedAmount ?? 0) > 4 * 1024 * 1024 ||
              ((activeConn as unknown as { bufferSize?: number }).bufferSize ?? 0) > 24
            ) {
              if (cancelledSetRef.current.has(transferId) || !activeConn.open) return;
              await new Promise((r) => setTimeout(r, 15));
            }
            activeConn.send(frame);
          } else if (bcTarget && broadcastRef.current) {
            broadcastRef.current.postMessage({
              type: 'bc:chunk',
              targetPeerId: bcTarget,
              frame,
            });
            if (chunkIdx % 4 === 3) {
              await new Promise((r) => setTimeout(r, 2));
            }
          } else {
            setTransfers((prev) =>
              prev.map((item) =>
                item.id === transferId
                  ? { ...item, status: 'error', errorMessage: 'Connexion WebRTC P2P interrompue' }
                  : item
              )
            );
            return;
          }
        } else {
          const dc = dcRef.current;
          if (dc && dc.readyState === 'open') {
            while (dc.bufferedAmount > 4 * 1024 * 1024) {
              if (cancelledSetRef.current.has(transferId)) return;
              await new Promise((r) => setTimeout(r, 15));
            }
            dc.send(
              frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength) as ArrayBuffer
            );
          } else if (ws && ws.readyState === WebSocket.OPEN) {
            while (ws.bufferedAmount > 6 * 1024 * 1024) {
              if (cancelledSetRef.current.has(transferId)) return;
              await new Promise((r) => setTimeout(r, 15));
            }
            ws.send(
              frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength) as ArrayBuffer
            );
          } else {
            setTransfers((prev) =>
              prev.map((item) =>
                item.id === transferId
                  ? { ...item, status: 'error', errorMessage: 'Connexion interrompue' }
                  : item
              )
            );
            return;
          }
        }

        const chunkBytes = end - start;
        sentBytes += chunkBytes;
        const now = Date.now();
        samples.push({ timestampMs: now, bytes: chunkBytes });
        if (samples.length > 64) {
          samples = samples.filter((s) => s.timestampMs >= now - 1800);
        }

        if (now - lastUiUpdate >= 80 || chunkIdx === totalChunks - 1) {
          lastUiUpdate = now;
          const speed = computeSmoothedThroughput(samples, now, 1500);
          if (speed > peakSpeed) peakSpeed = speed;
          const remaining = Math.max(0, file.size - sentBytes);
          const etaText = formatEta(remaining, speed);

          setTransfers((prev) =>
            prev.map((item) =>
              item.id === transferId
                ? {
                    ...item,
                    transferredBytes: sentBytes,
                    speedBytesPerSec: speed,
                    peakSpeedBytesPerSec: peakSpeed,
                    etaText,
                    transport:
                      isPeerJs || dcRef.current?.readyState === 'open' ? 'webrtc-p2p' : 'ws-binary',
                  }
                : item
            )
          );
        }
      }

      if (isPeerJs) {
        if (peerConnRef.current?.open) {
          peerConnRef.current.send({ type: 'transfer:complete', transferId });
        } else if (bcLinkedPeerIdRef.current && broadcastRef.current) {
          broadcastRef.current.postMessage({
            type: 'bc:control',
            targetPeerId: bcLinkedPeerIdRef.current,
            payload: { type: 'transfer:complete', transferId },
          });
        }
      } else if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'transfer:complete',
            targetPeerId: peer.id,
            transferId,
          })
        );
      }

      const completedAt = Date.now();
      const totalSec = Math.max(0.1, (completedAt - startedAt) / 1000);
      const avgSpeed = file.size / totalSec;

      setTransfers((prev) =>
        prev.map((item) =>
          item.id === transferId
            ? {
                ...item,
                status: 'completed',
                transferredBytes: file.size,
                speedBytesPerSec: avgSpeed,
                peakSpeedBytesPerSec: Math.max(peakSpeed, avgSpeed),
                etaText: 'Terminé',
                completedAt,
              }
            : item
        )
      );

      appendHistory({
        id: transferId,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        category: classifyFileCategory(file.name, file.type),
        direction: 'send',
        peerName: peer.name,
        status: 'completed',
        averageSpeedBytesPerSec: avgSpeed,
        peakSpeedBytesPerSec: Math.max(peakSpeed, avgSpeed),
        transport: activeTransport,
        timestamp: completedAt,
      });

      queuedFilesRef.current.delete(transferId);
    },
    [appendHistory]
  );

  const enqueueFiles = useCallback(
    (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const peer = linkedPeerRef.current;
      const newItems: TransferItem[] = [];

      for (const file of files) {
        const id = `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        queuedFilesRef.current.set(id, { id, file });
        newItems.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
          category: classifyFileCategory(file.name, file.type),
          direction: 'send',
          peerId: peer?.id || '',
          peerName: peer?.name || 'En attente de jumelage',
          status: 'queued',
          transferredBytes: 0,
          speedBytesPerSec: 0,
          peakSpeedBytesPerSec: 0,
          etaText: peer ? 'Prêt' : 'Connectez un appareil',
          transport: p2pReady ? 'webrtc-p2p' : 'ws-binary',
          startedAt: Date.now(),
        });
      }

      setTransfers((prev) => [...newItems, ...prev]);

      if (peer) {
        void (async () => {
          for (const item of newItems) {
            const entry = queuedFilesRef.current.get(item.id);
            if (entry && linkedPeerRef.current) {
              await sendSingleFile(entry.id, entry.file, linkedPeerRef.current);
            }
          }
        })();
      }
    },
    [p2pReady, sendSingleFile]
  );

  const sendQueuedFiles = useCallback(() => {
    const peer = linkedPeerRef.current;
    if (!peer) return;
    const queuedEntries = Array.from(queuedFilesRef.current.values());
    if (queuedEntries.length === 0) return;

    void (async () => {
      for (const entry of queuedEntries) {
        if (!linkedPeerRef.current) break;
        await sendSingleFile(entry.id, entry.file, linkedPeerRef.current);
      }
    })();
  }, [sendSingleFile]);

  const pauseTransfer = useCallback(
    (transferId: string) => {
      pausedSetRef.current.add(transferId);
      setTransfers((prev) =>
        prev.map((item) =>
          item.id === transferId ? { ...item, status: 'paused', etaText: 'En pause' } : item
        )
      );
      const peer = linkedPeerRef.current;
      if (peer) {
        sendControlMessage({ type: 'transfer:pause', targetPeerId: peer.id, transferId });
      }
    },
    [sendControlMessage]
  );

  const resumeTransfer = useCallback(
    (transferId: string) => {
      pausedSetRef.current.delete(transferId);
      setTransfers((prev) =>
        prev.map((item) =>
          item.id === transferId ? { ...item, status: 'transferring', etaText: 'Reprise...' } : item
        )
      );
      const peer = linkedPeerRef.current;
      if (peer) {
        sendControlMessage({ type: 'transfer:resume', targetPeerId: peer.id, transferId });
      }
    },
    [sendControlMessage]
  );

  const cancelTransfer = useCallback(
    (transferId: string) => {
      cancelledSetRef.current.add(transferId);
      pausedSetRef.current.delete(transferId);
      queuedFilesRef.current.delete(transferId);
      incomingRef.current.delete(transferId);
      setTransfers((prev) =>
        prev.map((item) =>
          item.id === transferId ? { ...item, status: 'cancelled', etaText: 'Annulé' } : item
        )
      );
      const peer = linkedPeerRef.current;
      if (peer) {
        sendControlMessage({ type: 'transfer:cancel', targetPeerId: peer.id, transferId });
      }
    },
    [sendControlMessage]
  );

  const removeTransferItem = useCallback((transferId: string) => {
    queuedFilesRef.current.delete(transferId);
    setTransfers((prev) => {
      const target = prev.find((t) => t.id === transferId);
      if (target?.downloadUrl) {
        URL.revokeObjectURL(target.downloadUrl);
      }
      return prev.filter((t) => t.id !== transferId);
    });
  }, []);

  const clearCompletedTransfers = useCallback(() => {
    setTransfers((prev) => {
      for (const item of prev) {
        if ((item.status === 'completed' || item.status === 'cancelled') && item.downloadUrl) {
          URL.revokeObjectURL(item.downloadUrl);
        }
      }
      return prev.filter(
        (t) => t.status === 'transferring' || t.status === 'paused' || t.status === 'queued'
      );
    });
  }, []);

  const downloadFromHistory = useCallback(async (entry: TransferHistoryEntry) => {
    const blob = await getReceivedBlob(entry.id);
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }, []);

  const clearHistory = useCallback(async () => {
    setHistory([]);
    saveTransferHistory([]);
    await clearAllStoredBlobs();
  }, []);

  const pauseAllTransfers = useCallback(() => {
    setTransfers((prev) =>
      prev.map((item) => {
        if (item.status === 'transferring') {
          pausedSetRef.current.add(item.id);
          const peer = linkedPeerRef.current;
          if (peer) {
            sendControlMessage({ type: 'transfer:pause', targetPeerId: peer.id, transferId: item.id });
          }
          return { ...item, status: 'paused', etaText: 'En pause' };
        }
        return item;
      })
    );
  }, [sendControlMessage]);

  const resumeAllTransfers = useCallback(() => {
    setTransfers((prev) =>
      prev.map((item) => {
        if (item.status === 'paused') {
          pausedSetRef.current.delete(item.id);
          const peer = linkedPeerRef.current;
          if (peer) {
            sendControlMessage({ type: 'transfer:resume', targetPeerId: peer.id, transferId: item.id });
          }
          return { ...item, status: 'transferring', etaText: 'Reprise...' };
        }
        return item;
      })
    );
  }, [sendControlMessage]);

  const stopAllTransfers = useCallback(() => {
    setTransfers((prev) =>
      prev.map((item) => {
        if (item.status === 'transferring' || item.status === 'paused' || item.status === 'queued') {
          cancelledSetRef.current.add(item.id);
          pausedSetRef.current.delete(item.id);
          queuedFilesRef.current.delete(item.id);
          incomingRef.current.delete(item.id);
          const peer = linkedPeerRef.current;
          if (peer) {
            sendControlMessage({ type: 'transfer:cancel', targetPeerId: peer.id, transferId: item.id });
          }
          return { ...item, status: 'cancelled', etaText: 'Stoppé par utilisateur' };
        }
        return item;
      })
    );
  }, [sendControlMessage]);

  const retryConnection = useCallback(() => {
    setBackendError(null);
    setBackendStatus('connecting');
    setReconnectAttempt((prev) => prev + 1);
  }, []);

  return {
    deviceName,
    updateDeviceName,
    deviceProfile: deviceProfileRef.current,
    wsConnected,
    signalingMode,
    backendStatus,
    backendError,
    retryConnection,
    basePath: networkConfigRef.current.basePath,
    selfPeer,
    nearbyPeers,
    linkedPeer,
    p2pReady,
    pairError,
    clearPairError: () => setPairError(null),
    networkInfo,
    refreshNetworkInfo: fetchNetworkInfo,
    transfers,
    history,
    keepAwakeEnabled,
    setKeepAwakeEnabled,
    wakeLockActive,
    sessionElapsedSeconds,
    sessionHasActiveWork,
    pairByCode,
    pairById,
    disconnectPeer,
    enqueueFiles,
    sendQueuedFiles,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    pauseAllTransfers,
    resumeAllTransfers,
    stopAllTransfers,
    removeTransferItem,
    clearCompletedTransfers,
    downloadFromHistory,
    clearHistory,
  };
}
