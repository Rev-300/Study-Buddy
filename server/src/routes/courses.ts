// Courses CRUD. List lives in data/courses.json; each course's files in data/courses/<id>/.
import { Router } from "express";
import { HttpError } from "../errors.js";
import { forgetUnder } from "../note-cache.js";
import { dropIndex } from "../search.js";
import { courseDir, courseLockKey, dataPath, isId, newId, readJson, removeDir, updateJson, withLock } from "../storage.js";
import type { Course } from "../types.js";

export const coursesRouter = Router();

const COURSES_FILE = dataPath("courses.json");
const MAX_NAME = 60;

/** Reads courses.json. A file that isn't a list is reported, never overwritten. */
export async function listCourses(): Promise<Course[]> {
  const damaged = () => new HttpError(500, "server/data/courses.json is damaged (it should be a list). Fix or remove it.");
  let data: unknown;
  try {
    data = await readJson<unknown>(COURSES_FILE, []);
  } catch (err) {
    if (err instanceof SyntaxError) throw damaged();
    throw err;
  }
  if (!Array.isArray(data)) throw damaged();
  return data as Course[];
}

/** Locked read-change-save of the course list, so requests at the same time can't lose changes. */
const changeCourses = <R>(change: (courses: Course[]) => R | Promise<R>) =>
  updateJson(COURSES_FILE, listCourses, change);

/** Courses being (or already) deleted. IDs are never reused, so entries can stay. */
const deleted = new Set<string>();

export async function getCourse(id: string): Promise<Course | undefined> {
  if (!isId(id) || deleted.has(id)) return undefined;
  return (await listCourses()).find((c) => c.id === id);
}

/** Trims and validates a course name. Throws a 400 if it's no good. */
function cleanName(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new HttpError(400, "Course name is required");
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length > MAX_NAME) throw new HttpError(400, `Course name must be ${MAX_NAME} characters or less`);
  return name;
}

function findIndex(courses: Course[], id: string): number {
  const index = courses.findIndex((c) => c.id === id);
  if (index === -1) throw new HttpError(404, "Course not found");
  return index;
}

coursesRouter.get("/courses", async (_req, res) => {
  res.json(await listCourses());
});

coursesRouter.post("/courses", async (req, res) => {
  const name = cleanName(req.body?.name);
  const course: Course = { id: newId(), name, createdAt: new Date().toISOString() };
  await changeCourses((courses) => void courses.push(course));
  res.status(201).json(course);
});

coursesRouter.patch("/courses/:id", async (req, res) => {
  const name = cleanName(req.body?.name);
  const course = await changeCourses((courses) => {
    const c = courses[findIndex(courses, req.params.id)];
    c.name = name;
    return c;
  });
  res.json(course);
});

coursesRouter.delete("/courses/:id", async (req, res) => {
  await changeCourses(async (courses) => {
    const index = findIndex(courses, req.params.id);
    // Remove the folder first: if that fails, the course stays listed instead of leaving an orphan folder.
    // Same lock as note uploads, so an upload can't recreate the folder while it is being deleted.
    const id = courses[index].id;
    await withLock(courseLockKey(id), async () => {
      deleted.add(id); // uploads waiting on this lock will see the course is gone
      try {
        await removeDir(courseDir(id));
        forgetUnder(courseDir(id));
        dropIndex(id);
      } catch (err) {
        deleted.delete(id);
        throw err;
      }
    });
    courses.splice(index, 1);
  });
  res.json({ ok: true });
});
