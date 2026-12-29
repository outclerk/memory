# Changelog

What changed for people using `@outclerk/memory`, newest first. The format is
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each release's
section is its release notes.

## [Unreleased]

### Added

- `memory.scope('user:42')`: the same memory, held to one scope, with
  `.session('chat-7')` for writes. No call repeats the scope, and an id from
  another scope is treated as one that does not exist. Use it for anything a
  user or a model can name.
- A session's `capture({ runId, turns })` takes one id for the run, in place
  of `episode` and `operationId`.
- `recallText({ query, limit? })`: pinned and relevant memories as one block
  for a prompt.
- `minSimilarity` on an `Embedder`, and on `openAICompatible.embedder`: the
  recall cutoff that fits the model. `createMemory`'s own setting still wins.
- `forget({ id })` and `forget({ session })` take a `scope`, as do `rewrite`,
  `pin`, `history` and `episode`. Without it they work as before, across
  every scope.

### Changed

- A custom `Store` must honor `scope` beside `id` or `session` in `forget`.
  One that ignores it deletes that session's memories in every scope.

## [0.3.0] - 2026-12-13

### Added

- `recallEpisodes({ scope, query, limit?, sessions?, exclude? })`: find past
  runs by meaning, not only by id, session or date. `capture` now embeds each
  episode's summary, and `reembed` moves those vectors with the memories.
  Runs captured before this release have no vector and are never found this
  way; everything else about them is unchanged.
- The episodes table gains an `embedding` column and an HNSW index when the
  store opens, like earlier added columns.

### Changed

- `Store` gains `searchEpisodes`, and `StoreWriter.insertEpisode` takes a
  `StoredEpisode` (an episode with its summary's vector). A custom `Store`
  must add both.
- `PendingText` and `ReembeddedVector` carry a `kind` (`memory` or
  `episode`). A custom `Store` must keep it through a reembed.

## [0.2.0] - 2026-12-12

### Added

- Every memory has a `kind`: a `fact` (what is true) or a `lesson` (what to
  do). `capture` picks it; `save` takes it.
- Pinned memories, for every prompt: `save({ pinned: true })`, `pin` and
  `pinned(scope)`. A scope's pinned text is capped (`pinnedBudgetChars`,
  default 2,000 characters), and a pin past it fails with `over_budget`.
  A rewrite or a newer extracted version keeps the pin.
- Memory learns from how a run went. `capture` takes the run's `outcome`
  (pass or fail, from a signal outside the agent) and the memories it was
  `shown`; on a failure, the memory that misled it is rewritten or dropped.
- Corrections fix what misled the run before: give `capture` the
  `previous` run in the session, and what that run was shown is read too,
  so "don't use npm here, we use yarn" replaces the npm lesson.
- Every captured run is kept as an episode: a summary, the memories it was
  shown, and its outcome. Read them with `episode(id)` and
  `episodes({ scope, session?, since?, result?, last? })`; `forget` by session or
  scope removes them too.

### Changed

- `save` needs a `kind`.
- `capture` needs an `episode` id for the run, one capture per id; a second
  fails with `episode_exists`.
- A custom `Extractor` receives one request object (`turns`, `known`,
  `shown`, `outcome`) and must return a `summary`.
- A 0.1.0 database gains the new columns on open; its memories become
  unpinned facts.

## [0.1.0] - 2026-12-12

### Added

- `createMemory` and `createMemory.fromEnv()`: memory on Postgres with
  pgvector from a database URL and a model provider.
- `capture` extracts memories from a conversation; `save` keeps one word for
  word; `rewrite` corrects one and keeps the old version.
- `capture` reads tool calls too (`role: 'tool'`), so an agent learns how a
  project builds, where things live and what fixed a failure. Secrets a tool
  printed are never kept. A long run keeps its task and its latest turns.
- A turn's `at` dates it for extraction, so "next Friday" is saved as the
  date it meant, not words that go stale.
- `recall` finds memories by meaning, as of now or any past date, with
  direct saves ranked ahead of extracted ones on a near tie.
- `history` shows every version of a memory; `forget` deletes one with all
  its versions, a session, or a scope.
- `reembed` moves every memory to a new embedder while recall keeps working.
- Writes are idempotent per `operationId`, and writes to one scope never
  interleave, across processes.
- Providers for OpenAI, any OpenAI-compatible API, and Novita.
- `renderMemories` puts memories in a prompt, fenced and labeled as data.
- `schema` option keeps the tables in a Postgres schema of their own.
- Storage built to scale: vectors in half precision and memories split into
  16 partitions by scope, so the index needs half the memory and a large
  scope never reduces recall for a small one. Recall returns the full number
  of results asked for, even in a small scope.
