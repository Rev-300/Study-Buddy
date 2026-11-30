# Demo course files

The `demo-*` files here are three short, original lectures written for Study Buddy's demo
(How LLMs work as a PDF, RAG as a PowerPoint deck, Running open models locally as Markdown).
They are committed to git. Rebuild them with `npx tsx scripts/make-demo-notes.ts` (from `server/`).

You can add your own course files here too (PDF, PPTX, DOCX, TXT or MD). Files not named
`demo-*` stay on your PC and are NOT committed (course slides usually belong to the professor).

Then, with `npm run dev` running and Bionic on, run from the repo root:

    npm run seed

It creates the "AI Lab" course (once), uploads any file here that isn't in it yet, and adds one
example chat and one ready-to-take quiz if the course has none. Running it again is safe.
Optional: choose the example question with `npm run seed -- "What is a hallucination?"`.
