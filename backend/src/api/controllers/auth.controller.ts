import { Request, Response } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { pool } from "../../db/postgres";
import { userRepository } from "../../db/repositories/UserRepository";
import { config } from "../../shared/config";
import { logger } from "../../shared/logger";

const BCRYPT_COST = 12;

/** Strip the password_hash field before returning user data */
function sanitizeUser(user: Record<string, unknown>): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { password_hash, ...safe } = user;
  return safe;
}

/** Hash a refresh token for safe DB storage */
function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * POST /api/auth/register
 * Body: { email, password, fullName?, role }
 */
export async function register(req: Request, res: Response): Promise<void> {
  const { email, password, fullName, role } = req.body as {
    email?: string;
    password?: string;
    fullName?: string;
    role?: string;
  };

  // Validation
  if (!email || typeof email !== "string" || !email.includes("@")) {
    res.status(400).json({ error: "A valid email is required" });
    return;
  }
  if (!password || typeof password !== "string" || password.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" });
    return;
  }
  if (!role || !["agent", "customer", "admin"].includes(role)) {
    res.status(400).json({ error: "Role must be one of: agent, customer, admin" });
    return;
  }

  // Check uniqueness
  const existing = await userRepository.findByEmail(email.toLowerCase());
  if (existing) {
    res.status(409).json({ error: "Email already registered" });
    return;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  const user = await userRepository.create({
    email: email.toLowerCase(),
    passwordHash,
    fullName: fullName,
    role: role as "agent" | "customer" | "admin",
  });

  logger.info({ service: "auth", message: "User registered", userId: user.id, role: user.role });

  res.status(201).json({ user: sanitizeUser(user as unknown as Record<string, unknown>) });
}

/**
 * POST /api/auth/login
 * Body: { email, password }
 */
export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required" });
    return;
  }

  const user = await userRepository.findByEmail(email.toLowerCase());
  if (!user || !user.is_active) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const passwordMatch = await bcrypt.compare(password, user.password_hash);
  if (!passwordMatch) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  // Sign access token (24h)
  const accessToken = jwt.sign(
    { userId: user.id, role: user.role, email: user.email },
    config.JWT_SECRET,
    { expiresIn: config.JWT_ACCESS_EXPIRY, algorithm: "HS256" }
  );

  // Sign refresh token (7d) — store hash in DB
  const refreshToken = jwt.sign(
    { userId: user.id },
    config.JWT_REFRESH_SECRET,
    { expiresIn: config.JWT_REFRESH_EXPIRY, algorithm: "HS256" }
  );

  const tokenHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [user.id, tokenHash, expiresAt]
  );

  // Set HttpOnly cookie
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
    path: "/",
  });

  logger.info({ service: "auth", message: "User logged in", userId: user.id });

  res.json({
    accessToken,
    user: sanitizeUser(user as unknown as Record<string, unknown>),
  });
}

/**
 * POST /api/auth/refresh
 * Reads refreshToken cookie, validates against DB, issues new accessToken
 */
export async function refresh(req: Request, res: Response): Promise<void> {
  const refreshToken: string | undefined = req.cookies?.refreshToken;

  if (!refreshToken) {
    res.status(401).json({ error: "No refresh token provided" });
    return;
  }

  // Verify JWT signature first
  let decoded: { userId: string };
  try {
    decoded = jwt.verify(refreshToken, config.JWT_REFRESH_SECRET) as { userId: string };
  } catch {
    res.status(401).json({ error: "Invalid or expired refresh token" });
    return;
  }

  // Check token hash in DB
  const tokenHash = hashRefreshToken(refreshToken);
  const result = await pool.query<{
    id: string;
    expires_at: Date;
    revoked: boolean;
    user_id: string;
  }>(
    `SELECT id, expires_at, revoked, user_id
     FROM refresh_tokens
     WHERE token_hash = $1`,
    [tokenHash]
  );

  const record = result.rows[0];
  if (!record) {
    res.status(401).json({ error: "Refresh token not found" });
    return;
  }
  if (record.revoked) {
    res.status(401).json({ error: "Refresh token has been revoked" });
    return;
  }
  if (new Date(record.expires_at) < new Date()) {
    res.status(401).json({ error: "Refresh token has expired" });
    return;
  }

  // Fetch user to embed fresh role/email in new access token
  const user = await userRepository.findById(decoded.userId);
  if (!user || !user.is_active) {
    res.status(401).json({ error: "User not found or inactive" });
    return;
  }

  const accessToken = jwt.sign(
    { userId: user.id, role: user.role, email: user.email },
    config.JWT_SECRET,
    { expiresIn: config.JWT_ACCESS_EXPIRY, algorithm: "HS256" }
  );

  res.json({ accessToken });
}

/**
 * POST /api/auth/logout
 * Revokes the refresh token and clears the cookie
 */
export async function logout(req: Request, res: Response): Promise<void> {
  const refreshToken: string | undefined = req.cookies?.refreshToken;

  if (refreshToken) {
    const tokenHash = hashRefreshToken(refreshToken);
    await pool.query(
      `UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1`,
      [tokenHash]
    );
  }

  res.clearCookie("refreshToken", { path: "/" });

  logger.info({ service: "auth", message: "User logged out", userId: req.user?.userId });

  res.status(200).json({ message: "Logged out successfully" });
}

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile (from JWT via auth middleware)
 */
export async function me(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const user = await userRepository.findById(req.user.userId);
  if (!user || !user.is_active) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json({ user: sanitizeUser(user as unknown as Record<string, unknown>) });
}
