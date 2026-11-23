import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, "../..");
// override: .env wins over shell variables (a launcher once set PORT=5173 for the client).
dotenv.config({ path: path.join(ROOT_DIR, ".env"), quiet: true, override: true });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Missing ${name} in .env (copy .env.example to .env and fill it in).`);
    process.exit(1);
  }
  return value;
}

export const env = {
  QWEN_BASE_URL: required("QWEN_BASE_URL").replace(/\/+$/, ""),
  QWEN_MODEL: required("QWEN_MODEL"),
  PORT: Number(process.env.PORT ?? 4000),
  DATA_DIR: path.join(ROOT_DIR, "server", "data"),
};
