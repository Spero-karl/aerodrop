import type { TransferHistoryEntry } from '../types/transfer';

const PEER_ID_KEY = 'aerodrop_peer_id';
const DEVICE_NAME_KEY = 'aerodrop_device_name';
const HISTORY_KEY = 'aerodrop_transfer_history';
const THEME_KEY = 'aerodrop_theme';
const DB_NAME = 'aerodrop-blobs';
const STORE_NAME = 'received_files';
const MAX_STORED_BLOB_BYTES = 120 * 1024 * 1024; // Persist blobs <= 120 MB in IndexedDB; larger files use direct object URLs

export function getOrCreatePeerId(): string {
  try {
    const existing = sessionStorage.getItem(PEER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated = `ad_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    sessionStorage.setItem(PEER_ID_KEY, generated);
    return generated;
  } catch {
    return `ad_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getSavedDeviceName(fallback: string): string {
  try {
    const saved = localStorage.getItem(DEVICE_NAME_KEY);
    return saved && saved.trim() ? saved.trim() : fallback;
  } catch {
    return fallback;
  }
}

export function saveDeviceName(name: string): void {
  try {
    localStorage.setItem(DEVICE_NAME_KEY, name.trim().slice(0, 40));
  } catch {
    // ignore storage errors
  }
}

export function getSavedTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function loadTransferHistory(): TransferHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TransferHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveTransferHistory(entries: TransferHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, 100)));
  } catch {
    // ignore quota errors
  }
}

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function storeReceivedBlob(transferId: string, blob: Blob): Promise<boolean> {
  if (blob.size > MAX_STORED_BLOB_BYTES) return false;
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(blob, transferId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function getReceivedBlob(transferId: string): Promise<Blob | null> {
  try {
    const db = await openBlobDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(transferId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function clearAllStoredBlobs(): Promise<void> {
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
