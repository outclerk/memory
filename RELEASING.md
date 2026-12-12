# Releasing

How to publish a new version of `@outclerk/memory` to npm and GitHub.

## Once per machine

- Be a member of the `outclerk` org on npm, with publish rights.
- Turn on two-factor for npm with a security key (Touch ID works).
- Log yarn in with an npm token, from your own terminal:

  ```sh
  yarn config set npmAuthToken <token> -H
  yarn npm whoami
  ```

## Each release

1. On a branch, rename `## [Unreleased]` in `CHANGELOG.md` to
   `## [X.Y.Z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` above it,
   and set `"version"` in `package.json`. Merge it.
2. On an up to date `main`, run the checks and look at what will ship:

   ```sh
   yarn lint && yarn ts:check && yarn test:run
   yarn pack --dry-run
   ```

3. Publish from your own terminal. The security key prompt does not work
   in a non-interactive shell, so an agent cannot run this step.

   ```sh
   yarn npm publish --access public
   ```

   Open the link it prints and confirm with your security key.
4. Wait for npm's review. Until it passes, npm shows a placeholder
   (`0.0.0-stage`, "Temporary Holding Version"). The release is out when
   this prints the new version:

   ```sh
   curl -s https://registry.npmjs.org/@outclerk%2fmemory/latest | grep -o '"version":"[^"]*"'
   ```

5. Tag the published commit and create the GitHub release. Use the
   version's section of `CHANGELOG.md` as the notes.

   ```sh
   git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
   gh release create vX.Y.Z --verify-tag --title vX.Y.Z --notes-file notes.md
   ```
