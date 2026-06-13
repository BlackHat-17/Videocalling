import { Request, Response, NextFunction } from "express";

/**
 * Factory that returns Express middleware which enforces that the
 * authenticated user has one of the specified roles.
 *
 * Must be used AFTER authMiddleware so that req.user is populated.
 */
export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    next();
  };
}
