import express from "express";
import { env } from "./env.js";
import { healthRouter } from "./routes/health.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.use("/api", healthRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.listen(env.PORT, () => {
  console.log(`Study Buddy server on http://localhost:${env.PORT} (model: ${env.QWEN_MODEL})`);
});
