import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStoredZipBytes, computeCrc32 } from './zipCore';

test('zipCore builds a standards-compliant STORE ZIP archive in pure Uint8Array', () => {
  const encoder = new TextEncoder();
  const content = encoder.encode('AeroDrop Android Studio Bundle');
  const zip = buildStoredZipBytes([
    { path: '/android/settings.gradle.kts', data: content },
    { path: 'android/empty.txt', data: new Uint8Array(0) },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50); // Local header magic
  assert.equal(view.getUint32(14, true), computeCrc32(content));

  const eocdOffset = zip.byteLength - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50); // EOCD magic
  assert.equal(view.getUint16(eocdOffset + 8, true), 2); // 2 entries
});
