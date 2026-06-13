import { Router } from "express";
import * as authController from "../controllers/auth.controller";
import { authMiddleware } from "../middleware/auth.middleware";

const router = Router();

// POST /api/auth/register
router.post("/register", authController.register);

// POST /api/auth/login
router.post("/login", authController.login);

// POST /api/auth/refresh  — reads HttpOnly cookie
router.post("/refresh", authController.refresh);

// POST /api/auth/logout  — requires valid access token
router.post("/logout", authMiddleware, authController.logout);

// GET /api/auth/me — requires valid access token
router.get("/me", authMiddleware, authController.me);

export default router;
