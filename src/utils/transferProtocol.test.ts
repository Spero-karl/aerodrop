import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesPerSecToMbps,
  classifyFileCategory,
  computeSmoothedThroughput,
  decodeBinaryChunkFrame,
  detectDeviceProfile,
  encodeBinaryChunkFrame,
  formatBytes,
  formatDurationHms,
  formatEta,
  formatPairingCodeDisplay,
  formatSpeedMbps,
  generatePairingCode,
  MAX_LONG_SESSION_SECONDS,
  normalizePairingCode,
  shouldKeepSessionAlive,
} from './transferProtocol';

test('generatePairingCode produces 6 unambiguous characters', () => {
  const code = generatePairingCode();
  assert.equal(code.length, 6);
  assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
  assert.equal(formatPairingCodeDisplay(code), `${code.slice(0, 3)}-${code.slice(3, 6)}`);
});

test('normalizePairingCode validates and normalizes input', () => {
  assert.deepEqual(normalizePairingCode('k7m-92p'), {
    valid: true,
    normalized: 'K7M92P',
  });
  assert.equal(normalizePairingCode('   ').valid, false);
  assert.equal(normalizePairingCode('ABC').valid, false);
  assert.equal(normalizePairingCode('ABC01O').valid, false);
});

test('detectDeviceProfile identifies Android, iOS, Windows, Mac, Linux', () => {
  assert.equal(
    detectDeviceProfile('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36').os,
    'android'
  );
  assert.equal(
    detectDeviceProfile('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)').os,
    'ios'
  );
  assert.equal(
    detectDeviceProfile('Mozilla/5.0 (Windows NT 10.0; Win64; x64)').os,
    'windows'
  );
  assert.equal(
    detectDeviceProfile('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)').os,
    'mac'
  );
});

test('classifyFileCategory accurately groups APKs, videos, images, audio, docs, archives', () => {
  assert.equal(classifyFileCategory('AeroDrop_v2.apk'), 'app');
  assert.equal(classifyFileCategory('vacances_4k.mkv'), 'video');
  assert.equal(classifyFileCategory('portrait.heic'), 'image');
  assert.equal(classifyFileCategory('mix.flac'), 'audio');
  assert.equal(classifyFileCategory('backup.7z'), 'archive');
  assert.equal(classifyFileCategory('facture.pdf', 'application/pdf'), 'document');
  assert.equal(classifyFileCategory('unknown.bin'), 'other');
});

test('formatBytes and speed formatting work accurately', () => {
  assert.equal(formatBytes(0), '0 o');
  assert.equal(formatBytes(1024), '1,00 Ko');
  assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), '2,50 Go');

  // 5 MB/s = 40 Mbps
  assert.equal(bytesPerSecToMbps(5_000_000), 40);
  assert.equal(formatSpeedMbps(5_000_000), '40,0 Mbps');
  assert.equal(formatEta(10_000_000, 5_000_000), '2 s');
});

test('computeSmoothedThroughput aggregates sliding window bytes/sec', () => {
  const now = 10_000;
  const rate = computeSmoothedThroughput(
    [
      { timestampMs: 7000, bytes: 1_000_000 }, // outside 1500ms window
      { timestampMs: 9000, bytes: 2_500_000 },
      { timestampMs: 9500, bytes: 2_500_000 },
    ],
    now,
    1500
  );
  assert.equal(rate, 5_000_000); // 5 MB in 1.0s
});

test('encodeBinaryChunkFrame and decodeBinaryChunkFrame round-trip binary payloads cleanly', () => {
  const payload = new Uint8Array([1, 2, 3, 250, 255, 42]);
  const frame = encodeBinaryChunkFrame('tx-abc-123', 42, payload);
  const decoded = decodeBinaryChunkFrame(frame);

  assert.equal(decoded.transferId, 'tx-abc-123');
  assert.equal(decoded.chunkIndex, 42);
  assert.deepEqual(Array.from(decoded.payload), [1, 2, 3, 250, 255, 42]);
});

test('5-hour session helpers format HH:MM:SS and track active/paused transfers', () => {
  assert.equal(MAX_LONG_SESSION_SECONDS, 18000);
  assert.equal(formatDurationHms(0), '00:00:00');
  assert.equal(formatDurationHms(3665), '01:01:05');
  assert.equal(formatDurationHms(18000), '05:00:00');
  assert.equal(shouldKeepSessionAlive(['completed', 'paused']), true);
  assert.equal(shouldKeepSessionAlive(['completed', 'cancelled']), false);
});

