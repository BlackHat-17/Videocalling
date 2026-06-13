import { Router } from 'express';
import multer from 'multer';
import { authMiddleware } from '../middleware/auth.middleware';
import {
  uploadFileHandler,
  downloadFile,
  getFileAnalysis,
} from '../controllers/file.controller';

const router = Router();

// multer: memory storage, 50 MB per file
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// POST /api/files/upload
router.post(
  '/upload',
  authMiddleware,
  upload.single('file'),
  uploadFileHandler
);

// GET /api/files/:id/download
router.get('/:id/download', authMiddleware, downloadFile);

// GET /api/files/:id/analysis
router.get('/:id/analysis', authMiddleware, getFileAnalysis);

export default router;
