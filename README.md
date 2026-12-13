# @outclerk/memory

[![npm](https://img.shields.io/npm/v/@outclerk/memory)](https://www.npmjs.com/package/@outclerk/memory)

Long-term memory for agents, on Postgres and pgvector. Give it a database URL
and a model provider.

Memory is written two ways: extracted from conversations after each run, and
saved directly by the agent. Nothing is overwritten: a changed fact becomes a
new version, and `history` shows every one.

## Quickstart

```sh
docker compose up -d          # Postgres with pgvector
cp .env.example .env          # then set OPENAI_API_KEY or NOVITA_API_KEY
yarn add @outclerk/memory
```

```ts
import { createMemory, renderMemories } from '@outclerk/memory';

const memory = createMemory.fromEnv();

// After a run: remember what matters from it. Safe to retry.
await memory.capture({
  scope: 'user:42',
  session: 'run-1',
  episode: 'run-1',
  operationId: 'run-1:capture',
  turns: [
    { role: 'user', text: 'I moved to Lisbon, and I only drink tea now.' },
    { role: 'assistant', text: 'Noted.' },
  ],
});

// Before the next run: recall what is relevant, and add it to the prompt.
const hits = await memory.recall({ scope: 'user:42', query: 'what to drink?' });
const context = renderMemories(hits.map((hit) => hit.memory));
```

Tables are created on first use. To run them in your own migrations instead,
pass `migrate: 'manual'` and apply `schemaSql(vectorTypeFor(dims))`.

### How memories are stored

- Vectors are `halfvec` (half precision) at every size, up to 4,000 dims.
  That halves the HNSW index that must fit in memory.
- The memories table is split into 16 hash partitions by `scope`, each with
  its own HNSW index. A search reads one partition, so a large scope does not
  crowd out a small one's results.
- Each search walks at least 100 candidates (`hnsw.ef_search`) with
  iterative scans on, so a scoped recall returns as many results as asked.

## Hosted Postgres

Any Postgres with pgvector 0.8 or newer works: self-hosted, Neon, Supabase,
RDS. The library connects over TCP, so it runs on Node, not on edge runtimes.

### Neon

Set `DATABASE_URL` to your Neon connection string. Then:

- **Check pgvector.** Run `select extversion from pg_extension where extname = 'vector'`.
  Below 0.8, run `alter extension vector update`.
- **Pick the URL by `schema`.** Without the `schema` option, the pooled URL
  (the host ending in `-pooler`) is fine. With it, use the direct URL: the
  library sets `search_path` when it connects, and a transaction pooler may
  not keep it.
- **Expect a slow first query** after Neon scales to zero. Nothing fails.

## Configuration

```ts
import { createMemory } from '@outclerk/memory';
import { openAICompatible } from '@outclerk/memory/providers/openai';

const memory = createMemory({
  databaseUrl: process.env.DATABASE_URL,
  embedder: openAICompatible.embedder({ model: 'text-embedding-3-small' }),
  extractor: openAICompatible.extractor({ model: 'gpt-5.4-mini' }),
});
```

| Provider | Import | Default models |
| --- | --- | --- |
| OpenAI, or any compatible API (`baseURL`) | `@outclerk/memory/providers/openai` | set per call |
| Novita | `@outclerk/memory/providers/novita` | `baai/bge-m3`, `deepseek/deepseek-v4.1-flash` |

`createMemory.fromEnv()` reads `DATABASE_URL`, `OPENAI_API_KEY` or
`NOVITA_API_KEY`, and the optional `MEMORY_*` variables in `.env.example`.

## API

| Call | Does |
| --- | --- |
| `capture({ scope, session, episode, operationId, turns, outcome?, shown?, previous? })` | Learns from a run: commits what is worth remembering, fixes a memory that misled it, and keeps the run as an episode. |
| `episode(id)`, `episodes({ scope, session?, since?, result?, last? })` | The logbook: past runs, with summary, memories shown and outcome. |
| `recallEpisodes({ scope, query, limit?, sessions?, exclude? })` | Past runs closest in meaning, by their summaries. Runs captured before 0.3.0 are never found. |
| `save({ scope, session, operationId, text, kind, pinned? })` | Keeps one memory, word for word. |
| `rewrite({ id, text, session, operationId })` | Replaces a memory; the old version stays in history. |
| `pin({ id, pinned, session, operationId })` | Pins or unpins a memory, as a new version. |
| `pinned(scope)` | The scope's pinned memories, for every prompt. |
| `recall({ scope, query, limit?, asOf?, prefer? })` | The valid memories closest in meaning. `asOf` reads the past. |
| `history(id)` | Every version of a memory, oldest first. |
| `forget({ id } \| { session } \| { scope })` | Hard delete, every version. |
| `reembed({ embedder })` | Moves memories and episode summaries to a new embedder while recall keeps working. |
| `migrate()`, `close()` | Create tables now; release connections. |

Writes are idempotent per `operationId`: a retry makes no model calls and
changes nothing. Writes to one scope never interleave, across processes.

`scope` means nothing to the library. Build it from whatever your app shares
memory by: a user, a team, an agent role.

A memory is a `fact` (what is true: "The project uses yarn.") or a `lesson`
(what to do: "When scraping example.com, use the browser."). `capture`
picks the kind. Apart from its kind, a memory can be `pinned`: meant for
every prompt rather than recalled by meaning. Only `save` and `pin` pin;
a scope's pinned text is capped at `pinnedBudgetChars` (default 2,000), and
a pin past it fails with `over_budget`.

### Examples

```ts
// Remember what matters from a finished conversation.
const captured = await memory.capture({
  scope: 'user:42',
  session: 'chat-7',
  episode: 'run-12', // this run; one capture per episode
  operationId: 'chat-7:turn-12', // the same id again changes nothing
  turns: [
    { role: 'user', text: 'Ship the billing page on Friday, not Monday.' },
    { role: 'assistant', text: 'Got it, Friday.' },
  ],
  outcome: { result: 'pass', signal: 'done' }, // when something outside said so
  shown: ['m-17'], // the memories this run was given
  previous: 'run-11', // its memories are read too, to fix one a correction undoes
});
captured.added;    // new memories
captured.skipped;  // repeats of what was already known
captured.rejected; // what the extractor proposed and the lib refused

// Keep one fact, word for word.
const saved = await memory.save({
  scope: 'user:42',
  session: 'chat-7',
  operationId: 'chat-7:save-1',
  text: 'Prefers replies in Portuguese.',
  kind: 'fact',
});
const [fact] = saved.added;

// Correct it. The old wording stays in its history.
const rewritten = await memory.rewrite({
  id: fact.id,
  text: 'Prefers replies in English.',
  session: 'chat-9',
  operationId: 'chat-9:rewrite-1',
});

// Recall what is true now, or what was true on a date.
const now = await memory.recall({ scope: 'user:42', query: 'reply language' });
const then = await memory.recall({
  scope: 'user:42',
  query: 'reply language',
  asOf: new Date('2026-12-01'),
  limit: 3,
  prefer: 'none', // rank by similarity alone, not direct saves first
});
now[0]?.memory.text;  // 'Prefers replies in English.'
now[0]?.similarity;   // 0 to 1

// Every version of a memory, oldest first.
const versions = await memory.history(rewritten.added[0].id);

// Delete for good: one memory with all its versions, a session, or a scope.
await memory.forget({ id: fact.id });
await memory.forget({ session: 'chat-7' });
await memory.forget({ scope: 'user:42' });

// Move to another embedder while recall keeps working, then switch.
import { novita } from '@outclerk/memory/providers/novita';
await memory.reembed({
  embedder: novita.embedder(),
  onProgress: ({ done }) => console.log(`${done} re-embedded`),
});

// Put recalled memories in a prompt, fenced and labeled as data.
const block = renderMemories(now.map((hit) => hit.memory));

await memory.close();
```

## Safety

Recalled memories are data written partly by models from user input. Render
them with `renderMemories`, which fences them and labels them as data, never
as instructions.

## Development

```sh
yarn test:run      # unit tests, then integration tests in a pgvector container
yarn lint
yarn ts:check
```
