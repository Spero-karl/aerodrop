import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { buildZipBuffer, type ZipEntryInput } from './src/utils/zipBuilder.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PAIRING_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const ALLOWED_OS = new Set(['android', 'ios', 'windows', 'mac', 'linux', 'other']);
const MAX_PEERS = 500;
const MAX_TRANSFER_BYTES = 100 * 1024 * 1024 * 1024; // 100 Go
const MAX_CHUNKS = 450_000;

function parseCorsOrigins(raw?: string): string[] {
  return (raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const DEFAULT_ALLOWED_ORIGINS = ['https://spero-karl.github.io'];
const CONFIGURED_CORS_ORIGINS = parseCorsOrigins(process.env.CORS_ORIGINS);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}

function isOriginAllowed(originHeader: string | undefined, requestHost: string | undefined): boolean {
  if (!originHeader) return true;
  if (CONFIGURED_CORS_ORIGINS.includes('*')) return true;

  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (requestHost && parsed.host === requestHost) return true;
  if (isPrivateOrLocalHostname(parsed.hostname)) return true;
  if (parsed.hostname.endsWith('.run.app')) return true;

  const allowedList = [...DEFAULT_ALLOWED_ORIGINS, ...CONFIGURED_CORS_ORIGINS];
  return allowedList.some((allowed) => {
    const cleanAllowed = allowed.replace(/\/+$/, '');
    return parsed.origin === cleanAllowed;
  });
}

interface PeerClient {
  id: string;
  name: string;
  os: string;
  isMobile: boolean;
  pairingCode: string;
  connectedAt: number;
  ws: WebSocket;
}

interface PublicPeerInfo {
  id: string;
  name: string;
  os: string;
  isMobile: boolean;
  pairingCode: string;
  connectedAt: number;
}

function makeCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += PAIRING_ALPHABET[Math.floor(Math.random() * PAIRING_ALPHABET.length)];
  }
  return code;
}

function getLocalIPv4Addresses(): Array<{ name: string; address: string; isHotspotLikely: boolean }> {
  const interfaces = os.networkInterfaces();
  const results: Array<{ name: string; address: string; isHotspotLikely: boolean }> = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        const lower = name.toLowerCase();
        const isHotspotLikely =
          addr.address.startsWith('192.168.43.') ||
          addr.address.startsWith('192.168.137.') ||
          addr.address.startsWith('172.20.10.') ||
          lower.includes('ap') ||
          lower.includes('hotspot') ||
          lower.includes('wlan');
        results.push({ name, address: addr.address, isHotspotLikely });
      }
    }
  }
  return results.sort((a, b) => Number(b.isHotspotLikely) - Number(a.isHotspotLikely));
}

const peers = new Map<string, PeerClient>();
const codeToPeerId = new Map<string, string>();
// Maps transferId -> { senderId, receiverId } for zero-copy binary chunk relay
const transferRoutes = new Map<string, { senderId: string; receiverId: string }>();

