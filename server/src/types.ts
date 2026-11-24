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

export type QuizQuestion = {
  id: string;
  question: string;
  choices: string[];
  answerIndex: number;
  explanation: string;
  source: Source;
};

export type Quiz = {
  id: string;
  courseId: string;
  createdAt: string;
  questions: QuizQuestion[];
  responses: { questionId: string; choiceIndex: number; correct: boolean }[];
  score?: number;
};

/** What every parser returns: text plus where it came from (page, slide, section…). */
export type ParsedBlock = { text: string; location: Location };
