export type BackendStatus = 'connecting' | 'online' | 'unavailable';
export type SignalingMode = 'local-ws' | 'p2p-cloud';

const STATIC_PAGES_HOST_SUFFIXES = [
  '.github.io',
  '.pages.dev',
  '.netlify.app',
  '.vercel.app',
  '.gitlab.io',
];

const PEERJS_ID_PREFIX = 'aerodrop-';

export function normalizeBasePath(basePath?: string): string {
  const raw = (basePath || '/').trim();
  if (!raw || raw === '/') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function isStaticPagesHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return STATIC_PAGES_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function resolveInitialSignalingMode(hostname?: string): SignalingMode {
  if (hostname && isStaticPagesHost(hostname)) {
    return 'p2p-cloud';
  }
  return 'local-ws';
}

export function buildLocalWsUrl(locationProtocol?: string, locationHost?: string): string | null {
  if (!locationHost) return null;
  const wsProto = locationProtocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${locationHost}/ws`;
}

export function buildPairUrl(baseUrl: string, basePath: string, pairingCode?: string): string {
  const cleanOrigin = baseUrl.replace(/\/+$/, '');
  const normalizedBase = normalizeBasePath(basePath);
  const fullBase = `${cleanOrigin}${normalizedBase}`;
  if (!pairingCode) return fullBase;
  return `${fullBase}?pair=${encodeURIComponent(pairingCode)}`;
}

export function toPeerJsId(pairingCode: string): string {
  return `${PEERJS_ID_PREFIX}${pairingCode.trim().toUpperCase()}`;
}

export function fromPeerJsId(peerJsId: string): string {
  return peerJsId.replace(new RegExp(`^${PEERJS_ID_PREFIX}`, 'i'), '').toUpperCase();
}

export function getRuntimeNetworkConfig() {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const basePath = normalizeBasePath(metaEnv?.BASE_URL || '/aerodrop/');
  const loc = typeof window !== 'undefined' ? window.location : undefined;
  const hostname = loc?.hostname || '';
  const initialMode = resolveInitialSignalingMode(hostname);

  return {
    basePath,
    initialMode,
    isStaticHost: initialMode === 'p2p-cloud',
    localWsUrl: initialMode === 'local-ws' ? buildLocalWsUrl(loc?.protocol, loc?.host) : null,
  };
}
