import { Router } from "express";
import * as sessionController from "../controllers/session.controller";
import { authMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/rbac.middleware";

const router = Router();

// POST /api/sessions — agent only
router.post(
  "/",
  authMiddleware,
  requireRole("agent"),
  sessionController.createSession
);

// GET /api/sessions — agent only (paginated list)
router.get(
  "/",
  authMiddleware,
  requireRole("agent"),
  sessionController.listSessions
);

// POST /api/sessions/join — public (customers may be unauthenticated)
// NOTE: must be registered before /:id to avoid "join" being treated as an id param
router.post("/join", sessionController.joinSession);

// GET /api/sessions/:id — any authenticated user
router.get("/:id", authMiddleware, sessionController.getSession);

// DELETE /api/sessions/:id — agent only (ends the session)
router.delete(
  "/:id",
  authMiddleware,
  requireRole("agent"),
  sessionController.endSession
);

// GET /api/sessions/:id/chat — any authenticated user
router.get("/:id/chat", authMiddleware, sessionController.getSessionChat);

// GET /api/sessions/:id/files — any authenticated user
router.get("/:id/files", authMiddleware, sessionController.getSessionFiles);

// GET /api/sessions/:id/summary — any authenticated user
router.get("/:id/summary", authMiddleware, sessionController.getSessionSummary);

// GET /api/sessions/:id/transcript — any authenticated user
router.get("/:id/transcript", authMiddleware, sessionController.getSessionTranscript);

export default router;
