import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import {
  startRecording,
  stopRecording,
  getRecording,
} from '../controllers/recording.controller';

const router = Router();

// POST /api/recordings/start — agent only
router.post(
  '/start',
  authMiddleware,
  requireRole('agent'),
  startRecording
);

// POST /api/recordings/stop — agent only
router.post(
  '/stop',
  authMiddleware,
  requireRole('agent'),
  stopRecording
);

// GET /api/recordings/:sessionId — any authenticated user
router.get(
  '/:sessionId',
  authMiddleware,
  getRecording
);

export default router;
