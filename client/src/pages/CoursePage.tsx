// An open course. Notes arrive in Slice 2, chats in Slice 3.
import type { Course } from "../types";

export default function CoursePage({ course }: { course: Course }) {
  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col px-6 py-8">
      <h1 className="text-2xl font-semibold">{course.name}</h1>
      <p className="mt-1 text-sm text-neutral-500">Created {new Date(course.createdAt).toLocaleDateString()}</p>
      <div className="mt-8 rounded-2xl border border-dashed border-line p-8 text-center text-neutral-400">
        Notes and chats for this course will appear here.
      </div>
    </div>
  );
}
