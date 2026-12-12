# Changelog

What changed for people using `@outclerk/memory`, newest first. The format is
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each release's
section is its release notes.

## [Unreleased]

### Added

- Every memory has a `kind`: a `fact` (what is true) or a `lesson` (what to
  do). `capture` picks it; `save` takes it.
- Pinned memories, for every prompt: `save({ pinned: true })`, `pin` and
  `pinned(scope)`. A scope's pinned text is capped (`pinnedBudgetChars`,
  default 2,000 characters), and a pin past it fails with `over_budget`.
  A rewrite or a newer extracted version keeps the pin.

### Changed

- `save` needs a `kind`.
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
