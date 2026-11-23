import { Link, usePath } from "./router";
import TestPage from "./pages/TestPage";

function Home() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <h1 className="text-3xl font-semibold">Study Buddy</h1>
      <p className="mt-2 max-w-md text-neutral-400">Study from your own course notes with a local AI model.</p>
    </div>
  );
}

export default function App() {
  const path = usePath();
  const page = path === "/test" ? <TestPage /> : <Home />;

  return (
    <div className="flex h-full">
      <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-surface">
        <Link to="/" className="flex items-center gap-2 px-4 py-4 text-lg font-semibold">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent text-sm font-bold text-black">S</span>
          Study Buddy
        </Link>
        <nav className="flex-1 px-2 text-sm text-neutral-400">{/* Course list arrives in Slice 1 */}</nav>
        <Link to="/test" className="m-2 rounded-lg px-3 py-2 text-sm text-neutral-400 hover:bg-raised hover:text-neutral-100">
          Model test
        </Link>
      </aside>
      <main className="min-w-0 flex-1">{page}</main>
    </div>
  );
}
