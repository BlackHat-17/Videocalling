import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { logger } from "../shared/logger";
import { config } from "../shared/config";
import { registry } from "../metrics/prometheus";

import authRoutes from "./routes/auth.routes";
import sessionRoutes from "./routes/session.routes";
import fileRoutes from "./routes/file.routes";
import recordingRoutes from "./routes/recording.routes";
import adminRoutes from "./routes/admin.routes";
import { startCleanupJob } from "./controllers/session.controller";
import { sfuService } from "../sfu/SFUService";
import { initWorkerPool } from "../sfu/WorkerPool";
import { ensureBucket } from "../storage/MinioClient";

const app = express();

app.use(helmet());
app.use(cors({ origin: "*", credentials: true }));
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use(morgan("combined"));

// Health probe
app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "api", timestamp: new Date().toISOString() });
});

// Prometheus metrics endpoint
app.get("/metrics", async (_req, res) => {
  res.set("Content-Type", registry.contentType);
  res.end(await registry.metrics());
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/recordings", recordingRoutes);
app.use("/api/admin", adminRoutes);

// SFU RTP capabilities — used by clients to initialise their mediasoup Device
app.get("/api/sfu/rtp-capabilities", (req: express.Request, res: express.Response) => {
  const { sessionId } = req.query as { sessionId?: string };

  if (!sessionId) {
    res.status(400).json({ error: "sessionId query param required" });
    return;
  }

  const caps = sfuService.getRtpCapabilities(sessionId);

  if (!caps) {
    res.status(404).json({ error: "No router found for this session" });
    return;
  }

  res.json({ rtpCapabilities: caps });
});

// Tool registry stub
app.get("/api/tools/registry", (_req, res) => {
  res.status(501).json({ message: "Not implemented — see Task 13" });
});

// Error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ service: "api", message: err.message, stack: err.stack });
  res.status(500).json({ message: "Internal server error" });
});

const PORT = config.PORT ?? 4000;
app.listen(PORT, () => {
  logger.info({ service: "api", message: `API server listening on port ${PORT}` });
  startCleanupJob();
  // Initialise the mediasoup Worker pool (one Worker per CPU core)
  initWorkerPool().catch((err: Error) => {
    logger.error({ service: "api", message: "Failed to initialise mediasoup worker pool", error: err.message });
  });
  // Ensure required MinIO buckets exist
  Promise.all([
    ensureBucket('session-files'),
    ensureBucket('recordings'),
  ]).catch((err: Error) => {
    logger.error({ service: "api", message: "Failed to ensure MinIO buckets", error: err.message });
  });
});

export default app;
