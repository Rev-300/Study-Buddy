# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 0 — Skeleton + model ping
**Goal:** one command starts everything; a test page streams a reply from Qwen.

**Ask Eyad:** app title/logo text; the dark theme's accent colour; test page route (`/test`).

**Build steps:**
1. Root `package.json` (`"dev": "concurrently -n server,client -c blue,green \"npm:dev --prefix server\" \"npm:dev --prefix client\""`), `.gitignore`, `.env.example`. → commit `chore: root scaffold`
2. `server/`: Express + TS + tsx, `env.ts`, `GET /api/health`. → commit `server: health endpoint`
3. `server/src/llm.ts` + `sse.ts` + `POST /api/test-chat` streaming. → commit `server: stream test chat from model`
4. `client/`: Vite React TS + Tailwind, dark base layout, Vite proxy. → commit `client: vite react dark scaffold`
5. `client/src/api.ts` SSE reader + `TestPage`. → commit `client: test page with streaming reply`
6. README "How to run". → commit `docs: run instructions`

`.gitignore` must include: `node_modules/`, `.env`, `server/data/*` and the un-ignore lines `!server/data/.gitkeep` and `!server/data/sample/`, plus `dist/`, `*.log`.
`.env.example`: `QWEN_BASE_URL=http://127.0.0.1:<port>/v1`, `QWEN_MODEL=<id>`, `PORT=4000`.

**Verify:**
- `npm install` in root, server and client: no errors
- `npm run dev` → both start, no red errors
- `curl.exe -s http://localhost:4000/api/health` → `{"ok":true,...}`
- `curl.exe -N -X POST http://localhost:4000/api/test-chat -H "Content-Type: application/json" -d "{\"message\":\"hi\"}"` → `token` events, then `done`
- Eyad opens `http://localhost:5173/test`, sends "hi", and sees the words appear progressively, with no `<think>` text. **Eyad sends a screenshot.**

**Pitfalls:** in PowerShell, `curl` is an alias for something else, so always use `curl.exe`. Quote paths: the user folder has a space (`Eyad Elkhazmi`). Vite can buffer SSE if headers are missing (see plan/02-data-and-api.md, SSE event format).
