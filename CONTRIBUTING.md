# Contributing to TakeSift

Thank you for helping improve TakeSift! Contributions from creators, editors, and developers are welcome.

## Guiding principles

1. **Offline-first & zero bloat** — The core browser app (`dist/TakeSift.html`) must work offline with zero external runtime dependencies or network requests.
2. **Creator in control** — Surface honest evidence and warnings; never auto-pick takes or claim to detect acting quality, emotion, or rehearsals from text alone.
3. **Privacy by default** — Never store local filesystem paths, personal recordings, or unreleased scripts in exported sessions, cut lists, issues, or pull requests.
4. **Backward compatibility** — Keep existing v1 session imports and public engine APIs working when adding new capabilities.

## Development setup

Requires **Node.js 22+**. No `npm install` is needed.

```sh
node --test
node build.js
node tools/browser-smoke.cjs   # optional; requires Chrome, Edge, or CHROME_BIN
```

## Making a change

1. Fork or branch from the main development branch.
2. Edit `engine.js`, `demos.js`, `app.js`, `index.html`, or `style.css`.
3. Add or update automated tests in `*.test.js`.
4. Rebuild the standalone bundle (`node build.js`) and commit `dist/TakeSift.html` alongside source changes (CI verifies `git diff --exit-code dist`).
5. Describe what changed, how you tested it, and any remaining limitations in your pull request.

## Reporting issues

Use the bug report or feature request templates in `.github/ISSUE_TEMPLATE/`. Please provide a **small fictional script and caption sample** — never attach private recordings or personal transcripts.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
