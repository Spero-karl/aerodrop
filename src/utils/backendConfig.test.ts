import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiUrl,
  buildPairUrl,
  isStaticPagesHost,
  normalizeBasePath,
  resolveApiBaseUrl,
  resolveWsUrl,
} from './backendConfig';

test('normalizeBasePath normalizes leading and trailing slashes', () => {
  assert.equal(normalizeBasePath(''), '/');
  assert.equal(normalizeBasePath('/'), '/');
  assert.equal(normalizeBasePath('aerodrop'), '/aerodrop/');
  assert.equal(normalizeBasePath('/aerodrop'), '/aerodrop/');
  assert.equal(normalizeBasePath('/aerodrop/'), '/aerodrop/');
});

test('isStaticPagesHost detects static hosting domains', () => {
  assert.equal(isStaticPagesHost('spero-karl.github.io'), true);
  assert.equal(isStaticPagesHost('aerodrop.pages.dev'), true);
  assert.equal(isStaticPagesHost('localhost'), false);
  assert.equal(isStaticPagesHost('192.168.43.1'), false);
});

test('resolveApiBaseUrl and resolveWsUrl handle local dev, GitHub Pages without backend, and remote HTTPS/WSS backend', () => {
  // Local dev (same-origin Node server)
  assert.equal(resolveApiBaseUrl({ hostname: 'localhost' }), '');
  assert.equal(
    resolveWsUrl({
      locationProtocol: 'http:',
      locationHost: 'localhost:3000',
      locationHostname: 'localhost',
    }),
    'ws://localhost:3000/ws'
  );

  // GitHub Pages without remote backend configured
  assert.equal(resolveApiBaseUrl({ hostname: 'spero-karl.github.io' }), null);
  assert.equal(
    resolveWsUrl({
      locationProtocol: 'https:',
      locationHost: 'spero-karl.github.io',
      locationHostname: 'spero-karl.github.io',
    }),
    null
  );

  // GitHub Pages with VITE_API_URL configured (derives WSS automatically)
  assert.equal(
    resolveApiBaseUrl({
      envApiUrl: 'https://aerodrop-backend.onrender.com/',
      hostname: 'spero-karl.github.io',
    }),
    'https://aerodrop-backend.onrender.com'
  );
  assert.equal(
    resolveWsUrl({
      envApiUrl: 'https://aerodrop-backend.onrender.com/',
      locationProtocol: 'https:',
      locationHost: 'spero-karl.github.io',
      locationHostname: 'spero-karl.github.io',
    }),
    'wss://aerodrop-backend.onrender.com/ws'
  );

  // Explicit VITE_WS_URL takes precedence
  assert.equal(
    resolveWsUrl({
      envWsUrl: 'wss://ws.aerodrop.example.com',
      envApiUrl: 'https://api.aerodrop.example.com',
      locationHostname: 'spero-karl.github.io',
    }),
    'wss://ws.aerodrop.example.com/ws'
  );
});

test('buildApiUrl and buildPairUrl preserve /aerodrop/ subpath cleanly', () => {
  assert.equal(buildApiUrl(null, '/api/network-info'), null);
  assert.equal(buildApiUrl('', '/api/network-info'), '/api/network-info');
  assert.equal(
    buildApiUrl('https://aerodrop-backend.onrender.com', '/api/android-project.zip'),
    'https://aerodrop-backend.onrender.com/api/android-project.zip'
  );

  assert.equal(
    buildPairUrl('https://spero-karl.github.io', '/aerodrop/', 'K7M92P'),
    'https://spero-karl.github.io/aerodrop/?pair=K7M92P'
  );
  assert.equal(
    buildPairUrl('http://192.168.43.1:3000', '/aerodrop/'),
    'http://192.168.43.1:3000/aerodrop/'
  );
});
