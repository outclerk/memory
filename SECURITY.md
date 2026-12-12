# Security

Please report a vulnerability privately, not in a public issue: use
[GitHub's private reporting](https://github.com/outclerk/memory/security/advisories/new).
We aim to answer within a week.

Fixes go into the latest release only.

## What to know when using the library

- Memories are written partly by models from user input. Treat them as
  untrusted data: render them with `renderMemories`, which labels them as
  data and escapes tags, and never put them in a prompt as instructions.
- `scope` is the only boundary between memories. Your app decides who may
  read and write which scope; the library does not check.
- `forget` is a hard delete of every version. Use it for data that must not
  be kept.
