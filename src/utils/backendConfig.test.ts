import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalWsUrl,
  buildPairUrl,
  fromPeerJsId,
  isStaticPagesHost,
  normalizeBasePath,
  resolveInitialSignalingMode,
  toPeerJsId,
} from './backendConfig';

test('normalizeBasePath normalizes leading and trailing slashes', () => {
  assert.equal(normalizeBasePath(''), '/');
  assert.equal(normalizeBasePath('/'), '/');
  assert.equal(normalizeBasePath('aerodrop'), '/aerodrop/');
  assert.equal(normalizeBasePath('/aerodrop'), '/aerodrop/');
  assert.equal(normalizeBasePath('/aerodrop/'), '/aerodrop/');
});

test('isStaticPagesHost and resolveInitialSignalingMode choose p2p-cloud automatically on GitHub Pages', () => {
  assert.equal(isStaticPagesHost('spero-karl.github.io'), true);
  assert.equal(isStaticPagesHost('aerodrop.pages.dev'), true);
  assert.equal(isStaticPagesHost('localhost'), false);
  assert.equal(isStaticPagesHost('192.168.43.1'), false);

  assert.equal(resolveInitialSignalingMode('spero-karl.github.io'), 'p2p-cloud');
  assert.equal(resolveInitialSignalingMode('localhost'), 'local-ws');
});

test('buildLocalWsUrl and buildPairUrl preserve subpath cleanly', () => {
  assert.equal(buildLocalWsUrl('http:', 'localhost:3000'), 'ws://localhost:3000/ws');
  assert.equal(buildLocalWsUrl('https:', 'example.run.app'), 'wss://example.run.app/ws');

  assert.equal(
    buildPairUrl('https://spero-karl.github.io', '/aerodrop/', 'K7M92P'),
    'https://spero-karl.github.io/aerodrop/?pair=K7M92P'
  );
  assert.equal(
    buildPairUrl('http://192.168.43.1:3000', '/aerodrop/'),
    'http://192.168.43.1:3000/aerodrop/'
  );
});

test('toPeerJsId and fromPeerJsId map 6-char pairing codes cleanly', () => {
  assert.equal(toPeerJsId('k7m92p'), 'aerodrop-K7M92P');
  assert.equal(fromPeerJsId('aerodrop-K7M92P'), 'K7M92P');
});
