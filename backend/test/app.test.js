import test from "node:test";
import assert from "node:assert/strict";
import { app } from "../src/app.js";

test("health endpoint is public and protected routes require authentication", async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "healthy" });

  const goals = await fetch(`${baseUrl}/api/goals`);
  assert.equal(goals.status, 401);
  assert.deepEqual(await goals.json(), { error: "Authentication required." });

  const users = await fetch(`${baseUrl}/api/users`);
  assert.equal(users.status, 401);
  assert.deepEqual(await users.json(), { error: "Authentication required." });
});

test("registration validates input before accessing persistence", async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "not-an-email", password: "short" }),
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Invalid request.");
});
