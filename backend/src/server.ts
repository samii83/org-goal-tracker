import "dotenv/config";
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import jwt, { type JwtPayload } from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { Server } from "socket.io";
import { PrismaClient, GoalStatus, UserRole, ApprovalAction, type Prisma } from "@prisma/client";
import { z } from "zod";

const prisma = new PrismaClient();
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.FRONTEND_URL ?? "http://localhost:5173", credentials: true },
});

const accessSecret = process.env.JWT_ACCESS_SECRET ?? "development-access-secret-change-me";
const isProduction = process.env.NODE_ENV === "production";

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: process.env.FRONTEND_URL ?? "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPayload;
    }
  }
}

type AuthPayload = JwtPayload & {
  sub: string;
  organizationId: string;
  role: UserRole;
};

async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies.orgtrack_access;
  if (!token) return res.status(401).json({ title: "Unauthorized", detail: "Authentication required." });
  try {
    req.auth = jwt.verify(token, accessSecret) as AuthPayload;
    next();
  } catch {
    res.status(401).json({ title: "Session expired", detail: "Please sign in again." });
  }
}

function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      res.status(403).json({ title: "Forbidden", detail: "You do not have permission for this action." });
      return;
    }
    next();
  };
}

function accessToken(user: { id: string; organizationId: string; role: UserRole }) {
  return jwt.sign(
    { organizationId: user.organizationId, role: user.role },
    accessSecret,
    { subject: user.id, expiresIn: "15m" },
  );
}

function setAccessCookie(res: Response, token: string) {
  res.cookie("orgtrack_access", token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    maxAge: 15 * 60 * 1000,
  });
}

async function logAudit(req: Request, action: string, resource: string, resourceId?: string, metadata?: object) {
  if (!req.auth) return;
  await prisma.auditLog.create({
    data: {
      organizationId: req.auth.organizationId,
      userId: req.auth.sub,
      action,
      resource,
      resourceId,
      metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : undefined,
    },
  });
}

io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token as string | undefined;
  if (!token) return next(new Error("Authentication required"));
  try {
    const payload = jwt.verify(token, accessSecret) as AuthPayload;
    socket.data.auth = payload;
    socket.join(`organization:${payload.organizationId}`);
    next();
  } catch {
    next(new Error("Invalid session"));
  }
});

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "connected", database_url_configured: true, timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: "degraded", database: "disconnected", timestamp: new Date().toISOString() });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const schema = z.object({ email: z.string().email(), password: z.string().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ title: "Validation failed", errors: parsed.error.flatten().fieldErrors });

  const user = await prisma.user.findFirst({
    where: { email: parsed.data.email.trim().toLowerCase(), status: "ACTIVE" },
  });
  if (!user) return res.status(404).json({ title: "User not found", detail: "Please verify the email address." });

  if (parsed.data.password) {
    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) return res.status(401).json({ title: "Invalid password", detail: "The password is incorrect." });
  }

  const access = accessToken(user);
  const refresh = crypto.randomBytes(48).toString("hex");
  const refreshHash = crypto.createHash("sha256").update(refresh).digest("hex");
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: refreshHash, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
  });
  setAccessCookie(res, access);
  res.cookie("orgtrack_refresh", refresh, { httpOnly: true, secure: isProduction, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json(toUser(user));
});

app.post("/api/auth/logout", authMiddleware, async (req, res) => {
  await logAudit(req, "LOGOUT", "authentication");
  res.clearCookie("orgtrack_access");
  res.clearCookie("orgtrack_refresh");
  res.json({ message: "Logged out successfully" });
});

app.get("/api/auth/me", authMiddleware, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.auth!.sub } });
  if (!user) return res.status(401).json({ title: "Unauthorized" });
  res.json(toUser(user));
});

