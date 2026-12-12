import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server, matchMaker } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { KhaaiRoom } from './rooms/KhaaiRoom.js';

const PORT = Number(process.env.PORT || 2567);

const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function resolveCorsOrigin(requestOrigin?: string): string {
  if (!allowedOrigins.length) return requestOrigin || 'http://localhost:5173';
  if (requestOrigin && allowedOrigins.includes(requestOrigin)) return requestOrigin;
  return allowedOrigins[0];
}

const app = express();
app.use(
  cors({
    origin: (origin, cb) => cb(null, resolveCorsOrigin(origin)),
    credentials: true,
  })
);
app.use(express.json());

// Allow Colyseus matchmake XHR/fetch requests with credentials from any dev/prod origin
const ctrl = matchMaker.controller as unknown as {
  getCorsHeaders?: (headers?: Record<string, unknown> & { get?: (k: string) => string | null }) => Record<string, string>;
};
ctrl.getCorsHeaders = (headers) => {
  const origin =
    typeof headers?.get === 'function'
      ? headers.get('origin') ?? undefined
      : (headers?.origin as string | undefined);
  return {
    'Access-Control-Allow-Origin': resolveCorsOrigin(origin),
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept, Authorization',
  };
};

app.get('/health', (_req, res) => {
  res.json({ ok: true, game: 'KHAAI' });
});

app.get('/api/rooms', async (_req, res) => {
  try {
    const rooms = await matchMaker.query({ name: 'khaai' });
    res.json(
      rooms.map((r) => ({
        roomId: r.roomId,
        roomCode: (r.metadata?.roomCode as string) || r.roomId.slice(0, 6).toUpperCase(),
        players: Number(r.metadata?.players ?? r.clients),
        maxClients: 8,
        phase: (r.metadata?.phase as string) || 'warmup',
        locked: Boolean(r.metadata?.locked),
      }))
    );
  } catch {
    res.json([]);
  }
});

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
  }),
});

gameServer.define('khaai', KhaaiRoom);

void gameServer.listen(PORT).then(() => {
  console.log(`[KHAAI Server] Listening on ws://localhost:${PORT}`);
});
