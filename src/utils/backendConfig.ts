export type BackendStatus = 'connecting' | 'online' | 'unavailable' | 'unconfigured';

const STATIC_PAGES_HOST_SUFFIXES = [
  '.github.io',
  '.pages.dev',
  '.netlify.app',
  '.vercel.app',
  '.gitlab.io',
];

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

function normalizeHttpOrigin(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export function resolveApiBaseUrl(options: {
  envApiUrl?: string;
  hostname?: string;
}): string | null {
  const explicit = normalizeHttpOrigin(options.envApiUrl);
  if (explicit) return explicit;

  if (options.hostname && isStaticPagesHost(options.hostname)) {
    return null;
  }

  return '';
}

export function resolveWsUrl(options: {
  envWsUrl?: string;
  envApiUrl?: string;
  locationProtocol?: string;
  locationHost?: string;
  locationHostname?: string;
}): string | null {
  const rawWs = (options.envWsUrl || '').trim();
  if (rawWs) {
    try {
      const parsed = new URL(rawWs);
      if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
        if (!parsed.pathname || parsed.pathname === '/') {
          parsed.pathname = '/ws';
        }
        return parsed.toString();
      }
    } catch {
      // fall through to envApiUrl
    }
  }

  const explicitApi = normalizeHttpOrigin(options.envApiUrl);
  if (explicitApi) {
    const parsed = new URL(explicitApi);
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}/ws`;
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  }

  if (options.locationHostname && isStaticPagesHost(options.locationHostname)) {
    return null;
  }

  if (!options.locationHost) return null;
  const wsProto = options.locationProtocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${options.locationHost}/ws`;
}

export function buildApiUrl(apiBaseUrl: string | null, endpointPath: string): string | null {
  if (apiBaseUrl === null) return null;
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  return `${apiBaseUrl}${cleanPath}`;
}

export function buildPairUrl(baseUrl: string, basePath: string, pairingCode?: string): string {
  const cleanOrigin = baseUrl.replace(/\/+$/, '');
  const normalizedBase = normalizeBasePath(basePath);
  const fullBase = `${cleanOrigin}${normalizedBase}`;
  if (!pairingCode) return fullBase;
  return `${fullBase}?pair=${encodeURIComponent(pairingCode)}`;
}

export function getRuntimeBackendConfig() {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const envApiUrl = metaEnv?.VITE_API_URL;
  const envWsUrl = metaEnv?.VITE_WS_URL;
  const basePath = normalizeBasePath(metaEnv?.BASE_URL || '/aerodrop/');

  const loc = typeof window !== 'undefined' ? window.location : undefined;
  const apiBaseUrl = resolveApiBaseUrl({
    envApiUrl,
    hostname: loc?.hostname,
  });
  const wsUrl = resolveWsUrl({
    envWsUrl,
    envApiUrl,
    locationProtocol: loc?.protocol,
    locationHost: loc?.host,
    locationHostname: loc?.hostname,
  });

  return {
    apiBaseUrl,
    wsUrl,
    basePath,
    isStaticWithoutBackend: wsUrl === null,
  };
}
