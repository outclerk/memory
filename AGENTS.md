# @outclerk/memory

Long-term memory for agents on Postgres and pgvector. One package, published
as `@outclerk/memory`.

- Use **yarn**. Never `npm` or `pnpm`.
- Never an em dash or en dash anywhere: code, comments, docs, commits.
- How to reply, write and work here: `.agents/skills/communication`. Read it
  before the first reply or edit. It is installed from `outclerk/skills`:
  change it there, then `npx skills update --source outclerk/skills`.
- No code file over 300 lines. DRY it up before splitting it.
- The lib knows nothing about any one app. App words (roles, teams, tool
  names) belong in the app that uses it.
- Tests mirror `src/`: `src/a/b.ts` is tested in `tests/unit/a/b.test.ts`.
  Integration tests go in `tests/integration/` the same way.
- Each provider is one folder in `src/providers/<name>/` holding all its
  parts (embedder, extractor), imported as `@outclerk/memory/providers/<name>`.
  A new provider is a new folder, never a change to the entry points.
- Unit tests run with no database and no network: use
  `createInMemoryStore`. Integration tests start a pgvector container
  (Docker), or use `TEST_DATABASE_URL` when it is set.
- Write the test first and watch it fail.