app.post("/api/auth/refresh", async (req, res) => {
  const refresh = req.cookies.orgtrack_refresh as string | undefined;
  if (!refresh) return res.status(401).json({ title: "Unauthorized" });
  const hash = crypto.createHash("sha256").update(refresh).digest("hex");
  const record = await prisma.refreshToken.findUnique({ where: { tokenHash: hash } });
  if (!record || record.revokedAt || record.expiresAt < new Date()) return res.status(401).json({ title: "Refresh token invalid" });
  await prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date() } });
  const user = await prisma.user.findUnique({ where: { id: record.userId } });
  if (!user) return res.status(401).json({ title: "Unauthorized" });
  const nextRefresh = crypto.randomBytes(48).toString("hex");
  const nextHash = crypto.createHash("sha256").update(nextRefresh).digest("hex");
  await prisma.refreshToken.create({ data: { userId: user.id, tokenHash: nextHash, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) } });
  setAccessCookie(res, accessToken(user));
  res.cookie("orgtrack_refresh", nextRefresh, { httpOnly: true, secure: isProduction, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json({ message: "Refreshed" });
});

app.use("/api", authMiddleware);

app.get("/api/users", async (req, res) => {
  const users = await prisma.user.findMany({
    where: { organizationId: req.auth!.organizationId },
    orderBy: { name: "asc" },
  });
  res.json(users.map((user) => ({ id: user.id, name: user.name, email: user.email, role: user.role.toLowerCase(), dept: user.departmentId ?? "", managerId: user.managerId, teamId: user.teamId })));
});

app.get("/api/teams", async (req, res) => {
  const teams = await prisma.team.findMany({ where: { organizationId: req.auth!.organizationId }, orderBy: { name: "asc" } });
  res.json(teams.map((team) => ({ id: team.id, name: team.name, description: team.description })));
});

app.get("/api/search", async (req, res) => {
  const term = String(req.query.q ?? "").trim();
  if (!term) return res.json([]);
  const [goals, users, teams] = await Promise.all([
    prisma.goal.findMany({ where: { organizationId: req.auth!.organizationId, deletedAt: null, OR: [{ title: { contains: term } }, { description: { contains: term } }] }, take: 8 }),
    prisma.user.findMany({ where: { organizationId: req.auth!.organizationId, OR: [{ name: { contains: term } }, { email: { contains: term } }] }, take: 8 }),
    prisma.team.findMany({ where: { organizationId: req.auth!.organizationId, name: { contains: term } }, take: 5 }),
  ]);
  res.json([
    ...goals.map((goal) => ({ type: "Goal", id: goal.id, title: goal.title, subtitle: goal.category })),
    ...users.map((user) => ({ type: "Employee", id: user.id, title: user.name, subtitle: `${user.role.toLowerCase()} · ${user.status}` })),
    ...teams.map((team) => ({ type: "Team", id: team.id, title: team.name, subtitle: team.description })),
  ]);
});

