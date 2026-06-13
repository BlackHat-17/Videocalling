/**
 * Unit tests for Task 3: JWT Authentication and RBAC Backend
 *
 * Tests cover:
 *  - JWT sign and verify (valid, expired, tampered)
 *  - bcrypt hash and compare
 *  - authMiddleware (valid token, missing header, expired token, bad token)
 *  - requireRole factory (allowed role, denied role, missing user)
 */

import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { Request, Response, NextFunction } from "express";

// ─── Minimal env setup so config resolves without a real .env ──────────────────
process.env.JWT_SECRET = "test-jwt-secret-key";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-key";
process.env.NODE_ENV = "test";

// Import after env is set
import { authMiddleware } from "../api/middleware/auth.middleware";
import { requireRole } from "../api/middleware/rbac.middleware";

// ────────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────────

const JWT_SECRET = "test-jwt-secret-key";

function makeToken(
  payload: Record<string, unknown>,
  secret: string = JWT_SECRET,
  options: jwt.SignOptions = { expiresIn: "1h" }
): string {
  return jwt.sign(payload, secret, options);
}

/** Create a lightweight mock Request */
function mockReq(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    cookies: {},
    ...overrides,
  } as unknown as Request;
}

/** Create a spy-enabled mock Response */
function mockRes(): { res: Response; statusMock: jest.Mock; jsonMock: jest.Mock } {
  const jsonMock = jest.fn().mockReturnThis();
  const statusMock = jest.fn().mockReturnThis();
  const res = {
    status: statusMock,
    json: jsonMock,
  } as unknown as Response;

  // Chain: res.status(x).json(y)
  statusMock.mockReturnValue({ json: jsonMock });

  return { res, statusMock, jsonMock };
}

// ────────────────────────────────────────────────────────────────────────────────
// 1. JWT sign / verify
// ────────────────────────────────────────────────────────────────────────────────

describe("JWT sign / verify", () => {
  const payload = { userId: "user-1", role: "agent", email: "agent@test.com" };

  it("signs a token and verifies the payload correctly", () => {
    const token = makeToken(payload);
    const decoded = jwt.verify(token, JWT_SECRET) as typeof payload & { iat: number; exp: number };

    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.role).toBe(payload.role);
    expect(decoded.email).toBe(payload.email);
    expect(decoded.iat).toBeDefined();
    expect(decoded.exp).toBeDefined();
  });

  it("throws when verified with the wrong secret", () => {
    const token = makeToken(payload);
    expect(() => jwt.verify(token, "wrong-secret")).toThrow(jwt.JsonWebTokenError);
  });

  it("throws TokenExpiredError for an expired token", () => {
    const token = makeToken(payload, JWT_SECRET, { expiresIn: -1 }); // already expired
    expect(() => jwt.verify(token, JWT_SECRET)).toThrow(jwt.TokenExpiredError);
  });

  it("throws on a tampered token payload", () => {
    const token = makeToken(payload);
    // Tamper the payload section (second segment)
    const parts = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...payload, role: "admin" })
    ).toString("base64url");
    const tampered = [parts[0], tamperedPayload, parts[2]].join(".");
    expect(() => jwt.verify(tampered, JWT_SECRET)).toThrow();
  });

  it("throws on a completely invalid (non-JWT) string", () => {
    expect(() => jwt.verify("not.a.token", JWT_SECRET)).toThrow();
  });
});

// ────────────────────────────────────────────────────────────────────────────────
// 2. bcrypt hash / compare
// ────────────────────────────────────────────────────────────────────────────────

describe("bcrypt hash / compare", () => {
  const password = "SecurePass123!";

  it("hashes a password and compare returns true for matching password", async () => {
    const hash = await bcrypt.hash(password, 10); // cost 10 for test speed
    const match = await bcrypt.compare(password, hash);
    expect(match).toBe(true);
  });

  it("compare returns false for a wrong password", async () => {
    const hash = await bcrypt.hash(password, 10);
    const match = await bcrypt.compare("WrongPassword!", hash);
    expect(match).toBe(false);
  });

  it("produces different hashes for the same password (salted)", async () => {
    const hash1 = await bcrypt.hash(password, 10);
    const hash2 = await bcrypt.hash(password, 10);
    expect(hash1).not.toBe(hash2);
  });

  it("compare is case-sensitive", async () => {
    const hash = await bcrypt.hash(password, 10);
    const match = await bcrypt.compare(password.toUpperCase(), hash);
    expect(match).toBe(false);
  });
});

