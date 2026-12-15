import "dotenv/config";
import { app } from "./app.js";
import { pool } from "./config/db.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be set to a unique secret of at least 32 characters.");
}

const port = Number(process.env.PORT || 4000);
await pool.query("SELECT 1");
app.listen(port, "0.0.0.0", () => {
  console.log(`Organization Goal Tracker API listening on port ${port}`);
});
