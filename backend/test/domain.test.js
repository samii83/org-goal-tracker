import test from "node:test";
import assert from "node:assert/strict";
import {
  createGoalSchema,
  registerSchema,
  reviewSchema,
  updateGoalSchema,
} from "../src/domain/schemas.js";
import { canReadGoal, canReviewGoal } from "../src/domain/goal-access.js";
import { validateId } from "../src/middleware/validate-id.js";

test("registration normalizes email and enforces a long password", () => {
  const result = registerSchema.safeParse({
    name: "Jordan Lee",
    email: "JORDAN@example.com",
    password: "a-secure-password",
  });
  assert.equal(result.success, true);
  assert.equal(result.data.email, "jordan@example.com");
  assert.equal(registerSchema.safeParse({
    name: "Jordan Lee",
    email: "jordan@example.com",
    password: "short",
  }).success, false);
});

test("goal validation rejects invalid dates and progress outside its range", () => {
  assert.equal(createGoalSchema.safeParse({
    title: "Ship reporting",
    description: "Deliver quarterly reporting",
    target_date: "2026-02-30",
  }).success, false);
  assert.equal(updateGoalSchema.safeParse({ progress: 101 }).success, false);
  assert.equal(updateGoalSchema.safeParse({ progress: 75 }).success, true);
});

test("a rejected review requires an explanation", () => {
  assert.equal(reviewSchema.safeParse({ decision: "rejected" }).success, false);
  assert.equal(reviewSchema.safeParse({
    decision: "rejected",
    comments: "Please add a measurable outcome.",
  }).success, true);
});

test("managers see and review only goals owned by their direct reports", () => {
  const reportGoal = { owner_id: 8, manager_id: 4 };
  const otherGoal = { owner_id: 9, manager_id: 5 };
  assert.equal(canReadGoal({ id: 4, role: "manager" }, reportGoal), true);
  assert.equal(canReviewGoal({ id: 4, role: "manager" }, reportGoal), true);
  assert.equal(canReadGoal({ id: 4, role: "manager" }, otherGoal), false);
  assert.equal(canReviewGoal({ id: 4, role: "manager" }, otherGoal), false);
  assert.equal(canReadGoal({ id: 1, role: "admin" }, otherGoal), true);
});

test("path ID validation rejects non-positive and unsafe identifiers", () => {
  const middleware = validateId();
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let continued = false;
  middleware({ params: { id: "0" } }, response, () => { continued = true; });
  assert.equal(response.statusCode, 400);
  assert.equal(continued, false);

  const validResponse = { status() { return this; }, json() { return this; } };
  middleware({ params: { id: "42" } }, validResponse, () => { continued = true; });
  assert.equal(continued, true);
});
