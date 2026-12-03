import { useCallback, useEffect, useState } from "react";
import { createCourse, deleteCourse, listCourses, renameCourse } from "./api";
import ConfirmDialog from "./components/ConfirmDialog";
import ChatList from "./components/ChatList";
import Sidebar from "./components/Sidebar";
import { useChats } from "./hooks/useChats";
import CoursePage, { type CourseTab } from "./pages/CoursePage";
import HomePage from "./pages/HomePage";
import TestPage from "./pages/TestPage";
import { matchPath, navigate, usePath } from "./router";
import type { ChatMeta, Course } from "./types";
import { OwlMark } from "./components/Logo";

function Message({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      {title === "Study Buddy" && <OwlMark size={120} className="mb-6" />}
      <h1 className="font-display text-4xl font-semibold">{title}</h1>
      <p className="mt-2 max-w-md text-neutral-400">{text}</p>
      {children}
    </div>
  );
}

export default function App() {
  const path = usePath();
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toDelete, setToDelete] = useState<Course | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCourses(await listCourses());
      setLoadError("");
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void load(), [load]);

  const chatMatch = matchPath("/course/:id/chat/:chatId", path);
  const quizMatch = matchPath("/course/:id/quiz/:quizId", path);
  const match = chatMatch
    ? { ...chatMatch, tab: "chats" }
    : quizMatch
      ? { ...quizMatch, tab: "quiz" }
      : (matchPath("/course/:id", path) ?? matchPath("/course/:id/:tab", path));
  const courseId = match?.id;
  const tabName = match?.tab?.toLowerCase();
  const tab: CourseTab | null = !tabName ? "chats" : tabName === "chats" || tabName === "notes" || tabName === "quiz" ? tabName : null;
  const knownTop = path === "/" || path === "/test";
  const unknownPage = (!knownTop && !match) || (!!match && !tab);
  const course = courses.find((c) => c.id === courseId);
  const chatsState = useChats(course?.id);
  const [chatToDelete, setChatToDelete] = useState<ChatMeta | null>(null);

  async function confirmDeleteChat() {
    if (!chatToDelete || !course) return;
    try {
      await chatsState.remove(chatToDelete.id);
      if (chatMatch?.chatId === chatToDelete.id) navigate(`/course/${course.id}`, true);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setChatToDelete(null);
    }
  }

  async function create(name: string) {
    const c = await createCourse(name);
    setCourses((list) => [...list, c]);
    navigate(`/course/${c.id}/notes`); // a new course is empty: start where you add notes
  }

  async function rename(id: string, name: string) {
    const updated = await renameCourse(id, name);
    setCourses((list) => list.map((c) => (c.id === id ? updated : c)));
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await deleteCourse(toDelete.id);
      setCourses((list) => list.filter((c) => c.id !== toDelete.id));
      if (toDelete.id === courseId) navigate("/", true);
      setToDelete(null);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  let page: React.ReactNode;
  if (path === "/test") page = <TestPage />;
  else if (loadError)
    page = (
      <Message title="Something went wrong" text={loadError}>
        <button onClick={load} className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-accent-hover">
          Try again
        </button>
      </Message>
    );
  else if (loading) page = <Message title="" text="Loading…" />;
  else if (unknownPage) page = <Message title="Page not found" text="That page doesn't exist. Pick a course on the left." />;
  else if (course && tab) page = (
      <CoursePage
        key={course.id}
        course={course}
        tab={tab}
        chatId={chatMatch?.chatId}
        quizId={quizMatch?.quizId}
        createChat={chatsState.create}
        onChatsChanged={chatsState.reload}
      />
    );
  else if (courseId) page = <Message title="Course not found" text="It may have been deleted. Pick another course on the left." />;
  else page = <HomePage courses={courses} onCreate={create} />;

  return (
    <div className="flex h-full">
      <Sidebar
        courses={courses}
        loading={loading}
        activeId={courseId}
        onCreate={create}
        onRename={rename}
        onDelete={setToDelete}
        underActive={
          course && (
            <ChatList
              courseId={course.id}
              chats={chatsState.chats}
              loading={chatsState.loading}
              activeChatId={chatMatch?.chatId}
              onNew={() => navigate(`/course/${course.id}`)}
              onRename={chatsState.rename}
              onDelete={setChatToDelete}
            />
          )
        }
      />
      <main className="min-w-0 flex-1">{page}</main>
      {chatToDelete && (
        <ConfirmDialog
          title="Delete chat?"
          message={`Delete '${chatToDelete.title}'? Its messages will be gone for good.`}
          onConfirm={confirmDeleteChat}
          onCancel={() => setChatToDelete(null)}
        />
      )}
      {toDelete && (
        <ConfirmDialog
          title="Delete course?"
          message={`Delete '${toDelete.name}'? This removes its notes and chats for good.`}
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => !deleting && setToDelete(null)}
        />
      )}
    </div>
  );
}
