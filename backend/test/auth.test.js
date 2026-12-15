import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { pool } from "../src/config/db.js";
import { requireAuth } from "../src/middleware/auth.js";

test("authentication uses the current database role instead of stale token claims", async (t) => {
  const originalExecute = pool.execute;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-this-case";
  pool.execute = async () => [[{
    id: 12,
    name: "Team member",
    email: "member@example.com",
    role: "employee",
    manager_id: null,
  }], []];
  t.after(() => {
    pool.execute = originalExecute;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  const token = jwt.sign({ id: 12, role: "admin" }, process.env.JWT_SECRET);
  const req = { get: () => `Bearer ${token}` };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let continued = false;
  await requireAuth(req, res, () => { continued = true; });

  assert.equal(continued, true);
  assert.equal(req.user.role, "employee");
});
