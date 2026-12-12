# DocChat: working instructions for the coding agent

This is the instruction file the agent worked under, adapted for this repository. The original sat
next to my plan, outside this repo; I changed its paths and removed lines about my own folders and
git preferences.

## What this is

A take-home: "Chat With Your Documents". Users sign up, upload PDF, DOCX, TXT or MD files and ask
questions. Answers come with citations, and the app says so when the documents don't contain the
answer. Documents get new versions, and deleting a document removes everything derived from it.
Stack fixed by the brief: Next.js and Tailwind (frontend), Express (backend), TypeScript, DeepSeek
as the LLM.

## How to work

- Read the plan and system design before building. They are kept outside this repository.
- Build layer by layer. Each layer gets its own tests before the next one starts.
- Code goes in `api/`, `web/` and `shared/`.
- Record every design or scope decision with its date and reason, and add one dev-log entry per
  working session. Both logs are kept outside this repository.
- Use pnpm. Never npm or yarn.
- Never commit `.env` files or secrets. `.env.example` holds safe defaults only.
- Say what will run before starting containers or local models, and ask before installing tools.

## Rules from the plan's acceptance checklist

- Every API query is scoped by user id in one enforced place. A test proves user B can't list,
  retrieve, cite or delete user A's data.
- Logs never contain document text, questions or answers, only ids.
- Retrieval reads only chunks of the active version. A test proves it.
- Document text is fenced as data. Instructions inside documents are ignored.
- No secrets in the repo. Lint, typecheck and tests pass in CI.
