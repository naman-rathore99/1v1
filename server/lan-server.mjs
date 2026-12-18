import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import { extname, normalize, resolve } from 'node:path';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8787);
const DIST_DIR = resolve('dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const httpServer = http.createServer(async (req, res) => {
  try {
    const reqPath = (req.url || '/').split('?')[0];
    const cleanRel = normalize(reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, ''));
    const filePath = resolve(DIST_DIR, cleanRel);
    if (!filePath.startsWith(DIST_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const st = await stat(filePath).catch(() => null);
    if (!st || !st.isFile()) {
      res.writeHead(404);
      res.end('Not found. Run `npm run build` or `npm run lan` first.');
      return;
    }
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch (err) {
    res.writeHead(500);
    res.end(String(err.message || err));
  }
});

const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
const rooms = new Map();

function getRoom(code) {
  if (!rooms.has(code)) {
    rooms.set(code, {
      players: [],
      roundNum: 1,
      mapId: 'sector7',
      roundEnding: false,
      roundTimer: null,
    });
  }
  return rooms.get(code);
}

function broadcast(room, payload, excludeWs = null) {
  const json = JSON.stringify(payload);
  for (const p of room.players) {
    if (p.ws !== excludeWs && p.ws.readyState === 1) {
      p.ws.send(json);
    }
  }
}

function scheduleNextRound(room) {
  if (room.roundEnding) return;
  room.roundEnding = true;
  clearTimeout(room.roundTimer);
  room.roundTimer = setTimeout(() => {
    room.roundEnding = false;
    if (room.players.length === 0) return;
    room.roundNum += 1;
    broadcast(room, { type: 'round_reset', roundNum: room.roundNum });
  }, 2700);
}

wss.on('connection', (ws) => {
  let currentRoom = null;
  let role = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      const code = String(msg.room || 'DUEL').toUpperCase().slice(0, 6);
      const room = getRoom(code);
      if (room.players.length >= 2) {
        ws.send(JSON.stringify({ type: 'error', message: `Room ${code} is full (2/2).` }));
        ws.close();
        return;
      }

      // Always assign the vacant role so reconnects never produce two alphas or two bravos
      const hasAlpha = room.players.some((p) => p.role === 'alpha');
      role = hasAlpha ? 'bravo' : 'alpha';
      currentRoom = code;
      room.players.push({ ws, role, deployed: false });

      ws.send(JSON.stringify({ type: 'joined', room: code, role, mapId: room.mapId, playerCount: room.players.length }));
      broadcast(room, { type: 'room_state', playerCount: room.players.length, mapId: room.mapId });
      return;
    }

    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    if (msg.type === 'select_map' && role === 'alpha' && typeof msg.mapId === 'string') {
      room.mapId = msg.mapId;
      broadcast(room, { type: 'room_state', playerCount: room.players.length, mapId: room.mapId });
      return;
    }

    if (msg.type === 'player_ready') {
      const me = room.players.find((p) => p.ws === ws);
      if (me) me.deployed = true;
      if (role === 'alpha' && typeof msg.mapId === 'string') {
        room.mapId = msg.mapId;
      }
      // When both players have deployed (or rematch), synchronize Round 1 & arena map for both simultaneously
      if (room.players.length === 2 && room.players.every((p) => p.deployed)) {
        clearTimeout(room.roundTimer);
        room.roundEnding = false;
        room.roundNum = 1;
        broadcast(room, { type: 'match_sync', roundNum: 1, mapId: room.mapId });
      }
      return;
    }

    if (msg.type === 'eliminated' || msg.type === 'overtime_win' || msg.type === 'round_timeout') {
      broadcast(room, { ...msg, from: role }, ws);
      scheduleNextRound(room);
      return;
    }

    // Relay gameplay events to opponent in same room
    broadcast(room, { ...msg, from: role }, ws);
  });

  ws.on('close', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;
    room.players = room.players.filter((p) => p.ws !== ws);
    broadcast(room, { type: 'opponent_left', playerCount: room.players.length });
    if (room.players.length === 0) {
      clearTimeout(room.roundTimer);
      rooms.delete(currentRoom);
    }
  });
});

function getWifiIPv4List() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(nets)) {
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        out.push({ name, address: addr.address });
      }
    }
  }
  return out;
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('\nIRONFRONT 1v1 LAN/WiFi Server Running!');
  console.log(`  Local (Host PC):    http://localhost:${PORT}`);
  const ips = getWifiIPv4List();
  if (ips.length === 0) {
    console.log(`  Same WiFi:          Check ipconfig -> http://<IPv4>:${PORT}`);
  } else {
    for (const ip of ips) {
      console.log(`  Same WiFi (${ip.name}): http://${ip.address}:${PORT}`);
    }
  }
  console.log(`  WebSocket Endpoint: ws://<HOST>:${PORT}/ws\n`);
});