// ────────────────────────────────────────────────────────────────────────────────
// 3. authMiddleware
// ────────────────────────────────────────────────────────────────────────────────

describe("authMiddleware", () => {
  const payload = { userId: "user-abc", role: "agent", email: "agent@test.com" };
  const next: NextFunction = jest.fn();

  beforeEach(() => {
    (next as jest.Mock).mockClear();
  });

  it("calls next() and sets req.user when a valid Bearer token is provided", () => {
    const token = makeToken(payload);
    const req = mockReq({ headers: { authorization: `Bearer ${token}` } });
    const { res } = mockRes();

    authMiddleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toMatchObject({
      userId: payload.userId,
      role: payload.role,
      email: payload.email,
    });
  });

  it("returns 401 when Authorization header is missing", () => {
    const req = mockReq({ headers: {} });
    const { res, statusMock, jsonMock } = mockRes();

    authMiddleware(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(401);
    expect(jsonMock).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header does not start with Bearer", () => {
    const token = makeToken(payload);
    const req = mockReq({ headers: { authorization: `Token ${token}` } });
    const { res, statusMock } = mockRes();

    authMiddleware(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 with 'Token expired' for an expired token", () => {
    const expiredToken = makeToken(payload, JWT_SECRET, { expiresIn: -1 });
    const req = mockReq({ headers: { authorization: `Bearer ${expiredToken}` } });
    const { res, statusMock, jsonMock } = mockRes();

    authMiddleware(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(401);
    expect(jsonMock).toHaveBeenCalledWith(expect.objectContaining({ error: "Token expired" }));
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 with 'Invalid token' for a tampered/invalid token", () => {
    const req = mockReq({ headers: { authorization: "Bearer totally.invalid.token" } });
    const { res, statusMock, jsonMock } = mockRes();

    authMiddleware(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(401);
    expect(jsonMock).toHaveBeenCalledWith(expect.objectContaining({ error: "Invalid token" }));
    expect(next).not.toHaveBeenCalled();
  });
});

// ────────────────────────────────────────────────────────────────────────────────
// 4. requireRole middleware factory
// ────────────────────────────────────────────────────────────────────────────────

describe("requireRole", () => {
  const next: NextFunction = jest.fn();

  beforeEach(() => {
    (next as jest.Mock).mockClear();
  });

  it("calls next() when req.user.role is in the allowed list", () => {
    const req = mockReq();
    req.user = { userId: "u1", role: "agent", email: "a@test.com" };
    const { res } = mockRes();

    requireRole("agent", "admin")(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("returns 403 when req.user.role is not in the allowed list", () => {
    const req = mockReq();
    req.user = { userId: "u2", role: "customer", email: "c@test.com" };
    const { res, statusMock, jsonMock } = mockRes();

    requireRole("agent", "admin")(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(403);
    expect(jsonMock).toHaveBeenCalledWith({ error: "Forbidden" });
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 when req.user is not set (unauthenticated)", () => {
    const req = mockReq();
    // req.user is undefined
    const { res, statusMock } = mockRes();

    requireRole("agent")(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("allows admin role through an agent-only gate", () => {
    const req = mockReq();
    req.user = { userId: "u3", role: "admin", email: "admin@test.com" };
    const { res } = mockRes();

    requireRole("agent", "admin")(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("correctly restricts when a single role is specified", () => {
    const req = mockReq();
    req.user = { userId: "u4", role: "agent", email: "a@test.com" };
    const { res, statusMock } = mockRes();

    requireRole("customer")(req, res, next);

    expect(statusMock).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
