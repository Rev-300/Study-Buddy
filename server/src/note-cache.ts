// Parsed note files kept in memory, re-read only when the file changes on disk.
// Entries are dropped when a note or course is deleted, so memory doesn't grow forever.
import fs from "node:fs/promises";
import path from "node:path";
import { readJson } from "./storage.js";
import type { Note } from "./types.js";

const cache = new Map<string, { mtimeMs: number; size: number; note: Note }>();

export async function readNoteCached(file: string): Promise<Note | null> {
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    cache.delete(file);
    return null;
  }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.note;
  const note = await readJson<Note | null>(file, null);
  if (!note || !Array.isArray(note.chunks)) {
    cache.delete(file);
    return null;
  }
  cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, note });
  return note;
}

/** Forget one note file. */
export function forgetNote(file: string): void {
  cache.delete(file);
}

/** Forget every cached note inside `dir` (a course folder) except the given files. */
export function forgetUnder(dir: string, keep: Set<string> = new Set()): void {
  const prefix = path.resolve(dir) + path.sep;
  for (const key of cache.keys()) {
    if (path.resolve(key).startsWith(prefix) && !keep.has(key)) cache.delete(key);
  }
}
