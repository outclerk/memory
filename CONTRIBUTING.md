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

## Pull requests

- One change per pull request, with a test that fails without it.
- Add a line to `CHANGELOG.md` under `[Unreleased]` for anything a user of
  the library would notice.
- CI must pass: lint, type check, build, and every test.
- Conventional commit titles: `feat:`, `fix:`, `docs:`, `refactor:`,
  `test:`, `chore:`.

## Code

The rules are in [AGENTS.md](AGENTS.md). In short: yarn only, no file over
300 lines, tests mirror `src/`, and the library knows nothing about any one
app. A new model provider is a new folder in `src/providers/`.
