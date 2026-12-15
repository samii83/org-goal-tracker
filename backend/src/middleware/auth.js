import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";

export async function requireAuth(req, res, next) {
  const [scheme, token] = (req.get("authorization") || "").split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Authentication required." });
  }

  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: "Invalid or expired token." });
  }

  const [rows] = await pool.execute(
    "SELECT id, name, email, role, manager_id FROM users WHERE id = ?",
    [claims.id],
  );
  if (!rows[0]) return res.status(401).json({ error: "Account no longer exists." });
  req.user = rows[0];
  return next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "You do not have permission to do that." });
    }
    return next();
  };
}
