export type DeviceOS = 'android' | 'ios' | 'windows' | 'mac' | 'linux' | 'other';

export type FileCategory =
  | 'video'
  | 'image'
  | 'audio'
  | 'app'
  | 'document'
  | 'archive'
  | 'other';

export interface DeviceProfile {
  label: string;
  os: DeviceOS;
  isMobile: boolean;
}

export interface PairingCodeValidation {
  valid: boolean;
  normalized: string;
  error?: string;
}

export interface ThroughputSample {
  timestampMs: number;
  bytes: number;
}

export interface DecodedChunkFrame {
  transferId: string;
  chunkIndex: number;
  payload: Uint8Array;
}

// Unambiguous alphabet (excludes 0/O, 1/I/L)
const PAIRING_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const PAIRING_REGEX = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;
const FRAME_MAGIC = 0xad;

// 256 KB chunks maximize WebRTC DataChannel & local Wi-Fi socket throughput
export const TRANSFER_CHUNK_SIZE = 256 * 1024;

export function generatePairingCode(randomFn: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(randomFn() * PAIRING_ALPHABET.length);
    code += PAIRING_ALPHABET[Math.min(idx, PAIRING_ALPHABET.length - 1)];
  }
  return code;
}

export function formatPairingCodeDisplay(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
}

export function normalizePairingCode(raw: string): PairingCodeValidation {
  const cleaned = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (!cleaned) {
    return {
      valid: false,
      normalized: '',
      error: 'Saisissez un code de jumelage à 6 caractères.',
    };
  }
  if (cleaned.length !== 6) {
    return {
      valid: false,
      normalized: cleaned,
      error: 'Le code doit contenir exactement 6 caractères.',
    };
  }
  if (!PAIRING_REGEX.test(cleaned)) {
    return {
      valid: false,
      normalized: cleaned,
      error: 'Code invalide (caractères autorisés : A-Z sans O/I/L et 2-9).',
    };
  }
  return { valid: true, normalized: cleaned };
}

export function detectDeviceProfile(userAgent: string): DeviceProfile {
  const ua = userAgent.toLowerCase();
  if (ua.includes('android')) {
    return { label: 'Android', os: 'android', isMobile: true };
  }
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) {
    return { label: ua.includes('ipad') ? 'iPadOS' : 'iPhone', os: 'ios', isMobile: true };
  }
  if (ua.includes('windows')) {
    return { label: 'PC Windows', os: 'windows', isMobile: false };
  }
  if (ua.includes('macintosh') || ua.includes('mac os')) {
    return { label: 'Mac', os: 'mac', isMobile: false };
  }
  if (ua.includes('linux')) {
    return { label: 'PC Linux', os: 'linux', isMobile: false };
  }
  return { label: 'Appareil Web', os: 'other', isMobile: false };
}

