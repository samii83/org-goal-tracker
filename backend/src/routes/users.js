import { Router } from "express";
import { pool } from "../config/db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { validateId } from "../middleware/validate-id.js";
import { updateUserSchema } from "../domain/schemas.js";

export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get("/", requireRole("manager", "admin"), async (req, res) => {
  const [rows] = req.user.role === "admin"
    ? await pool.execute(
      "SELECT id, name, email, role, manager_id FROM users ORDER BY name",
    )
    : await pool.execute(
      "SELECT id, name, email, role, manager_id FROM users WHERE manager_id = ? ORDER BY name",
      [req.user.id],
    );
  return res.json({ users: rows });
});

usersRouter.patch("/:id", requireRole("admin"), validateId(), validate(updateUserSchema), async (req, res) => {
  const userId = Number(req.params.id);
  if (userId === Number(req.user.id)) {
    return res.status(400).json({ error: "You cannot change your own account role." });
  }

  const [existingRows] = await pool.execute(
    "SELECT id, role, manager_id FROM users WHERE id = ?",
    [userId],
  );
  if (!existingRows[0]) return res.status(404).json({ error: "User not found." });

  const role = req.body.role ?? existingRows[0].role;
  const managerId = req.body.manager_id === undefined
    ? existingRows[0].manager_id
    : req.body.manager_id;

  if (role !== "employee" && managerId !== null) {
    return res.status(400).json({ error: "Only employees can have a reporting manager." });
  }
  if (managerId !== null) {
    if (Number(managerId) === userId) {
      return res.status(400).json({ error: "A user cannot report to themselves." });
    }
    const [managerRows] = await pool.execute(
      "SELECT id FROM users WHERE id = ? AND role = 'manager'",
      [managerId],
    );
    if (!managerRows[0]) {
      return res.status(400).json({ error: "The reporting manager must have the manager role." });
    }
  }

  await pool.execute(
    "UPDATE users SET role = ?, manager_id = ? WHERE id = ?",
    [role, managerId, userId],
  );
  return res.json({ message: "User updated." });
});