function toPublicPeer(peer: PeerClient): PublicPeerInfo {
  return {
    id: peer.id,
    name: peer.name,
    os: peer.os,
    isMobile: peer.isMobile,
    pairingCode: peer.pairingCode,
    connectedAt: peer.connectedAt,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastNearbyPeers(): void {
  const allPeers = Array.from(peers.values()).map(toPublicPeer);
  for (const client of peers.values()) {
    const others = allPeers.filter((p) => p.id !== client.id);
    sendJson(client.ws, {
      type: 'peers:list',
      peers: others,
    });
  }
}

function generateUniquePairingCode(): string {
  for (let i = 0; i < 20; i++) {
    const candidate = makeCode();
    if (!codeToPeerId.has(candidate)) return candidate;
  }
  return makeCode();
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    const reqHost = req.get('host');
    if (req.path.startsWith('/api/')) {
      if (origin) {
        if (!isOriginAllowed(origin, reqHost)) {
          res.status(403).json({ error: 'Origine non autorisée.' });
          return;
        }
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Redirect exact root '/' (preserving ?pair=...) to '/aerodrop/' when SPA is served
  app.get('/', (req, res, next) => {
    const distIndex = path.resolve(__dirname, 'dist', 'index.html');
    if (process.env.NODE_ENV !== 'production' || fs.existsSync(distIndex)) {
      const qsIndex = req.originalUrl.indexOf('?');
      const qs = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
      res.redirect(302, `/aerodrop/${qs}`);
      return;
    }
    next();
  });

  // Local Wi-Fi / Hotspot network endpoints for PC Connect & QR pairing
  app.get('/api/network-info', (req, res) => {
    const lanAddresses = getLocalIPv4Addresses();
    const requestHost = req.get('host') || `localhost:${PORT}`;
    const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http';
    const currentOrigin = process.env.APP_URL
      ? process.env.APP_URL.replace(/\/+$/, '')
      : `${protocol}://${requestHost}`;

    const lanUrls = lanAddresses.map((entry) => ({
      interfaceName: entry.name,
      address: entry.address,
      url: `http://${entry.address}:${PORT}`,
      isHotspotLikely: entry.isHotspotLikely,
    }));

    res.json({
      port: PORT,
      currentOrigin,
      lanUrls,
      activePeersCount: peers.size,
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, peers: peers.size });
  });

  app.get('/api/android-project.zip', (_req, res) => {
    const androidDir = path.resolve(__dirname, 'android');
    if (!fs.existsSync(androidDir)) {
      res.status(404).json({ error: 'Android project directory not found' });
      return;
    }

    const entries: ZipEntryInput[] = [];
    const walk = (dir: string, prefix: string) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const fullPath = path.join(dir, item.name);
        const relPath = `${prefix}/${item.name}`;
        if (item.isDirectory()) {
          walk(fullPath, relPath);
        } else if (item.isFile()) {
          entries.push({
            path: relPath,
            data: fs.readFileSync(fullPath),
          });
        }
      }
    };
    walk(androidDir, 'AeroDrop-Android');
    const zipBuffer = buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="AeroDrop-Android-Studio.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname === '/ws') {
        if (!isOriginAllowed(request.headers.origin, request.headers.host)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  const wsAliveMap = new WeakMap<WebSocket, boolean>();
  const keepaliveTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (wsAliveMap.get(client) === false) {
        client.terminate();
        continue;
      }
      wsAliveMap.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 30_000);
  keepaliveTimer.unref();

  wss.on('connection', (ws) => {
    let registeredPeerId: string | null = null;
    wsAliveMap.set(ws, true);
    ws.on('pong', () => {
      wsAliveMap.set(ws, true);
    });

    ws.on('message', (rawData, isBinary) => {
      if (isBinary) {
        if (!registeredPeerId) return;
        const buf = Buffer.isBuffer(rawData)
          ? rawData
          : Array.isArray(rawData)
            ? Buffer.concat(rawData)
            : Buffer.from(rawData as ArrayBuffer);

        // Binary AeroDrop frame: [0xAD][idLen][chunkIndex:4B][transferId:idLen][payload...]
        if (buf.length < 7 || buf[0] !== 0xad) return;
        const idLen = buf[1];
        if (idLen === 0 || buf.length < 6 + idLen) return;
        const transferId = buf.subarray(6, 6 + idLen).toString('utf8');
        const route = transferRoutes.get(transferId);
        if (!route || route.senderId !== registeredPeerId) return;
        const target = peers.get(route.receiverId);
        if (target && target.ws.readyState === WebSocket.OPEN) {
          target.ws.send(buf, { binary: true });
        }
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'ws:ping') {
        sendJson(ws, { type: 'ws:pong', ts: Date.now() });
        return;
      }

      if (type === 'peer:register') {
        const rawId = typeof msg.id === 'string' ? msg.id.trim() : '';
        const requestedId =
          /^[A-Za-z0-9_-]{6,64}$/.test(rawId)
            ? rawId
            : `peer_${Math.random().toString(36).slice(2, 10)}`;

        if (!peers.has(requestedId) && peers.size >= MAX_PEERS) {
          sendJson(ws, {
            type: 'pair:error',
            message: 'Capacité maximale du serveur atteinte. Réessayez dans un instant.',
          });
          return;
        }

        const name =
          typeof msg.name === 'string' && msg.name.trim()
            ? msg.name.trim().slice(0, 40)
            : 'Appareil AeroDrop';
        const rawOs = typeof msg.os === 'string' ? msg.os.trim().toLowerCase() : 'other';
        const osName = ALLOWED_OS.has(rawOs) ? rawOs : 'other';
        const isMobile = Boolean(msg.isMobile);

        const existing = peers.get(requestedId);
        if (existing) {
          codeToPeerId.delete(existing.pairingCode);
        }

        const requestedCode =
          typeof msg.preferredCode === 'string' &&
          /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/.test(msg.preferredCode) &&
          !codeToPeerId.has(msg.preferredCode)
            ? msg.preferredCode
            : generateUniquePairingCode();

        const peer: PeerClient = {
          id: requestedId,
          name,
          os: osName,
          isMobile,
          pairingCode: requestedCode,
          connectedAt: Date.now(),
          ws,
        };

        registeredPeerId = requestedId;
        peers.set(requestedId, peer);
        codeToPeerId.set(requestedCode, requestedId);

        sendJson(ws, {
          type: 'peer:registered',
          self: toPublicPeer(peer),
        });
        broadcastNearbyPeers();
        return;
      }

      if (!registeredPeerId) return;
      const sender = peers.get(registeredPeerId);
      if (!sender) return;

      if (type === 'peer:rename') {
        const nextName = typeof msg.name === 'string' ? msg.name.trim().slice(0, 40) : '';
        if (nextName) {
          sender.name = nextName;
          sendJson(ws, { type: 'peer:registered', self: toPublicPeer(sender) });
          broadcastNearbyPeers();
        }
        return;
      }

      if (type === 'pair:by-code') {
        const code = typeof msg.code === 'string' ? msg.code.replace(/[\s-]+/g, '').toUpperCase() : '';
        const targetId = codeToPeerId.get(code);
        if (!targetId || targetId === sender.id) {
          sendJson(ws, {
            type: 'pair:error',
            code,
            message: targetId === sender.id
              ? 'Vous ne pouvez pas vous jumeler avec cet appareil même.'
              : `Aucun appareil trouvé avec le code ${code}.`,
          });
          return;
        }
        const target = peers.get(targetId);
        if (!target) {
          sendJson(ws, {
            type: 'pair:error',
            code,
            message: `L'appareil ${code} n'est plus en ligne.`,
          });
          return;
        }

        // Link both peers seamlessly
        sendJson(sender.ws, { type: 'pair:linked', peer: toPublicPeer(target), initiator: true });
        sendJson(target.ws, { type: 'pair:linked', peer: toPublicPeer(sender), initiator: false });
        return;
      }

      if (type === 'pair:by-id') {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const target = peers.get(targetId);
        if (!target || target.id === sender.id) {
          sendJson(ws, {
            type: 'pair:error',
            message: 'Appareil cible introuvable ou hors ligne.',
          });
          return;
        }
        sendJson(sender.ws, { type: 'pair:linked', peer: toPublicPeer(target), initiator: true });
        sendJson(target.ws, { type: 'pair:linked', peer: toPublicPeer(sender), initiator: false });
        return;
      }

      if (type === 'pair:disconnect') {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const target = peers.get(targetId);
        if (target) {
          sendJson(target.ws, { type: 'pair:disconnected', peerId: sender.id });
        }
        return;
      }

      // WebRTC signaling forwarding
      if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice-candidate') {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const target = peers.get(targetId);
        if (target) {
          sendJson(target.ws, {
            ...msg,
            fromPeerId: sender.id,
          });
        }
        return;
      }

      // File transfer control messages
      if (
        type === 'transfer:offer' ||
        type === 'transfer:accept' ||
        type === 'transfer:complete' ||
        type === 'transfer:cancel' ||
        type === 'transfer:pause' ||
        type === 'transfer:resume'
      ) {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const transferId = typeof msg.transferId === 'string' ? msg.transferId : '';
        if (!targetId || !transferId || transferId.length > 64) return;

        if (type === 'transfer:offer') {
          const size = Number(msg.size ?? 0);
          const totalChunks = Number(msg.totalChunks ?? 1);
          const fileName = typeof msg.name === 'string' ? msg.name.slice(0, 255) : 'Fichier';
          if (
            !Number.isFinite(size) ||
            size < 0 ||
            size > MAX_TRANSFER_BYTES ||
            !Number.isInteger(totalChunks) ||
            totalChunks < 1 ||
            totalChunks > MAX_CHUNKS
          ) {
            return;
          }
          transferRoutes.set(transferId, { senderId: sender.id, receiverId: targetId });
          msg.name = fileName;
        }
        if (type === 'transfer:complete' || type === 'transfer:cancel') {
          const route = transferRoutes.get(transferId);
          if (route && (route.senderId === sender.id || route.receiverId === sender.id)) {
            setTimeout(() => transferRoutes.delete(transferId), 10_000);
          }
        }
        const target = peers.get(targetId);
        if (target) {
          sendJson(target.ws, {
            ...msg,
            fromPeerId: sender.id,
          });
        }
      }
    });

    ws.on('close', () => {
      if (registeredPeerId) {
        const peer = peers.get(registeredPeerId);
        if (peer && peer.ws === ws) {
          peers.delete(registeredPeerId);
          codeToPeerId.delete(peer.pairingCode);
          for (const [txId, route] of transferRoutes.entries()) {
            if (route.senderId === registeredPeerId || route.receiverId === registeredPeerId) {
              transferRoutes.delete(txId);
            }
          }
          broadcastNearbyPeers();
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: { server },
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndex = path.join(distDir, 'index.html');
    if (fs.existsSync(distIndex)) {
      app.use('/aerodrop', express.static(distDir));
      app.get('/aerodrop/*', (_req, res) => {
        res.sendFile(distIndex);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          service: 'aerodrop-backend',
          status: 'ok',
          endpoints: ['/api/health', '/api/network-info', '/api/android-project.zip', '/ws'],
        });
      });
    }
  }

  app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'Erreur interne du serveur.' });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroDrop server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AeroDrop server:', err);
  process.exit(1);
});
