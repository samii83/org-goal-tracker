import { Router } from "express";
import { pool } from "../config/db.js";
import { canReadGoal, canReviewGoal } from "../domain/goal-access.js";
import {
  createGoalSchema,
  reviewSchema,
  updateGoalSchema,
} from "../domain/schemas.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { validateId } from "../middleware/validate-id.js";

export const goalsRouter = Router();
goalsRouter.use(requireAuth);

const goalSelect = `
  SELECT g.id, g.owner_id, u.name AS owner_name, u.manager_id,
         g.title, g.description, g.target_date, g.progress, g.status,
         g.created_at, g.updated_at
  FROM goals g
  JOIN users u ON u.id = g.owner_id
`;

async function findGoal(id) {
  const [rows] = await pool.execute(`${goalSelect} WHERE g.id = ?`, [id]);
  return rows[0];
}

async function addHistory(connection, goalId, actorId, action, comments = null) {
  await connection.execute(
    "INSERT INTO approval_records (goal_id, actor_id, action, comments) VALUES (?, ?, ?, ?)",
    [goalId, actorId, action, comments],
  );
}

goalsRouter.get("/", async (req, res) => {
  let sql = goalSelect;
  const parameters = [];
  if (req.user.role === "admin") {
    sql += " ORDER BY g.updated_at DESC";
  } else if (req.user.role === "manager") {
    sql += " WHERE g.owner_id = ? OR u.manager_id = ? ORDER BY g.updated_at DESC";
    parameters.push(req.user.id, req.user.id);
  } else {
    sql += " WHERE g.owner_id = ? ORDER BY g.updated_at DESC";
    parameters.push(req.user.id);
  }
  const [rows] = await pool.execute(sql, parameters);
  return res.json({ goals: rows });
});

goalsRouter.post("/", validate(createGoalSchema), async (req, res) => {
  const { title, description, target_date: targetDate } = req.body;
  const [result] = await pool.execute(
    "INSERT INTO goals (owner_id, title, description, target_date) VALUES (?, ?, ?, ?)",
    [req.user.id, title, description, targetDate],
  );
  return res.status(201).json({ goal: await findGoal(result.insertId) });
});

goalsRouter.get("/:id", validateId(), async (req, res) => {
  const goal = await findGoal(req.params.id);
  if (!goal) return res.status(404).json({ error: "Goal not found." });
  if (!canReadGoal(req.user, goal)) return res.status(403).json({ error: "You cannot view this goal." });

  const [history] = await pool.execute(
    `SELECT a.id, a.action, a.comments, a.created_at, u.id AS actor_id, u.name AS actor_name
     FROM approval_records a JOIN users u ON u.id = a.actor_id
     WHERE a.goal_id = ? ORDER BY a.created_at, a.id`,
    [goal.id],
  );
  return res.json({ goal, approval_records: history });
});

goalsRouter.patch("/:id", validateId(), validate(updateGoalSchema), async (req, res) => {
  const goal = await findGoal(req.params.id);
  if (!goal) return res.status(404).json({ error: "Goal not found." });
  if (Number(goal.owner_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: "Only the goal owner can update it." });
  }
  if (goal.status === "pending") {
    return res.status(409).json({ error: "A pending goal cannot be changed while it is under review." });
  }

  const fields = Object.keys(req.body);
  const nonProgressFields = fields.some((field) => field !== "progress");
  if (nonProgressFields && !["draft", "rejected"].includes(goal.status)) {
    return res.status(409).json({ error: "Approved goals allow progress updates only." });
  }
  const assignments = fields.map((field) => `${field} = ?`).join(", ");
  await pool.execute(
    `UPDATE goals SET ${assignments} WHERE id = ?`,
    [...fields.map((field) => req.body[field]), goal.id],
  );
  return res.json({ goal: await findGoal(goal.id) });
});

goalsRouter.delete("/:id", validateId(), async (req, res) => {
  const goal = await findGoal(req.params.id);
  if (!goal) return res.status(404).json({ error: "Goal not found." });
  if (Number(goal.owner_id) !== Number(req.user.id) && req.user.role !== "admin") {
    return res.status(403).json({ error: "Only the owner or an administrator can delete this goal." });
  }
  if (goal.status === "pending") {
    return res.status(409).json({ error: "A goal cannot be deleted while it is under review." });
  }
  await pool.execute("DELETE FROM goals WHERE id = ?", [goal.id]);
  return res.status(204).end();
});

goalsRouter.post("/:id/submit", validateId(), async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `${goalSelect} WHERE g.id = ? FOR UPDATE`,
      [req.params.id],
    );
    const goal = rows[0];
    if (!goal) {
      await connection.rollback();
      return res.status(404).json({ error: "Goal not found." });
    }
    if (Number(goal.owner_id) !== Number(req.user.id)) {
      await connection.rollback();
      return res.status(403).json({ error: "Only the goal owner can submit it." });
    }
    if (!["draft", "rejected"].includes(goal.status)) {
      await connection.rollback();
      return res.status(409).json({ error: "Only draft or rejected goals can be submitted." });
    }
    await connection.execute("UPDATE goals SET status = 'pending' WHERE id = ?", [goal.id]);
    await addHistory(connection, goal.id, req.user.id, "submitted");
    await connection.commit();
    return res.json({ goal: await findGoal(goal.id) });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

goalsRouter.post("/:id/review", validateId(), validate(reviewSchema), async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `${goalSelect} WHERE g.id = ? FOR UPDATE`,
      [req.params.id],
    );
    const goal = rows[0];
    if (!goal) {
      await connection.rollback();
      return res.status(404).json({ error: "Goal not found." });
    }
    if (!canReviewGoal(req.user, goal)) {
      await connection.rollback();
      return res.status(403).json({ error: "Only the assigned manager or an administrator can review this goal." });
    }
    if (goal.status !== "pending") {
      await connection.rollback();
      return res.status(409).json({ error: "Only pending goals can be reviewed." });
    }
    await connection.execute("UPDATE goals SET status = ? WHERE id = ?", [
      req.body.decision,
      goal.id,
    ]);
    await addHistory(connection, goal.id, req.user.id, req.body.decision, req.body.comments || null);
    await connection.commit();
    return res.json({ goal: await findGoal(goal.id) });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});
