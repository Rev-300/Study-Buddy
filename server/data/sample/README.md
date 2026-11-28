# Demo course files (local only)

Put the files for the demo "AI Lab" course here: PDF, PPTX, DOCX, TXT or MD.
They are NOT committed to git (course slides usually belong to the professor), only this README is.

Then, with `npm run dev` running and Bionic on, run from the repo root:

    npm run seed

It creates the "AI Lab" course (once), uploads any file here that isn't in it yet, and adds one
example chat and one ready-to-take quiz if the course has none. Running it again is safe.