app.get("/api/goals", async (req, res) => {
  const employeeId = req.query.employee_id ? String(req.query.employee_id) : undefined;
  const isEmployee = req.auth!.role === UserRole.EMPLOYEE;
  const where: Prisma.GoalWhereInput = {
    organizationId: req.auth!.organizationId,
    deletedAt: null,
    ...(employeeId ? { ownerId: employeeId } : {}),
  };
  if (isEmployee) where.ownerId = req.auth!.sub;
  const goals = await prisma.goal.findMany({
    where,
    include: { progressUpdates: { orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" },
  });
  res.json(goals.map(toGoal));
});

app.post("/api/goals", async (req, res) => {
  const schema = z.object({
    thrustArea: z.string().min(1).max(100),
    title: z.string().min(1).max(255),
    description: z.string().max(2000).optional().default(""),
    uom: z.enum(["Numeric (Higher is Better)", "Numeric (Lower is Better)", "Timeline", "Zero-based"]),
    target: z.union([z.string(), z.number()]),
    weightage: z.number().min(10).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ title: "Validation failed", errors: parsed.error.flatten().fieldErrors });

  const ownerId = typeof req.query.employee_id === "string"
    ? String(req.query.employee_id)
    : req.auth!.sub;
  if (req.auth!.role === UserRole.EMPLOYEE && ownerId !== req.auth!.sub) {
    return res.status(403).json({ title: "Forbidden", detail: "Employees can only create goals for themselves." });
  }
  const activeCount = await prisma.goal.count({ where: { organizationId: req.auth!.organizationId, ownerId, status: { notIn: [GoalStatus.REJECTED, GoalStatus.CANCELLED] }, deletedAt: null } });
  if (activeCount >= 8) return res.status(400).json({ title: "Goal limit reached", detail: "Maximum 8 goals allowed per employee." });

  const goal = await prisma.goal.create({
    data: {
      organizationId: req.auth!.organizationId,
      ownerId,
      title: parsed.data.title.trim(),
      description: parsed.data.description.trim(),
      category: parsed.data.thrustArea,
      thrustArea: parsed.data.thrustArea,
      uom: parsed.data.uom,
      targetValue: parsed.data.uom === "Timeline" ? null : Number(parsed.data.target),
      deadline: parsed.data.uom === "Timeline" ? new Date(String(parsed.data.target)) : null,
      weightage: parsed.data.weightage,
      status: GoalStatus.DRAFT,
    },
  });
  await logAudit(req, "GOAL_CREATED", "goal", goal.id, { title: goal.title });
  res.status(201).json(toGoal({ ...goal, progressUpdates: [] }));
});

app.put("/api/goals/:goalId", async (req, res) => {
  const goal = await prisma.goal.findFirst({ where: { id: req.params.goalId, organizationId: req.auth!.organizationId, deletedAt: null }, include: { progressUpdates: true } });
  if (!goal) return res.status(404).json({ title: "Resource not found", detail: "Goal not found." });
  if (req.auth!.role === UserRole.EMPLOYEE && goal.ownerId !== req.auth!.sub) return res.status(403).json({ title: "Forbidden" });
  if (goal.locked && req.auth!.role === UserRole.EMPLOYEE) return res.status(403).json({ title: "Goal is locked", detail: "A locked goal cannot be edited." });

  const data: {
    title?: string;
    description?: string;
    category?: string;
    thrustArea?: string;
    uom?: string;
    targetValue?: number | null;
    deadline?: Date | null;
    weightage?: number;
  } = {};
  if (typeof req.body.title === "string") data.title = req.body.title.trim();
  if (typeof req.body.description === "string") data.description = req.body.description.trim();
  if (typeof req.body.thrustArea === "string") data.thrustArea = req.body.thrustArea; data.category = req.body.thrustArea;
  if (typeof req.body.uom === "string") data.uom = req.body.uom;
  if (req.body.target !== undefined) {
    data.targetValue = req.body.uom === "Timeline" || req.body.target === undefined ? null : Number(req.body.target);
    data.deadline = (req.body.uom === "Timeline" || (goal.uom === "Timeline")) ? new Date(String(req.body.target)) : null;
  }
  if (typeof req.body.weightage === "number") data.weightage = req.body.weightage;
  if (typeof req.body.status === "string") {
    const statusMap: Record<string, GoalStatus> = {
      draft: GoalStatus.DRAFT,
      submitted: GoalStatus.SUBMITTED,
      pending: GoalStatus.PENDING_APPROVAL,
      approved: GoalStatus.APPROVED,
      rejected: GoalStatus.REJECTED,
      completed: GoalStatus.COMPLETED,
      "on hold": GoalStatus.ON_HOLD,
    };
    await prisma.goal.update({ where: { id: goal.id }, data: { ...data, status: statusMap[req.body.status] ?? goal.status } });
  } else {
    await prisma.goal.update({ where: { id: goal.id }, data });
  }
  const updated = await prisma.goal.findUnique({ where: { id: goal.id }, include: { progressUpdates: true } });
  await logAudit(req, "GOAL_UPDATED", "goal", goal.id, { title: updated?.title });
  res.json(toGoal(updated!));
});

app.delete("/api/goals/:goalId", async (req, res) => {
  const goal = await prisma.goal.findFirst({ where: { id: req.params.goalId, organizationId: req.auth!.organizationId, deletedAt: null } });
  if (!goal) return res.status(404).json({ title: "Resource not found", detail: "Goal not found." });
  if (req.auth!.role === UserRole.EMPLOYEE && goal.ownerId !== req.auth!.sub) return res.status(403).json({ title: "Forbidden" });
  if (goal.locked) return res.status(400).json({ title: "Goal is locked", detail: "Cannot delete a locked goal." });
  await prisma.goal.update({ where: { id: goal.id }, data: { deletedAt: new Date() } });
  await logAudit(req, "GOAL_DELETED", "goal", goal.id, { title: goal.title });
  res.json({ message: `Goal '${goal.title}' deleted successfully.` });
});

app.post("/api/goals/submit", async (req, res) => {
  const ownerId = typeof req.query.employee_id === "string" ? String(req.query.employee_id) : req.auth!.sub;
  if (req.auth!.role === UserRole.EMPLOYEE && ownerId !== req.auth!.sub) return res.status(403).json({ title: "Forbidden" });
  const drafts = await prisma.goal.findMany({ where: { organizationId: req.auth!.organizationId, ownerId, deletedAt: null, status: GoalStatus.DRAFT } });
  if (!drafts.length) return res.status(400).json({ title: "No draft goals", detail: "There are no draft goals to submit." });
  const total = await prisma.goal.aggregate({ where: { organizationId: req.auth!.organizationId, ownerId, deletedAt: null, status: { notIn: [GoalStatus.REJECTED, GoalStatus.CANCELLED] } }, _sum: { weightage: true } });
  if (Number(total._sum.weightage ?? 0) !== 100) return res.status(400).json({ title: "Invalid goal weightage", detail: `Total weightage must equal 100%. Currently: ${Number(total._sum.weightage ?? 0)}%` });
  await prisma.goal.updateMany({ where: { id: { in: drafts.map((goal) => goal.id) } }, data: { status: GoalStatus.PENDING_APPROVAL } });
  await logAudit(req, "GOALS_SUBMITTED", "goal", undefined, { count: drafts.length });
  res.json({ message: `Successfully submitted ${drafts.length} goal(s) for manager approval.` });
});

async function reviewGoal(req: Request, res: Response, goalId: string, approve: boolean) {
  if (req.auth!.role === UserRole.EMPLOYEE) return res.status(403).json({ title: "Forbidden", detail: "Only managers or administrators can review goals." });
  const goal = await prisma.goal.findFirst({ where: { id: goalId, organizationId: req.auth!.organizationId, deletedAt: null }, include: { owner: true } });
  if (!goal) return res.status(404).json({ title: "Resource not found", detail: "Goal not found." });
  if (req.auth!.role === UserRole.MANAGER && goal.owner.managerId !== req.auth!.sub) return res.status(403).json({ title: "Forbidden", detail: "You can only review goals assigned to your team." });
  const previous = goal.status;
  const nextStatus = approve ? GoalStatus.APPROVED : GoalStatus.REJECTED;
  await prisma.$transaction(async (tx) => {
    await tx.goal.update({ where: { id: goal.id }, data: { status: nextStatus, locked: approve } });
    await tx.approval.create({
      data: {
        goalId: goal.id,
        reviewerId: req.auth!.sub,
        action: approve ? ApprovalAction.APPROVED : ApprovalAction.REJECTED,
        comments: approve ? "Approved and locked" : "Returned to employee for rework",
        previousStatus: previous,
        newStatus: nextStatus,
      },
    });
  });
  await logAudit(req, approve ? "GOAL_APPROVED" : "GOAL_REJECTED", "goal", goal.id, { title: goal.title });
  io.to(`organization:${req.auth!.organizationId}`).emit("goal:updated", { goalId: goal.id, status: toGoalStatus(nextStatus) });
  const updated = await prisma.goal.findUnique({ where: { id: goal.id }, include: { progressUpdates: true } });
  res.json(toGoal(updated!));
}

app.post("/api/goals/:goalId/approve", async (req, res) => reviewGoal(req, res, req.params.goalId, true));
app.post("/api/goals/:goalId/reject", async (req, res) => reviewGoal(req, res, req.params.goalId, false));

app.post("/api/goals/:goalId/achievement", async (req, res) => {
  const goal = await prisma.goal.findFirst({ where: { id: req.params.goalId, organizationId: req.auth!.organizationId, deletedAt: null } });
  if (!goal) return res.status(404).json({ title: "Resource not found", detail: "Goal not found." });
  if (req.auth!.role === UserRole.EMPLOYEE && goal.ownerId !== req.auth!.sub) return res.status(403).json({ title: "Forbidden" });
  const quarter = String(req.body.quarter ?? "");
  if (!["Q1 (July)", "Q2 (October)", "Q3 (January)", "Q4/Annual (March)"].includes(quarter)) return res.status(400).json({ title: "Validation failed", detail: "Choose a supported quarter." });
  const actual = req.body.actual;
  if (actual === undefined || actual === null || actual === "") return res.status(400).json({ title: "Validation failed", detail: "Actual progress is required." });
  await prisma.progressUpdate.create({
    data: {
      goalId: goal.id,
      userId: req.auth!.sub,
      progress: 0,
      currentValue: typeof actual === "number" ? actual : Number(actual) || null,
      accomplishments: JSON.stringify({ quarter, actual, status: req.body.status ?? "On Track", updatedAt: new Date().toISOString() }),
      challenges: "",
      nextSteps: "",
    },
  });
  await logAudit(req, "ACHIEVEMENT_LOGGED", "goal", goal.id, { quarter, actual });
  io.to(`organization:${req.auth!.organizationId}`).emit("progress:updated", { goalId: goal.id });
  const updated = await prisma.goal.findUnique({ where: { id: goal.id }, include: { progressUpdates: { orderBy: { createdAt: "desc" } } } });
  res.json(toGoal(updated!));
});

app.post("/api/goals/:goalId/checkin", async (req, res) => {
  if (req.auth!.role === UserRole.EMPLOYEE) return res.status(403).json({ title: "Forbidden", detail: "Only managers or administrators can add check-ins." });
  const comment = String(req.body.comment ?? "").trim();
  if (!comment || comment.length > 2000) return res.status(400).json({ title: "Validation failed", detail: "Comment is required and must be 2000 characters or fewer." });
  const goal = await prisma.goal.findFirst({ where: { id: req.params.goalId, organizationId: req.auth!.organizationId, deletedAt: null }, include: { owner: true } });
  if (!goal) return res.status(404).json({ title: "Resource not found", detail: "Goal not found." });
  if (req.auth!.role === UserRole.MANAGER && goal.owner.managerId !== req.auth!.sub) return res.status(403).json({ title: "Forbidden" });
  await prisma.comment.create({ data: { goalId: goal.id, userId: req.auth!.sub, body: comment } });
  await logAudit(req, "CHECKIN_COMPLETED", "goal", goal.id, { quarter: req.body.quarter });
  io.to(`organization:${req.auth!.organizationId}`).emit("goal:checkin", { goalId: goal.id });
  const updated = await prisma.goal.findUnique({ where: { id: goal.id }, include: { progressUpdates: { orderBy: { createdAt: "desc" } }, comments: true } });
  res.json(toGoal(updated!));
});

app.post("/api/goals/shared", requireRole(UserRole.ADMIN), async (req, res) => {
  const departmentId = String(req.body.dept ?? "");
  const title = String(req.body.title ?? "").trim();
  if (!title) return res.status(400).json({ title: "Validation failed", detail: "Title is required." });
  const recipients = await prisma.user.findMany({ where: { organizationId: req.auth!.organizationId, role: UserRole.EMPLOYEE, departmentId } });
  if (!recipients.length) return res.status(400).json({ title: "No employees found", detail: "No employees found in that department." });
  await prisma.$transaction(recipients.map((employee) =>
    prisma.goal.create({
      data: {
        organizationId: req.auth!.organizationId,
        departmentId,
        ownerId: employee.id,
        title,
        description: String(req.body.desc ?? ""),
        category: String(req.body.thrust ?? "Other"),
        thrustArea: String(req.body.thrust ?? "Other"),
        uom: String(req.body.uom ?? ""),
        targetValue: req.body.uom === "Timeline" ? null : Number(req.body.target ?? 0),
        deadline: req.body.uom === "Timeline" ? new Date(String(req.body.target)) : null,
        weightage: 0,
        status: GoalStatus.APPROVED,
        locked: true,
        isShared: true,
      },
    }),
  ));
  await logAudit(req, "SHARED_GOALS_PUSHED", "department", departmentId, { count: recipients.length, title });
  res.json({ message: `Shared goal successfully pushed to ${recipients.length} employees.` });
});

app.post("/api/goals/:goalId/unlock", requireRole(UserRole.ADMIN), async (req, res) => {
  const goal = await prisma.goal.findFirst({ where: { id: req.params.goalId, organizationId: req.auth!.organizationId, deletedAt: null }, include: { progressUpdates: true } });
  if (!goal) return res.status(404).json({ title: "Resource not found", detail: "Goal not found." });
  await prisma.goal.update({ where: { id: goal.id }, data: { locked: false } });
  await logAudit(req, "GOAL_UNLOCKED", "goal", goal.id, { title: goal.title });
  const updated = await prisma.goal.findUnique({ where: { id: goal.id }, include: { progressUpdates: true } });
  res.json(toGoal(updated!));
});

app.get("/api/audit", async (req, res) => {
  const logs = await prisma.auditLog.findMany({
    where: { organizationId: req.auth!.organizationId },
    include: { user: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(logs.map((log) => ({
    id: log.id,
    action: log.action,
    user: log.user?.name ?? "System",
    goalTitle: typeof log.metadata === "object" && log.metadata && "title" in log.metadata ? String(log.metadata.title) : "",
    timestamp: log.createdAt.toISOString().slice(0, 16).replace("T", " "),
    details: log.resourceId ? `${log.resource} #${log.resourceId}` : log.resource,
  })));
});

app.get("/api/escalations", async (req, res) => {
  const open = await prisma.notification.findMany({ where: { userId: req.auth!.sub, unread: true }, orderBy: { createdAt: "desc" } });
  res.json(open.map((item) => ({ id: item.id, type: item.title, employeeId: "", employeeName: "", managerId: null, managerName: "", triggeredAt: item.createdAt.toISOString().slice(0, 10), status: "open", note: item.detail })));
});

app.post("/api/escalations/:escalationId/resolve", requireRole(UserRole.ADMIN), async (req, res) => {
  const notification = await prisma.notification.findFirst({ where: { id: req.params.escalationId, unread: true } });
  if (!notification) return res.status(404).json({ title: "Resource not found", detail: "Escalation not found." });
  await prisma.notification.update({ where: { id: notification.id }, data: { unread: false } });
  res.json({ id: notification.id, status: "resolved" });
});

app.get("/api/dashboard/stats", async (req, res) => {
  const where = { organizationId: req.auth!.organizationId, deletedAt: null };
  const [total, completed, overdue, inProgress] = await Promise.all([
    prisma.goal.count({ where }),
    prisma.goal.count({ where: { ...where, status: GoalStatus.COMPLETED } }),
    prisma.goal.count({ where: { ...where, OR: [{ status: GoalStatus.OVERDUE }, { deadline: { lt: new Date() }, status: { notIn: [GoalStatus.COMPLETED, GoalStatus.CANCELLED] } }] } }),
    prisma.goal.count({ where: { ...where, status: { in: [GoalStatus.ACTIVE, GoalStatus.IN_PROGRESS, GoalStatus.PENDING_APPROVAL] } } }),
  ]);
  res.json({ total_goals: total, completed_goals: completed, overdue_goals: overdue, in_progress_goals: inProgress });
});

app.get("/api/notifications", async (req, res) => {
  const notifications = await prisma.notification.findMany({ where: { userId: req.auth!.sub }, orderBy: { createdAt: "desc" }, take: 50 });
  if (!notifications.length) {
    const pending = await prisma.goal.count({ where: { organizationId: req.auth!.organizationId, status: GoalStatus.PENDING_APPROVAL, ...(req.auth!.role === UserRole.EMPLOYEE ? { ownerId: req.auth!.sub } : {}) } });
    if (pending) return res.json([{ id: "pending-approval", title: "Pending approval", detail: `${pending} goal(s) require attention`, severity: "warning", unread: true }]);
  }
  res.json(notifications.map((item) => ({ id: item.id, title: item.title, detail: item.detail, severity: item.severity, unread: item.unread })));
});

type GoalShape = {
  id: string;
  ownerId: string;
  thrustArea: string | null;
  category: string;
  title: string;
  description: string;
  uom: string | null;
  targetValue: unknown;
  deadline: Date | null;
  weightage: unknown;
  status: GoalStatus;
  locked: boolean;
  isShared: boolean;
  createdAt: Date;
  progressUpdates?: Array<{
    currentValue: unknown;
    progress: number;
    accomplishments: string;
    createdAt: Date;
  }>;
  comments?: Array<{ body: string; createdAt: Date }>;
};

function toGoalStatus(status: GoalStatus) {
  const map: Record<GoalStatus, string> = {
    DRAFT: "draft",
    SUBMITTED: "draft",
    PENDING_APPROVAL: "pending",
    APPROVED: "approved",
    REJECTED: "rejected",
    CHANGES_REQUESTED: "rejected",
    ACTIVE: "approved",
    IN_PROGRESS: "approved",
    COMPLETED: "approved",
    ON_HOLD: "approved",
    CANCELLED: "rejected",
    OVERDUE: "approved",
  };
  return map[status];
}

function outputValue(value: unknown) {
  if (value === null || value === undefined) return "";
  const number = typeof value === "number" ? value : Number(String(value));
  return Number.isFinite(number) ? number : String(value);
}

function toGoal(goal: GoalShape) {
  const achievements: Record<string, object> = {};
  for (const update of goal.progressUpdates ?? []) {
    try {
      const payload = JSON.parse(update.accomplishments) as { quarter?: string; actual?: unknown; status?: string; updatedAt?: string };
      if (payload.quarter) {
        achievements[payload.quarter] = {
          actual: payload.actual,
          status: payload.status ?? "On Track",
          updatedAt: payload.updatedAt ? payload.updatedAt.slice(0, 10) : update.createdAt.toISOString().slice(0, 10),
        };
      }
    } catch {
      // Ignore malformed historical update payloads.
    }
  }
  const checkins: Record<string, object> = {};
  for (const comment of goal.comments ?? []) {
    checkins["Q1 (July)"] = {
      comment: comment.body,
      managerName: "Manager",
      date: comment.createdAt.toISOString().slice(0, 10),
    };
  }
  return {
    id: goal.id,
    employeeId: goal.ownerId,
    thrustArea: goal.thrustArea ?? goal.category,
    title: goal.title,
    description: goal.description,
    uom: goal.uom,
    target: goal.uom === "Timeline" ? goal.deadline?.toISOString().slice(0, 10) ?? "" : outputValue(goal.targetValue),
    weightage: outputValue(goal.weightage),
    status: toGoalStatus(goal.status),
    locked: goal.locked,
    isShared: goal.isShared,
    sharedGroupId: null,
    primaryOwnerId: null,
    createdAt: goal.createdAt.toISOString().slice(0, 10),
    achievements,
    checkins,
  };
}

function toUser(user: { id: string; name: string; email: string; role: UserRole; departmentId: string | null; managerId: string | null; teamId: string | null }) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role.toLowerCase(),
    dept: user.departmentId ?? "",
    managerId: user.managerId,
    teamId: user.teamId,
  };
}

const publicDir = path.resolve(process.cwd(), "public");
app.use(express.static(publicDir));
app.use((req, res, next) => {
  if (req.path.startsWith("/api")) return next();
  res.sendFile(path.join(publicDir, "index.html"), (error) => {
    if (error) next();
  });
});

const port = Number(process.env.PORT ?? 5000);
server.listen(port, () => {
  console.log(`OrgTrack API listening on http://localhost:${port}`);
});
