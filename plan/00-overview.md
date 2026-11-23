## 0. Where we are

- [x] Repo on the PC at `C:\Users\Eyad Elkhazmi\Desktop\Study-buddy`, pushed to `github.com/Rev-300/study-buddy`
- [x] Agent can create/edit files, run commands, commit and push
- [ ] **Blocker: the model API URL and model id.** Nothing in Slice 0 works without it (see Step P)

### Timeline (deadline ≈ Thu Nov 27)
| Day | Target |
|---|---|
| Sun Nov 22 | Step P + Slice 0 + Slice 1 |
| Mon Nov 23 | Slice 2 (uploads + parsers) |
| Tue Nov 24 | Slice 3 (chats with citations) |
| Wed Nov 25 | Slice 4 (quiz) + Slice 5 (explain simpler) |
| Thu Nov 26 | Slice 6 (demo polish), rehearse, record backup video |

### Cut lines (if we fall behind, cut in this order)
1. Slice 5 (explain simpler) becomes a button that re-asks the same question with "explain simpler" appended. No new UI.
2. DOCX/PPTX parsing → keep PDF/TXT/MD only.
3. Chat rename → keep create/switch/delete only.
Never cut: courses, uploads (PDF), chat with citations, quiz. Those are the demo.

---


## Step P — Find the model API (do this first)

Goal: a working OpenAI-compatible endpoint for Qwen, served by Bionic's Local Model API.

1. Find Bionic's listening ports (PowerShell):
   ```
   Get-NetTCPConnection -State Listen | ? { (Get-Process -Id $_.OwningProcess).ProcessName -like "*bionic*" } | Select LocalAddress, LocalPort
   ```
2. For each port: `curl.exe -s http://127.0.0.1:<port>/v1/models`
3. The port that returns JSON with a `data` array is the one. Note the exact model `id`.
4. Test a real completion:
   ```
   curl.exe -s http://127.0.0.1:<port>/v1/chat/completions -H "Content-Type: application/json" -d "{\"model\":\"<id>\",\"messages\":[{\"role\":\"user\",\"content\":\"Say hi in 3 words\"}]}"
   ```
5. Test streaming: the same request with `\"stream\":true`. You should see lines starting with `data:`.
6. Record in DECISIONS.md: base URL, model id, whether streaming works, whether replies contain `<think>` blocks or a `reasoning_content` field.

If none of the ports return a model list → stop and tell Eyad (fallback: LM Studio server on port 1234 with the same model).

---
