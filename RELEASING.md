# Releasing

How to publish a new version of `@outclerk/memory`.

You need publish rights in the `outclerk` npm org, and yarn logged in to npm
(`yarn npm whoami`).

1. On a branch, rename `## [Unreleased]` in `CHANGELOG.md` to
   `## [X.Y.Z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` above it,
   and set `"version"` in `package.json`. Merge it.
2. On an up to date `main`, run the checks:

   ```sh
   yarn lint && yarn ts:check && yarn test:run
   ```

3. Publish:

   ```sh
   yarn npm publish --access public
   ```

4. Once the version is on npm, tag the commit and create the GitHub
   release, with the version's `CHANGELOG.md` section as the notes:

   ```sh
   git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
   gh release create vX.Y.Z --verify-tag --title vX.Y.Z --notes-file notes.md
   ```
