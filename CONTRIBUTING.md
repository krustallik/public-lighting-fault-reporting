# Contributing

1. Work in a branch and open a pull request into `master`. Nobody can push into `master` directly.
2. Before you push, run `npm run format` and `npm run check` in the root of the project, and the tests of the part you
   changed. All commands are in [docs/development.md](docs/development.md).
3. When you change how something behaves, change the page in `docs/` in the same pull request.
4. A merge into `master` releases the version on the server.

## Rules the checks cannot see

- Fix a mistake together with a test that fails without the fix.
- Never edit a migration that is already in `master`; add a new one.
- No passwords, keys or real data of the city in the repository. It is public, and git keeps deleted files too.
- Texts for residents and administrators say what happened and what to do, without codes and technical words.
- Names of branches, commits and files describe the change, not the tool it was made with.
