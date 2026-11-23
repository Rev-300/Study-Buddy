# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 2 — Upload notes
**Goal:** upload PDF/TXT/MD/DOCX/PPTX to a course; text is extracted with exact locations and chunked.

**Ask Eyad:** where the notes panel lives (right panel vs. tab); drag-and-drop or button; max file size (suggest 25 MB).

**Build steps:**
1. `parsers/text.ts` (TXT/MD → sections by markdown headings, or 40-line blocks if none) + `chunk.ts`. → commit `parsers: text/markdown and chunking`
2. `parsers/pdf.ts`: per-page text. → commit `parsers: pdf per-page extraction`
3. `parsers/docx.ts`: `mammoth.convertToHtml`, split on `<h1>`–`<h3>` into sections, strip tags. → commit `parsers: docx sections`
4. `parsers/pptx.ts`: open with jszip, read `ppt/slides/slideN.xml`, **sort numerically by N**, collect `<a:t>` text per slide. → commit `parsers: pptx slides`
5. `parsers/index.ts` picks a parser by extension; unknown → 400 "Unsupported file type". → commit `parsers: dispatcher`
6. `routes/notes.ts`: multer upload → parse → chunk → save note JSON + original file → invalidate the search index; list; delete. → commit `server: notes upload/list/delete`
7. Client notes panel: upload, progress/loading state, list (name, type, chars, date), delete with confirm, error toast. → commit `client: notes panel`

**Verify (keep test files in `server/data/sample/`):**
- Upload one of each type → each returns `charCount > 0`
- Open a saved note JSON: PDF chunks have `kind:"page"`, PPTX chunks `kind:"slide"` in the right order (slide 2 before slide 10)
- Upload a `.zip` → 400 with a clear message; app still works
- Upload a scanned/image-only PDF → `charCount` 0 → friendly "No text found (scanned PDF?)" error, not a crash
- Eyad uploads real course files. **Screenshot.**

**Pitfalls:**
- `pdf-parse`: import from `pdf-parse/lib/pdf-parse.js` (the package's main entry tries to load a test file and crashes). Use the `pagerender` option to capture text per page.
- PPTX: `slide10.xml` sorts before `slide2.xml` as text, so parse the number.
- DOCX: `extractRawText` loses headings; use `convertToHtml`.
- Decode XML entities (`&amp;`, `&lt;`) in PPTX text.
