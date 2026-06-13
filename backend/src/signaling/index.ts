import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import express from 'express';
import { createSignalingServer } from './SignalingServer';
import { initWorkerPool } from '../sfu/WorkerPool';
import { logger } from '../shared/logger';
import { config } from '../shared/config';
import { registry } from '../metrics/prometheus';

const app = express();
app.use(express.json());

// Health probe
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'signaling', timestamp: new Date().toISOString() });
});

// Prometheus metrics endpoint
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
});

const httpServer = http.createServer(app);

// Attach Socket.IO signaling server
const io = createSignalingServer(httpServer);

// Internal broadcast endpoint — called by the API service to emit events to a session room
app.post('/internal/broadcast', (req, res) => {
  const { sessionId, event, data } = req.body as {
    sessionId?: string;
    event?: string;
    data?: unknown;
  };

  if (!sessionId || !event) {
    res.status(400).json({ error: 'sessionId and event are required' });
    return;
  }

  io.to(sessionId).emit(event, data ?? {});
  res.json({ ok: true });
});

// Boot mediasoup worker pool then start listening
const PORT = config.SIGNALING_PORT ?? 4001;

initWorkerPool()
  .then(() => {
    httpServer.listen(PORT, () => {
      logger.info({
        service: 'signaling',
        message: `Signaling server listening on port ${PORT}`,
      });
    });
  })
  .catch((err) => {
    logger.error({
      service: 'signaling',
      message: 'Failed to initialize worker pool',
      error: (err as Error).message,
    });
    process.exit(1);
  });

export default httpServer;
