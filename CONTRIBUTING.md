# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Setup

Needs Node 24 (see `.nvmrc`), yarn (through `corepack enable`), and Docker
for the integration tests.

```sh
yarn install
yarn test:run      # unit tests, then integration tests in a pgvector container
yarn lint
yarn ts:check
```

Integration tests start `pgvector/pgvector:pg16` with Testcontainers. To use
a Postgres you already run, set `TEST_DATABASE_URL`. With OrbStack, set
`DOCKER_HOST` to its socket (see `.env.example`).

## The extraction prompt

The prompt lives in `src/extraction/prompt/`: the instructions in
`system.md`, the user message in `message.ts`, the answer's JSON Schema in
`schema.ts`. Before and after changing it, run the evals, which call the real model
picked by `.env` and cost money, so they stay out of `yarn test`:

```sh
yarn eval
```

## Pull requests

- One change per pull request, with a test that fails without it.
- A change to the extraction prompt says how `yarn eval` did before and
  after.
- Add a line to `CHANGELOG.md` under `[Unreleased]` for anything a user of
  the library would notice.
- CI must pass: lint, type check, build, and every test.
- Conventional commit titles: `feat:`, `fix:`, `docs:`, `refactor:`,
  `test:`, `chore:`.

## Code

The rules are in [AGENTS.md](AGENTS.md). In short: yarn only, no file over
300 lines, tests mirror `src/`, and the library knows nothing about any one
app. A new model provider is a new folder in `src/providers/`.

## Releasing

Maintainers publish new versions with the steps in
[RELEASING.md](RELEASING.md).
