// Courses CRUD. List lives in data/courses.json; each course's files in data/courses/<id>/.
import { Router } from "express";
import { courseDir, dataPath, isId, newId, readJson, removeDir, writeJson } from "../storage.js";
import type { Course } from "../types.js";

export const coursesRouter = Router();

const COURSES_FILE = dataPath("courses.json");
const MAX_NAME = 60;

export const listCourses = () => readJson<Course[]>(COURSES_FILE, []);

export async function getCourse(id: string): Promise<Course | undefined> {
  if (!isId(id)) return undefined;
  return (await listCourses()).find((c) => c.id === id);
}

/** Trims and validates a course name. Returns an error message, or the clean name. */
function cleanName(raw: unknown): { name?: string; error?: string } {
  if (typeof raw !== "string" || !raw.trim()) return { error: "Course name is required" };
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length > MAX_NAME) return { error: `Course name must be ${MAX_NAME} characters or less` };
  return { name };
}

coursesRouter.get("/courses", async (_req, res) => {
  res.json(await listCourses());
});

coursesRouter.post("/courses", async (req, res) => {
  const { name, error } = cleanName(req.body?.name);
  if (error) return void res.status(400).json({ error });
  const course: Course = { id: newId(), name: name!, createdAt: new Date().toISOString() };
  const courses = await listCourses();
  courses.push(course);
  await writeJson(COURSES_FILE, courses);
  res.status(201).json(course);
});

coursesRouter.patch("/courses/:id", async (req, res) => {
  const { name, error } = cleanName(req.body?.name);
  if (error) return void res.status(400).json({ error });
  const courses = await listCourses();
  const course = courses.find((c) => c.id === req.params.id);
  if (!course) return void res.status(404).json({ error: "Course not found" });
  course.name = name!;
  await writeJson(COURSES_FILE, courses);
  res.json(course);
});

coursesRouter.delete("/courses/:id", async (req, res) => {
  const courses = await listCourses();
  const index = courses.findIndex((c) => c.id === req.params.id);
  if (index === -1) return void res.status(404).json({ error: "Course not found" });
  const [removed] = courses.splice(index, 1);
  await writeJson(COURSES_FILE, courses);
  await removeDir(courseDir(removed.id));
  res.json({ ok: true });
});
