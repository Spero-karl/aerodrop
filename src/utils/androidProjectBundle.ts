import { buildStoredZipBytes, type ZipEntryInput } from './zipCore';

const rawAndroidFiles = import.meta.glob<string>('../../android/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const textEncoder = new TextEncoder();

export function createAndroidProjectZipBlob(): Blob {
  const entries: ZipEntryInput[] = Object.entries(rawAndroidFiles)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([relativePath, content]) => {
      const normalized = relativePath.replace(/^(\.\.\/)+/, '');
      return {
        path: normalized,
        data: textEncoder.encode(content),
      };
    });

  if (entries.length === 0) {
    throw new Error('Aucun fichier Android trouvé dans le bundle.');
  }

  const zipBytes = buildStoredZipBytes(entries);
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  return new Blob([copy.buffer], { type: 'application/zip' });
}

export function downloadAndroidProjectZip(): boolean {
  if (typeof document === 'undefined') return false;
  const blob = createAndroidProjectZipBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'AeroDrop-Android-Studio.zip';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
