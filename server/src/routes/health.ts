import { Router } from "express";
import { env } from "../env.js";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({ ok: true, model: env.QWEN_MODEL });
});
