import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { KhaaiRoom } from './rooms/KhaaiRoom.js';

const PORT = Number(process.env.PORT || 2567);

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true, game: 'KHAAI' });
});

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
  }),
});

gameServer.define('khaai', KhaaiRoom);

httpServer.listen(PORT, () => {
  console.log(`[KHAAI Server] Listening on ws://localhost:${PORT}`);
});
