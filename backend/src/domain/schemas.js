import { z } from "zod";

const name = z.string().trim().min(2).max(120);
const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const strongPassword = z.string().min(12).max(128);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid calendar date.");

export const registerSchema = z.object({
  name,
  email,
  password: strongPassword,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export const createGoalSchema = z.object({
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(1).max(5000),
  target_date: dateOnly,
});

export const updateGoalSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().min(1).max(5000).optional(),
  target_date: dateOnly.optional(),
  progress: z.number().int().min(0).max(100).optional(),
}).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update.");

export const reviewSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  comments: z.string().trim().max(1000).optional(),
}).refine((value) => value.decision !== "rejected" || Boolean(value.comments), {
  message: "A comment is required when rejecting a goal.",
  path: ["comments"],
});

export const updateUserSchema = z.object({
  role: z.enum(["employee", "manager"]).optional(),
  manager_id: z.number().int().positive().nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, "Provide a role or manager_id.");
