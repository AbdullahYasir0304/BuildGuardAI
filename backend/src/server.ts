import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { floorPlanRouter } from "./routes/floorPlan.routes.js";
import { assessRisk } from "./controllers/risk.controller.js";

// backend/src/server.ts and backend/dist/server.js are both one level under
// backend/, so this resolves to the project-root .env in dev (tsx) and build alike.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

if (!process.env.GEMINI_API_KEY) {
  console.warn("GEMINI_API_KEY is not set - Gemini requests will fail.");
}

const app = express();
const port = process.env.PORT ?? 3000;

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/floor-plan", floorPlanRouter);
app.post("/api/risk/assess", express.json(), (req, res, next) => {
  assessRisk(req, res).catch(next);
});

app.use((_req, res) => {
  res.status(404).json({ error: "Not found." });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error." });
});

app.listen(port, () => {
  console.log(`Floor plan analyzer backend listening on http://localhost:${port}`);
});
