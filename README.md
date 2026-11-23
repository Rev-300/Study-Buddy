# Study Buddy

Study from your own course notes with an AI model that runs **locally on this PC** (Qwen, served by Bionic).
Upload notes to a course, chat with them (answers cite the page or slide), quiz yourself, and get hard ideas explained simply.

## How to run

You need: Node 20+ and Bionic running with a Qwen model loaded and its Local Model API switched on.

1. Install everything (first time only):
   ```
   npm run install:all
   ```
2. Copy `.env.example` to `.env` and check the values:
   - `QWEN_BASE_URL`: Bionic's API, e.g. `http://127.0.0.1:1235/v1`
   - `QWEN_MODEL`: the model id from `curl.exe -s http://127.0.0.1:1235/v1/models`
3. Start the server and the app with one command:
   ```
   npm run dev
   ```
4. Open http://localhost:5173. The **Model test** page (`/test`) checks that the model replies.

Server: http://localhost:4000 (health check: `/api/health`). Client: http://localhost:5173.

## Troubleshooting
- **"can't reach … is Bionic running?"**: start Bionic, load the model, turn on the Local Model API, and check the port in `.env`.
- **First reply is slow**: the model loads into memory on the first request after it's been idle.
- **PowerShell**: use `curl.exe`, not `curl`.
