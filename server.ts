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
  app.use(express.json({ limit: '1mb' }));

  // Local Wi-Fi / Hotspot network endpoints for PC Connect & QR pairing
  app.get('/api/network-info', (req, res) => {
    const lanAddresses = getLocalIPv4Addresses();
    const requestHost = req.get('host') || `localhost:${PORT}`;
    const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http';
    const currentOrigin = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL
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
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let registeredPeerId: string | null = null;

    ws.on('message', (rawData, isBinary) => {
      if (isBinary) {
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
        if (!route) return;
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
        const requestedId = typeof msg.id === 'string' && msg.id.length >= 6 ? msg.id : `peer_${Math.random().toString(36).slice(2, 10)}`;
        const name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 40) : 'Appareil AeroDrop';
        const osName = typeof msg.os === 'string' ? msg.os : 'other';
        const isMobile = Boolean(msg.isMobile);

        const existing = peers.get(requestedId);
        if (existing) {
          codeToPeerId.delete(existing.pairingCode);
        }

        const requestedCode =
          typeof msg.preferredCode === 'string' && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/.test(msg.preferredCode) && !codeToPeerId.has(msg.preferredCode)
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
        if (type === 'transfer:offer' && transferId && targetId) {
          transferRoutes.set(transferId, { senderId: sender.id, receiverId: targetId });
        }
        if (type === 'transfer:complete' || type === 'transfer:cancel') {
          if (transferId) {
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroDrop server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AeroDrop server:', err);
  process.exit(1);
});
