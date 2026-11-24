// Notes: upload (parse → chunk → save), list, delete. Files live in data/courses/<id>/{notes,uploads}/.
import fs from "node:fs/promises";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { chunkBlocks } from "../chunk.js";
import { HttpError } from "../errors.js";
import { fileTypeOf, parseFile } from "../parsers/index.js";
import { courseDir, courseLockKey, isId, newId, readJson, withLock, writeJson } from "../storage.js";
import type { Note, NoteMeta } from "../types.js";
import { getCourse } from "./courses.js";

export const notesRouter = Router();

export const MAX_UPLOAD_MB = 25;
const MAX_NAME = 120;
/** Most text one note may hold: a bit more than a 25 MB plain-text file. Stops runaway extraction. */
export const MAX_CHARS = 30_000_000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
  defParamCharset: "utf8", // keep non-English file names intact
}).single("file");

/** Runs multer and turns its errors into clear JSON errors. */
function receiveFile(req: Request, res: Response, next: NextFunction) {
  upload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") return next(new HttpError(413, `File is too large (max ${MAX_UPLOAD_MB} MB).`));
      return next(new HttpError(400, `Upload failed: ${err.message}. Send one file in the "file" field.`));
    }
    next(new HttpError(400, "Upload failed: the request was not a valid file upload."));
  });
}

const notesDir = (courseId: string) => path.join(courseDir(courseId), "notes");
const uploadsDir = (courseId: string) => path.join(courseDir(courseId), "uploads");

async function requireCourse(courseId: string) {
  const course = await getCourse(courseId);
  if (!course) throw new HttpError(404, "Course not found");
  return course;
}

/** Strips folders, control characters and characters Windows can't show; caps the length. */
export function cleanFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim();
  // Count characters, not UTF-16 units, so an emoji is never cut in half.
  const chars = Array.from(clean);
  if (chars.length <= MAX_NAME) return clean;
  const ext = Array.from(path.extname(clean));
  return chars.slice(0, MAX_NAME - ext.length).join("") + ext.join("");
}

const toMeta = ({ chunks: _chunks, ...meta }: Note): NoteMeta => meta;

export async function listNotes(courseId: string): Promise<Note[]> {
  let files: string[];
  try {
    files = await fs.readdir(notesDir(courseId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const notes: Note[] = [];
  for (const f of files.filter((f) => f.endsWith(".json"))) {
    try {
      const note = await readNoteCached(path.join(notesDir(courseId), f));
      if (note) notes.push(note);
    } catch {
      console.warn(`Skipping unreadable note file ${f} in course ${courseId}`);
    }
  }
  return notes.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

// Parsed note files, re-read only when the file changes (big notes are slow to parse).
const cache = new Map<string, { mtimeMs: number; size: number; note: Note }>();

async function readNoteCached(file: string): Promise<Note | null> {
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
  if (!note || !Array.isArray(note.chunks)) return null;
  cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, note });
  return note;
}

notesRouter.get("/courses/:id/notes", async (req, res) => {
  await requireCourse(req.params.id);
  res.json((await listNotes(req.params.id)).map(toMeta));
});

notesRouter.post("/courses/:id/notes", async (req, _res, next) => {
  // Check the course before reading a 25 MB body for nothing.
  await requireCourse(String(req.params.id));
  next();
}, receiveFile, async (req, res) => {
  const courseId = req.params.id as string;
  const file = req.file;
  if (!file) throw new HttpError(400, 'No file received. Send one file in the "file" field.');
  const fileName = cleanFileName(file.originalname);
  if (!fileName || !fileTypeOf(fileName)) {
    // parseFile gives the friendly "Unsupported file type" message.
    await parseFile(fileName || "file", file.buffer);
  }
  if (file.size === 0) throw new HttpError(400, "This file is empty.");

  const { fileType, blocks } = await parseFile(fileName, file.buffer);
  const charCount = blocks.reduce((n, b) => n + b.text.length, 0);
  if (charCount === 0) {
    const hint = fileType === "pdf" ? " It may be a scanned PDF (images only), which isn't supported yet." : "";
    throw new HttpError(400, `No text found in "${fileName}".${hint}`);
  }
  if (charCount > MAX_CHARS) {
    throw new HttpError(400, `"${fileName}" has too much text (${charCount.toLocaleString("en")} characters; the limit is ${MAX_CHARS.toLocaleString("en")}). Split it into smaller files.`);
  }

  const id = newId();
  const note: Note = {
    id,
    courseId,
    fileName,
    fileType,
    sizeBytes: file.size,
    charCount,
    uploadedAt: new Date().toISOString(),
    chunks: chunkBlocks(id, fileName, blocks),
  };
  // Duplicate check and save under the course lock: two uploads of one name can't both win,
  // and a course deleted meanwhile is not brought back.
  await withLock(courseLockKey(courseId), async () => {
    await requireCourse(courseId);
    const existing = await listNotes(courseId);
    if (existing.some((n) => n.fileName.toLowerCase() === fileName.toLowerCase())) {
      throw new HttpError(409, `"${fileName}" is already in this course. Remove it first to upload a new version.`);
    }
    await fs.mkdir(uploadsDir(courseId), { recursive: true });
    await fs.writeFile(path.join(uploadsDir(courseId), `${id}.${fileType}`), file.buffer);
    await writeJson(path.join(notesDir(courseId), `${id}.json`), note);
  });
  res.status(201).json(toMeta(note));
});

notesRouter.delete("/courses/:id/notes/:noteId", async (req, res) => {
  const { id: courseId, noteId } = req.params;
  await requireCourse(courseId);
  if (!isId(noteId)) throw new HttpError(404, "Note not found");
  await withLock(courseLockKey(courseId), async () => {
    const noteFile = path.join(notesDir(courseId), `${noteId}.json`);
    const note = await readJson<Note | null>(noteFile, null);
    if (!note) throw new HttpError(404, "Note not found");
    await fs.rm(noteFile, { force: true });
    await fs.rm(path.join(uploadsDir(courseId), `${noteId}.${note.fileType}`), { force: true });
  });
  res.json({ ok: true });
});
