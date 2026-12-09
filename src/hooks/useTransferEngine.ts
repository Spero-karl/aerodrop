import { useCallback, useEffect, useRef, useState } from 'react';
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
  buildApiUrl,
  getRuntimeBackendConfig,
  type BackendStatus,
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

export function useTransferEngine() {
  const deviceProfileRef = useRef(
    detectDeviceProfile(typeof navigator !== 'undefined' ? navigator.userAgent : '')
  );
  const peerIdRef = useRef<string>(getOrCreatePeerId());

  const backendConfigRef = useRef(getRuntimeBackendConfig());
  const [backendStatus, setBackendStatus] = useState<BackendStatus>(() =>
    backendConfigRef.current.isStaticWithoutBackend ? 'unconfigured' : 'connecting'
  );
  const [backendError, setBackendError] = useState<string | null>(() =>
    backendConfigRef.current.isStaticWithoutBackend
      ? "Le serveur de signalisation Node.js/WebSocket n'est pas configuré pour cet hébergement statique (GitHub Pages). Déployez le backend et renseignez VITE_API_URL / VITE_WS_URL."
      : null
  );
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const [deviceName, setDeviceNameState] = useState<string>(() =>
    getSavedDeviceName(deviceProfileRef.current.label)
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [selfPeer, setSelfPeer] = useState<PeerInfo | null>(null);
  const [nearbyPeers, setNearbyPeers] = useState<PeerInfo[]>([]);
  const [linkedPeer, setLinkedPeer] = useState<PeerInfo | null>(null);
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
  const linkedPeerRef = useRef<PeerInfo | null>(null);
  const queuedFilesRef = useRef<Map<string, OutgoingQueuedFile>>(new Map());
  const incomingRef = useRef<Map<string, IncomingTransferState>>(new Map());
  const pausedSetRef = useRef<Set<string>>(new Set());
  const cancelledSetRef = useRef<Set<string>>(new Set());
  const pendingUrlPairRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);
  const hasEverConnectedWsRef = useRef(false);

  useEffect(() => {
    linkedPeerRef.current = linkedPeer;
  }, [linkedPeer]);

  // WebSocket 15s heartbeat to keep long 5-hour background sessions alive
  useEffect(() => {
    if (!wsConnected) return;
    const timer = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ws:ping' }));
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [wsConnected]);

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
    const endpoint = buildApiUrl(backendConfigRef.current.apiBaseUrl, '/api/network-info');
    if (!endpoint) {
      setNetworkInfo(null);
      return;
    }
    try {
      const res = await fetch(endpoint);
      if (res.ok) {
        const data = (await res.json()) as NetworkInfo;
        setNetworkInfo(data);
      } else {
        setBackendStatus((prev) => (prev === 'online' ? prev : 'unavailable'));
        setBackendError(
          `Le backend AeroDrop a répondu avec l'erreur HTTP ${res.status}. Vérifiez que le serveur Node.js est démarré.`
        );
      }
    } catch {
      setBackendStatus((prev) => (prev === 'online' ? prev : 'unavailable'));
      setBackendError(
        'Impossible de joindre le serveur backend AeroDrop. Vérifiez votre connexion ou l’URL du serveur.'
      );
    }
  }, []);

  useEffect(() => {
    void fetchNetworkInfo();
  }, [fetchNetworkInfo, reconnectAttempt]);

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
    (buffer: ArrayBuffer, transport: TransportChannel) => {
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
        // Prefer local host candidates (Wi-Fi / Hotspot LAN) with zero external dependency;
        // add standard STUN fallback only if needed across routed subnets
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

  // Establish WebSocket signaling & binary transport link
  useEffect(() => {
    unmountedRef.current = false;
    const { wsUrl } = backendConfigRef.current;

    if (!wsUrl) {
      setWsConnected(false);
      setBackendStatus('unconfigured');
      setBackendError(
        "Le serveur de signalisation Node.js/WebSocket n'est pas configuré pour cet hébergement statique (GitHub Pages). Déployez le backend et renseignez VITE_API_URL / VITE_WS_URL."
      );
      return;
    }

    const connect = () => {
      if (unmountedRef.current) return;
      setBackendStatus((prev) => (prev === 'online' ? 'online' : 'connecting'));

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setWsConnected(false);
        setBackendStatus('unavailable');
        setBackendError('Adresse WebSocket du backend invalide ou bloquée par le navigateur.');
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
            name: deviceName,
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
          // If linkedPeer went offline, clear link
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

        if (type === 'pair:disconnected') {
          const fromId = String(msg.peerId || '');
          if (linkedPeerRef.current?.id === fromId) {
            setLinkedPeer(null);
            cleanupPeerConnection();
          }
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

        if (type === 'transfer:offer') {
          const transferId = String(msg.transferId || '');
          const name = String(msg.name || 'Fichier');
          const size = Number(msg.size || 0);
          const mimeType = String(msg.mimeType || 'application/octet-stream');
          const totalChunks = Math.max(1, Number(msg.totalChunks || 1));
          const fromPeerId = String(msg.fromPeerId || '');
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
            transport: 'ws-binary',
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
            transport: 'ws-binary',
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
              item.id === transferId
                ? { ...item, status: 'cancelled', etaText: 'Annulé' }
                : item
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
      };

      ws.onerror = () => {
        setWsConnected(false);
        setBackendStatus('unavailable');
        setBackendError(
          'Connexion temps réel indisponible : le serveur backend AeroDrop est inaccessible ou en cours de réveil.'
        );
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!hasEverConnectedWsRef.current) {
          setBackendStatus('unavailable');
          setBackendError(
            'Connexion temps réel indisponible : impossible de joindre le serveur WebSocket AeroDrop.'
          );
        }
        if (!unmountedRef.current) {
          reconnectTimerRef.current = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      cleanupPeerConnection();
      wsRef.current?.close();
    };
  }, [
    cleanupPeerConnection,
    createWebRTCPeerConnection,
    finalizeIncomingTransfer,
    handleIncomingBinaryFrame,
    reconnectAttempt,
  ]);

  const updateDeviceName = useCallback((nextName: string) => {
    const trimmed = nextName.trim().slice(0, 40);
    if (!trimmed) return;
    setDeviceNameState(trimmed);
    saveDeviceName(trimmed);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'peer:rename', name: trimmed }));
    }
  }, []);

  const pairByCode = useCallback((rawCode: string): { ok: boolean; error?: string } => {
    const validation = normalizePairingCode(rawCode);
    if (!validation.valid) {
      setPairError(validation.error || 'Code invalide.');
      return { ok: false, error: validation.error };
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      const msg = 'Connexion locale indisponible. Réessayez dans un instant.';
      setPairError(msg);
      return { ok: false, error: msg };
    }
    setPairError(null);
    wsRef.current.send(JSON.stringify({ type: 'pair:by-code', code: validation.normalized }));
    return { ok: true };
  }, []);

  const pairById = useCallback((targetPeerId: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setPairError('Connexion locale indisponible.');
      return;
    }
    setPairError(null);
    wsRef.current.send(JSON.stringify({ type: 'pair:by-id', targetPeerId }));
  }, []);

  const disconnectPeer = useCallback(() => {
    const target = linkedPeerRef.current;
    if (target && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'pair:disconnect', targetPeerId: target.id }));
    }
    setLinkedPeer(null);
    cleanupPeerConnection();
  }, [cleanupPeerConnection]);

  const sendSingleFile = useCallback(
    async (transferId: string, file: File, peer: PeerInfo) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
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
      const useWebRTC = dcRef.current?.readyState === 'open';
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

      ws.send(
        JSON.stringify({
          type: 'transfer:offer',
          targetPeerId: peer.id,
          transferId,
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
          totalChunks,
          peerName: deviceName,
        })
      );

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
        const sliceBuffer = file.size === 0 ? new ArrayBuffer(0) : await file.slice(start, end).arrayBuffer();
        const frame = encodeBinaryChunkFrame(transferId, chunkIdx, new Uint8Array(sliceBuffer));

        const dc = dcRef.current;
        if (dc && dc.readyState === 'open') {
          // Backpressure for WebRTC DataChannel
          while (dc.bufferedAmount > 4 * 1024 * 1024) {
            if (cancelledSetRef.current.has(transferId)) return;
            await new Promise((r) => setTimeout(r, 15));
          }
          dc.send(frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength) as ArrayBuffer);
        } else if (ws.readyState === WebSocket.OPEN) {
          // Backpressure for WebSocket binary stream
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
                    transport: dc && dc.readyState === 'open' ? 'webrtc-p2p' : 'ws-binary',
                  }
                : item
            )
          );
        }
      }

      if (ws.readyState === WebSocket.OPEN) {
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
    [appendHistory, deviceName]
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
        // Stream queued files sequentially for maximum saturated TCP/WebRTC pipe speed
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

  const pauseTransfer = useCallback((transferId: string) => {
    pausedSetRef.current.add(transferId);
    setTransfers((prev) =>
      prev.map((item) =>
        item.id === transferId ? { ...item, status: 'paused', etaText: 'En pause' } : item
      )
    );
    const peer = linkedPeerRef.current;
    if (peer && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'transfer:pause', targetPeerId: peer.id, transferId })
      );
    }
  }, []);

  const resumeTransfer = useCallback((transferId: string) => {
    pausedSetRef.current.delete(transferId);
    setTransfers((prev) =>
      prev.map((item) =>
        item.id === transferId ? { ...item, status: 'transferring', etaText: 'Reprise...' } : item
      )
    );
    const peer = linkedPeerRef.current;
    if (peer && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'transfer:resume', targetPeerId: peer.id, transferId })
      );
    }
  }, []);

  const cancelTransfer = useCallback((transferId: string) => {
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
    if (peer && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'transfer:cancel', targetPeerId: peer.id, transferId })
      );
    }
  }, []);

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
      return prev.filter((t) => t.status === 'transferring' || t.status === 'paused' || t.status === 'queued');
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
          if (peer && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({ type: 'transfer:pause', targetPeerId: peer.id, transferId: item.id })
            );
          }
          return { ...item, status: 'paused', etaText: 'En pause' };
        }
        return item;
      })
    );
  }, []);

  const resumeAllTransfers = useCallback(() => {
    setTransfers((prev) =>
      prev.map((item) => {
        if (item.status === 'paused') {
          pausedSetRef.current.delete(item.id);
          const peer = linkedPeerRef.current;
          if (peer && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({ type: 'transfer:resume', targetPeerId: peer.id, transferId: item.id })
            );
          }
          return { ...item, status: 'transferring', etaText: 'Reprise...' };
        }
        return item;
      })
    );
  }, []);

  const stopAllTransfers = useCallback(() => {
    setTransfers((prev) =>
      prev.map((item) => {
        if (item.status === 'transferring' || item.status === 'paused' || item.status === 'queued') {
          cancelledSetRef.current.add(item.id);
          pausedSetRef.current.delete(item.id);
          queuedFilesRef.current.delete(item.id);
          incomingRef.current.delete(item.id);
          const peer = linkedPeerRef.current;
          if (peer && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({ type: 'transfer:cancel', targetPeerId: peer.id, transferId: item.id })
            );
          }
          return { ...item, status: 'cancelled', etaText: 'Stoppé par utilisateur' };
        }
        return item;
      })
    );
  }, []);

  const retryConnection = useCallback(() => {
    setBackendError(null);
    setBackendStatus(
      backendConfigRef.current.isStaticWithoutBackend ? 'unconfigured' : 'connecting'
    );
    setReconnectAttempt((prev) => prev + 1);
  }, []);

  return {
    deviceName,
    updateDeviceName,
    deviceProfile: deviceProfileRef.current,
    wsConnected,
    backendStatus,
    backendError,
    retryConnection,
    apiBaseUrl: backendConfigRef.current.apiBaseUrl,
    basePath: backendConfigRef.current.basePath,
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
