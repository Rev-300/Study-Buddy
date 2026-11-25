// Shared data shapes (plan/02-data-and-api.md). client/src/types.ts is a copy.

export type Course = { id: string; name: string; createdAt: string };

export type Location = { kind: "page" | "slide" | "section" | "lines"; value: string };

export type Chunk = { id: string; noteId: string; fileName: string; location: Location; text: string };

export type FileType = "pdf" | "txt" | "md" | "docx" | "pptx";

export type Note = {
  id: string;
  courseId: string;
  fileName: string;
  fileType: FileType;
  sizeBytes: number;
  charCount: number;
  uploadedAt: string;
  chunks: Chunk[];
};

export type NoteMeta = Omit<Note, "chunks">;

export type Source = { fileName: string; location: Location; chunkId: string };

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  simpler?: string;
  createdAt: string;
};

export type Chat = {
  id: string;
  courseId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
};

export type ChatMeta = Omit<Chat, "messages">;

// ---- Quizzes (Slice 4, DECISIONS #67–75)
export type QuestionType = "mc" | "short";

export type QuizQuestion = {
  id: string;
  type: QuestionType;
  question: string;
  choices?: string[]; // mc: 4 options, shuffled
  answerIndex?: number; // mc: correct option (never sent before submit)
  answer?: string; // short: the answer from the notes (never sent before submit)
  explanation: string;
  simpler?: string;
  source: Source;
};

export type QuizResponse = { questionId: string; choiceIndex?: number; text?: string };

export type Verdict = "correct" | "partial" | "wrong";
export type QuizGrade = { questionId: string; verdict: Verdict; points: number; feedback?: string };

export type QuizStatus = "generating" | "ready" | "submitted" | "failed";

export type Quiz = {
  id: string;
  courseId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  status: QuizStatus;
  settings: { mc: number; short: number; noteIds: string[] };
  progress: { done: number; total: number };
  questions: QuizQuestion[];
  responses: QuizResponse[];
  grades?: QuizGrade[];
  score?: { points: number; total: number; percent: number };
  note?: string; // e.g. "Only 8 of 10 questions could be written."
  error?: string; // status "failed"
};

export type QuizMeta = Pick<Quiz, "id" | "courseId" | "name" | "createdAt" | "updatedAt" | "status" | "progress" | "score"> & {
  questionCount: number;
};

/** What every parser returns: text plus where it came from (page, slide, section…). */
export type ParsedBlock = { text: string; location: Location };
