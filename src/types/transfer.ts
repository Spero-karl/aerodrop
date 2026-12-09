import type { DeviceOS, FileCategory } from '../utils/transferProtocol';

export type AppTab = 'share' | 'pc' | 'hotspot' | 'history';

export interface PeerInfo {
  id: string;
  name: string;
  os: DeviceOS | string;
  isMobile: boolean;
  pairingCode: string;
  connectedAt: number;
}

export type TransferDirection = 'send' | 'receive';

export type TransferStatus =
  | 'queued'
  | 'transferring'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'error';

export type TransportChannel = 'webrtc-p2p' | 'ws-binary';

export interface TransferItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  category: FileCategory;
  direction: TransferDirection;
  peerId: string;
  peerName: string;
  status: TransferStatus;
  transferredBytes: number;
  speedBytesPerSec: number;
  peakSpeedBytesPerSec: number;
  etaText: string;
  transport: TransportChannel;
  startedAt: number;
  completedAt?: number;
  errorMessage?: string;
  downloadUrl?: string;
  hasLocalBlob?: boolean;
}

export interface TransferHistoryEntry {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  category: FileCategory;
  direction: TransferDirection;
  peerName: string;
  status: 'completed' | 'cancelled' | 'error';
  averageSpeedBytesPerSec: number;
  peakSpeedBytesPerSec: number;
  transport: TransportChannel;
  timestamp: number;
  hasLocalBlob?: boolean;
}

export interface NetworkAddressEntry {
  interfaceName: string;
  address: string;
  url: string;
  isHotspotLikely: boolean;
}

export interface NetworkInfo {
  port: number;
  currentOrigin: string;
  lanUrls: NetworkAddressEntry[];
  activePeersCount: number;
}
