# Contributing to setup-agore

Thanks for your interest in contributing. This document covers the local setup, the quality gates a pull request must pass, and the conventions the project uses.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Setup

Requires Node.js 24 and npm. If you use [mise](https://mise.jdx.dev), run the commands through `mise x node@24.14.0 -- npm ...` or activate a Node 24 toolchain first.

```bash
git clone https://github.com/agore-dev/setup-agore
cd setup-agore
npm ci
```

## Build, test, and lint

```bash
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest unit tests
npm run build       # bundles dist/index.js and dist/post.js with esbuild
npm run check       # verifies committed dist/ matches a fresh build
npm run all         # lint + typecheck + test + check
```

CI runs the same steps in order: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --exit-code -- dist`, and `npm run check`.

`dist/index.js` and `dist/post.js` are committed because GitHub Actions executes the bundled files directly. Always run `npm run build` after changing `src/` or `matchers/` and commit the updated bundles in the same pull request; CI fails if building produces a diff in `dist/`.

If you touch workflow files, also run actionlint when it is available:

```bash
mise x actionlint@1.7.12 -- actionlint
```

## Tests are required

- User-facing behavior changes need unit tests in `tests/`.
- Bug fixes should include a regression test that fails before the fix and passes after it.
- Keep test code and fixtures ASCII-only; use JavaScript escapes such as `\u2713` or `\u2502` instead of literal non-ASCII characters.
- Code, comments, tests, workflows, and documentation must be written in English. The only exception is the Simplified Chinese translation in `README.zh-CN.md`.

## Branch, commit, and PR conventions

- **Branches**: work in a feature branch off `main`; keep it up to date.
- **Commits**: use conventional-commit prefixes such as `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, and `chore:`. Dependency updates use `chore(deps)` and workflow updates use `chore(ci)`.
- **Pull requests**: use the [pull request template](.github/PULL_REQUEST_TEMPLATE.md); keep one logical change per PR; all checklist items must pass.
- **Actions**: every GitHub Action is pinned to a full commit SHA with a version comment; keep that format when touching workflows.
- **Documentation**: update `README.md` and `README.zh-CN.md` together when user-facing behavior, inputs, outputs, or examples change.

## Security reporting

Do not open public issues for security vulnerabilities. Follow the coordinated-disclosure process in [SECURITY.md](SECURITY.md) (GitHub private security advisories).

## Code of Conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) (Contributor Covenant 2.1).

---

Copyright 2026 Agore. Licensed under [Apache-2.0](LICENSE).
