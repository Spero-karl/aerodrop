import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipBuffer, computeCrc32 } from './zipBuilder';

test('computeCrc32 matches standard IEEE 802.3 CRC32 for "123456789"', () => {
  const crc = computeCrc32(Buffer.from('123456789', 'utf8'));
  assert.equal(crc, 0xcbf43926);
});

test('buildZipBuffer produces valid ZIP local headers, central directory, and EOCD', () => {
  const zip = buildZipBuffer([
    { path: 'android/README.txt', data: Buffer.from('AeroDrop Android Project', 'utf8') },
    { path: 'android/app/empty.txt', data: Buffer.alloc(0) },
  ]);

  // Local file header magic PK\x03\x04
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  // End of Central Directory magic PK\x05\x06 at tail
  const eocdOffset = zip.length - 22;
  assert.equal(zip.readUInt32LE(eocdOffset), 0x06054b50);
  assert.equal(zip.readUInt16LE(eocdOffset + 8), 2);
  assert.ok(zip.includes(Buffer.from('android/README.txt', 'utf8')));
  assert.ok(zip.includes(Buffer.from('android/app/empty.txt', 'utf8')));
});
