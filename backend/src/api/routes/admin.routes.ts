import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import * as adminController from '../controllers/admin.controller';

const router = Router();

// All admin routes require authentication + admin role
router.use(authMiddleware, requireRole('admin'));

router.get('/sessions/live', adminController.getLiveSessions);
router.get('/sessions', adminController.getAllSessions);
router.delete('/sessions/:id', adminController.forceEndSession);
router.get('/metrics', adminController.getMetrics);
router.get('/tickets/metrics', adminController.getTicketMetrics);
router.get('/agents/performance', adminController.getAgentPerformance);
router.get('/recordings', adminController.getRecordingsList);

export default router;