export function classifyFileCategory(fileName: string, mimeType = ''): FileCategory {
  const lowerName = fileName.toLowerCase();
  const lowerMime = mimeType.toLowerCase();
  const ext = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';

  if (
    lowerMime.startsWith('video/') ||
    ['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v', '3gp', 'flv'].includes(ext)
  ) {
    return 'video';
  }
  if (
    lowerMime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'raw', 'dng', 'svg'].includes(ext)
  ) {
    return 'image';
  }
  if (
    lowerMime.startsWith('audio/') ||
    ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'].includes(ext)
  ) {
    return 'audio';
  }
  if (
    lowerMime === 'application/vnd.android.package-archive' ||
    ['apk', 'xapk', 'aab', 'ipa', 'exe', 'msi', 'dmg', 'deb', 'appimage'].includes(ext)
  ) {
    return 'app';
  }
  if (
    ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'].includes(ext) ||
    lowerMime.includes('zip') ||
    lowerMime.includes('compressed')
  ) {
    return 'archive';
  }
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('pdf') ||
    lowerMime.includes('document') ||
    lowerMime.includes('spreadsheet') ||
    lowerMime.includes('presentation') ||
    ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'md', 'json'].includes(ext)
  ) {
    return 'document';
  }
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const decimals = unitIdx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals).replace('.', ',')} ${units[unitIdx]}`;
}

export function bytesPerSecToMbps(bytesPerSecond: number): number {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return 0;
  return (bytesPerSecond * 8) / 1_000_000;
}

export function formatSpeedMbps(bytesPerSecond: number): string {
  const mbps = bytesPerSecToMbps(bytesPerSecond);
  if (mbps <= 0) return '0,0 Mbps';
  if (mbps < 1) return `${mbps.toFixed(2).replace('.', ',')} Mbps`;
  if (mbps < 100) return `${mbps.toFixed(1).replace('.', ',')} Mbps`;
  return `${Math.round(mbps)} Mbps`;
}

export function formatSpeedMBps(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 Mo/s';
  const mbs = bytesPerSecond / (1024 * 1024);
  if (mbs < 1) {
    const kbs = bytesPerSecond / 1024;
    return `${Math.round(kbs)} Ko/s`;
  }
  return `${mbs.toFixed(1).replace('.', ',')} Mo/s`;
}

export function formatEta(remainingBytes: number, bytesPerSecond: number): string {
  if (!Number.isFinite(remainingBytes) || remainingBytes <= 0) return 'Terminé';
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return 'Calcul...';
  const seconds = Math.ceil(remainingBytes / bytesPerSecond);
  if (seconds < 2) return '< 2 s';
  if (seconds < 60) return `${seconds} s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins} min ${secs} s` : `${mins} min`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours} h ${String(remMins).padStart(2, '0')} min`;
}

export function computeSmoothedThroughput(
  samples: ThroughputSample[],
  nowMs: number,
  windowMs = 1500
): number {
  if (samples.length === 0) return 0;
  const cutoff = nowMs - windowMs;
  let totalBytes = 0;
  let oldestTs = nowMs;
  for (const s of samples) {
    if (s.timestampMs >= cutoff) {
      totalBytes += s.bytes;
      if (s.timestampMs < oldestTs) {
        oldestTs = s.timestampMs;
      }
    }
  }
  if (totalBytes <= 0) return 0;
  const elapsedSec = Math.max(0.25, (nowMs - oldestTs) / 1000);
  return totalBytes / elapsedSec;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeBinaryChunkFrame(
  transferId: string,
  chunkIndex: number,
  payload: Uint8Array
): Uint8Array {
  const idBytes = textEncoder.encode(transferId);
  if (idBytes.length === 0 || idBytes.length > 255) {
    throw new Error('transferId must be 1..255 UTF-8 bytes');
  }
  const headerLength = 6 + idBytes.length;
  const frame = new Uint8Array(headerLength + payload.byteLength);
  frame[0] = FRAME_MAGIC;
  frame[1] = idBytes.length;
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  view.setUint32(2, chunkIndex >>> 0, false);
  frame.set(idBytes, 6);
  frame.set(payload, headerLength);
  return frame;
}

export function decodeBinaryChunkFrame(buffer: ArrayBuffer | Uint8Array): DecodedChunkFrame {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 7) {
    throw new Error('Invalid frame: too short');
  }
  if (bytes[0] !== FRAME_MAGIC) {
    throw new Error('Invalid frame magic byte');
  }
  const idLength = bytes[1];
  if (idLength === 0 || bytes.byteLength < 6 + idLength) {
    throw new Error('Invalid frame: bad transferId length');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunkIndex = view.getUint32(2, false);
  const transferId = textDecoder.decode(bytes.subarray(6, 6 + idLength));
  const payload = bytes.subarray(6 + idLength);
  return { transferId, chunkIndex, payload };
}

export const MAX_LONG_SESSION_SECONDS = 5 * 60 * 60; // 5 heures (18 000 s)

export function formatDurationHms(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00:00';
  const clamped = Math.floor(totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return [hours, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function shouldKeepSessionAlive(statuses: string[]): boolean {
  return statuses.some((s) => s === 'transferring' || s === 'paused' || s === 'queued');
}

