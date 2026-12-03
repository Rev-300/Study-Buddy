// An open course: header + Chats / Notes / Quiz tabs (DECISIONS #44). Chats arrive in Slice 3, Quiz in Slice 4.
import ChatView from "../components/ChatView";
import NotesPanel from "../components/NotesPanel";
import QuizList from "../components/quiz/QuizList";
import QuizPage from "../components/quiz/QuizPage";
import { Link } from "../router";
import type { Chat, Course } from "../types";
import { FileText, ListChecks, MessageSquare } from "lucide-react";

export type CourseTab = "chats" | "notes" | "quiz";
const TAB_ICON: Record<CourseTab, React.ReactNode> = {
  chats: <MessageSquare className="h-4 w-4" aria-hidden />,
  notes: <FileText className="h-4 w-4" aria-hidden />,
  quiz: <ListChecks className="h-4 w-4" aria-hidden />,
};
const TABS: { id: CourseTab; label: string }[] = [
  { id: "chats", label: "Chats" },
  { id: "notes", label: "Notes" },
  { id: "quiz", label: "Quiz" },
];

type Props = {
  course: Course;
  tab: CourseTab;
  chatId?: string;
  quizId?: string;
  createChat: () => Promise<Chat>;
  onChatsChanged: () => void;
};

export default function CoursePage({ course, tab, chatId, quizId, createChat, onChatsChanged }: Props) {
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pt-6">
        <h1 className="truncate font-display text-3xl font-semibold" title={course.name}>{course.name}</h1>
        <nav className="mt-4 flex gap-1" aria-label="Course sections">
          {TABS.map((t) => (
            <Link
              key={t.id}
              to={t.id === "chats" ? `/course/${course.id}` : `/course/${course.id}/${t.id}`}
              className={`-mb-px border-b-2 px-4 py-2 text-sm ${
                tab === t.id ? "border-accent text-neutral-100" : "border-transparent text-neutral-400 hover:text-neutral-200"
              }`}
            >
              <span className="flex items-center gap-2">{TAB_ICON[t.id]}{t.label}</span>
            </Link>
          ))}
        </nav>
      </header>
      {tab === "chats" ? (
        <div className="min-h-0 flex-1">
          <ChatView courseId={course.id} chatId={chatId} createChat={createChat} onChanged={onChatsChanged} />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-6 py-6">
            {tab === "notes" && <NotesPanel courseId={course.id} />}
            {tab === "quiz" && (quizId ? <QuizPage key={quizId} courseId={course.id} quizId={quizId} /> : <QuizList courseId={course.id} />)}
          </div>
        </div>
      )}
    </div>
  );
}
