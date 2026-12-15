import express from "express";
import { authRouter } from "./routes/auth.js";
import { goalsRouter } from "./routes/goals.js";
import { usersRouter } from "./routes/users.js";

export const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));

app.get("/api/health", (_req, res) => res.json({ status: "healthy" }));
app.use("/api/auth", authRouter);
app.use("/api/goals", goalsRouter);
app.use("/api/users", usersRouter);

app.use((_req, res) => res.status(404).json({ error: "Not found." }));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body must be valid JSON." });
  }
  return res.status(500).json({ error: "An unexpected server error occurred." });
});
