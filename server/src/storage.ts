// All JSON file access goes through here. Writes are atomic (tmp file + rename).
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env.js";

export const DATA_DIR = env.DATA_DIR;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** IDs from URLs must be UUIDs before they go anywhere near a path (blocks ../ tricks). */
export function isId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export const newId = () => randomUUID();

export function dataPath(...parts: string[]): string {
  return path.join(DATA_DIR, ...parts);
}

export function courseDir(courseId: string): string {
  if (!isId(courseId)) throw new Error(`Invalid course id: ${courseId}`);
  return dataPath("courses", courseId);
}

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw err;
  }
  // Notepad and PowerShell 5.1 save UTF-8 with a BOM, which JSON.parse rejects.
  return JSON.parse(text.replace(/^﻿/, "")) as T;
}

// One queue per file: read-modify-write and plain writes run one at a time, so
// two requests at once can't overwrite each other's changes.
const queues = new Map<string, Promise<unknown>>();

/** Runs tasks with the same key one at a time (key = a file path, or e.g. "course:<id>"). */
export function withLock<R>(file: string, task: () => Promise<R>): Promise<R> {
  const prev = queues.get(file) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  queues.set(file, next);
  next
    .finally(() => {
      if (queues.get(file) === next) queues.delete(file);
    })
    .catch(() => {});
  return next;
}

let tmpCounter = 0;

async function atomicWrite(file: string, data: unknown): Promise<void> {
  await ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Date.now()}.${tmpCounter++}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await renameWithRetry(tmp, file);
}

export function writeJson(file: string, data: unknown): Promise<void> {
  return withLock(file, () => atomicWrite(file, data));
}

/**
 * Locked read-modify-write. `read` loads (and validates) the current data; `change` edits it
 * in place and returns a result. The file is saved only if `change` doesn't throw.
 */
export function updateJson<T, R>(
  file: string,
  read: () => Promise<T>,
  change: (data: T) => R | Promise<R>,
): Promise<R> {
  return withLock(file, async () => {
    const data = await read();
    const result = await change(data);
    await atomicWrite(file, data);
    return result;
  });
}

// Windows can briefly lock a file (antivirus, indexer) and make rename fail with EPERM/EBUSY.
async function renameWithRetry(from: string, to: string, tries = 5): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (i >= tries || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw err;
      await new Promise((r) => setTimeout(r, 50 * i));
    }
  }
}

export async function removeDir(dir: string): Promise<void> {
  if (!path.resolve(dir).startsWith(path.resolve(DATA_DIR) + path.sep)) {
    throw new Error(`Refusing to delete outside data dir: ${dir}`);
  }
  await fs.rm(dir, { recursive: true, force: true });
}

/** Lock key for changes to one course's folder (note uploads/deletes, course delete). */
export const courseLockKey = (courseId: string) => `course:${courseId}`;
