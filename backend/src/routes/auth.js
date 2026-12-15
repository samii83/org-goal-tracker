import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../domain/schemas.js";

export const authRouter = Router();

function issueToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "12h" },
  );
}

authRouter.post("/register", validate(registerSchema), async (req, res) => {
  const { name, email, password } = req.body;
  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const [result] = await pool.execute(
      "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
      [name, email, passwordHash],
    );
    const user = { id: result.insertId, name, email, role: "employee" };
    return res.status(201).json({ user, token: issueToken(user) });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "An account with that email already exists." });
    }
    throw error;
  }
});

authRouter.post("/login", validate(loginSchema), async (req, res) => {
  const [rows] = await pool.execute(
    "SELECT id, name, email, password_hash, role FROM users WHERE email = ?",
    [req.body.email],
  );
  const user = rows[0];
  if (!user || !(await bcrypt.compare(req.body.password, user.password_hash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }

  const publicUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  return res.json({ user: publicUser, token: issueToken(publicUser) });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  return res.json({ user: req.user });
});
