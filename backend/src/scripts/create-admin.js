import "dotenv/config";
import bcrypt from "bcryptjs";
import { pool } from "../config/db.js";

const [name, emailInput, password] = process.argv.slice(2);
const email = emailInput?.trim().toLowerCase();

if (!name || name.trim().length < 2 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  || !password || password.length < 12 || password.length > 128) {
  console.error('Usage: npm run create-admin -- "Full Name" email@example.com "password-at-least-12-chars"');
  process.exitCode = 1;
} else {
  const connection = await pool.getConnection();
  try {
    const [[lock]] = await connection.query("SELECT GET_LOCK('organization-goals-admin-bootstrap', 10) AS acquired");
    if (lock.acquired !== 1) throw new Error("Could not acquire administrator bootstrap lock.");
    const [[count]] = await connection.query("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'");
    if (Number(count.total) > 0) throw new Error("An administrator already exists.");
    const passwordHash = await bcrypt.hash(password, 12);
    await connection.execute(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')",
      [name.trim(), email, passwordHash],
    );
    console.log(`Administrator created: ${email}`);
  } finally {
    await connection.query("SELECT RELEASE_LOCK('organization-goals-admin-bootstrap')");
    connection.release();
    await pool.end();
  }
}
