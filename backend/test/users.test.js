import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import { pool } from "../src/config/db.js";

test("an administrator can assign an employee to a manager", async (t) => {
  const originalExecute = pool.execute;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-this-case";
  let updatedValues;
  pool.execute = async (sql, values = []) => {
    if (sql.includes("SELECT id, name, email, role, manager_id FROM users WHERE id")) {
      return [[{ id: 1, name: "Admin", email: "admin@example.com", role: "admin", manager_id: null }], []];
    }
    if (sql.includes("SELECT id, role, manager_id FROM users WHERE id")) {
      return [[{ id: 2, role: "employee", manager_id: null }], []];
    }
    if (sql.includes("role = 'manager'")) return [[{ id: 3 }], []];
    if (sql.startsWith("UPDATE users SET role")) {
      updatedValues = values;
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`Unexpected query: ${sql}`);
  };
  t.after(() => {
    pool.execute = originalExecute;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once("listening", resolve));
  const token = jwt.sign({ id: 1 }, process.env.JWT_SECRET);
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/users/2`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ manager_id: 3 }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(updatedValues, ["employee", 3, 2]);
});
