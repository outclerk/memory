# Writing that ships

Code comments, commit messages, PR descriptions, docs, and UI copy. Other
people read these too, but they carry the same style.

## Dashes

Never an em dash (U+2014) or en dash (U+2013). No exceptions, in any file.

| Instead of a dash for | Use |
| --- | --- |
| Joining two thoughts | A period. Two sentences. |
| Introducing a list or an explanation | A colon. |
| An aside | Parentheses. |
| A compound word | A hyphen: `build-off-box`. |
| A range | "to": `3 to 5`, `Mon to Fri`. |

Copying text from somewhere else does not exempt it. Rewrite the dash when it
lands in the repo.

## Sentences

- Short. Split anything that needs a semicolon or a second comma clause.
- Say why, not what. The code already says what.
- Plain words over clever ones. No "leverage", "robust", "seamless".

## Commits and PRs

- Commit: `<type>: <description>`, imperative, lowercase type
  (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`).
- PR body: `## Summary` as bullets, `## Test plan` as a checklist. Nothing
  else unless a reviewer needs it.

## UI copy

- Say what the person can do, in their words, not the schema's.
- Buttons are verbs: "Save", "Invite", never "OK" or "Submit".
- Errors say what happened and what to do next, in one sentence each.
- Every sentence a person reads ends with a period: toasts, errors, hints,
  empty states, and placeholders. "Type your script." not "Type your
  script". Labels, titles, and button text are not sentences and take none.
- Never drop a period the user wrote, and never match a neighbour that lacks
  one. The neighbour is the bug.
