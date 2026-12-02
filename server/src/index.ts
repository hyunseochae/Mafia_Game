import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { Server } from 'socket.io';
import { registerGame } from './game';

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  transports: ['websocket', 'polling'],
  pingInterval: 20_000,
  pingTimeout: 30_000,
  maxHttpBufferSize: 1e5,
});

app.get('/health', (_req, res) => {
  res.status(200).send('OK');
});

const clientDist = path.resolve(__dirname, '../../client/dist');
if (process.env.NODE_ENV === 'production' || fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

registerGame(io);

server.listen(PORT, () => {
  console.log(`Mafia server listening on :${PORT}`);
});
