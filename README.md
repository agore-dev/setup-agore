# Setup Agore

<p align="center">
  <a href="https://github.com/agore-dev/setup-agore/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/agore-dev/setup-agore/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/agore-dev/setup-agore/releases"><img alt="Release" src="https://img.shields.io/github/v/release/agore-dev/setup-agore"></a>
  <a href="https://github.com/agore-dev/setup-agore/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/agore-dev/setup-agore"></a>
  <a href="https://github.com/agore-dev/setup-agore/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://github.com/agore-dev/setup-agore/actions/workflows/codeql.yml/badge.svg"></a>
</p>

<p align="center"><a href="./README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a></p>

GitHub Action that installs the [Agore](https://github.com/agore-dev/agore) CLI and its plugins, with SHA-256 verification, deterministic caching, and a problem matcher for `agore skill lint` annotations.

```yaml
- uses: actions/checkout@v4
- uses: agore-dev/setup-agore@v0
  with:
    version: latest
    plugins: |
      skill
      eval
- run: agore skill lint --strict
```

`@v0` tracks the latest `0.x` release and is updated automatically by the release workflow. For stricter supply-chain policies such as OpenSSF Scorecard, pin the action to a full commit SHA (for example `agore-dev/setup-agore@<full-sha> # v0.1.0`) and let Dependabot keep the pin current.

The action is a standalone TypeScript bundle (`dist/index.js` + `dist/post.js`), so it needs no build step or runtime `node_modules` in consuming repositories.

> **Runtime:** `action.yml` uses `using: node24`. GitHub-hosted runners support Node 24 out of the box; self-hosted runners must run an Actions runner release with Node 24 support.

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `version` | `latest` | Version of the `agore` CLI to install. Accepts `latest`, `1`, `0.4`, `0.4.2`, and tolerates a leading `v` (`v0.4.2`). |
| `plugins` | `""` | Comma-separated or multiline list of plugins to install. Supports `name`, `name@version`, leading `- ` list markers, `#` comments, and the special value `none` to skip all plugins. When empty, plugins listed under `plugins:` in `config` are installed. |
| `config` | `agore.yaml` | Path to `agore.yaml`, used as the plugin fallback when `plugins` is empty and for version inheritance when a plugin in `plugins` has no version constraint. Unknown fields such as `skill:` and `eval:` are ignored. |
| `github-token` | `${{ github.token }}` | Token used for GitHub Releases API requests to avoid rate limits and to read private repositories. Leave it empty to use an unauthenticated client for public repositories. Public release assets are always downloaded without an `Authorization` header. |
| `cache` | `true` | Cache downloaded `agore` and plugin binaries with `@actions/cache`. |
| `problem-matcher` | `true` | Register the bundled problem matcher for `agore skill lint` diagnostics. The action's post step removes it when the job finishes. |

## Outputs

| Output | Description |
| --- | --- |
| `version` | Resolved exact `agore` version installed, without a leading `v` (for example `0.2.0`). |
| `plugins` | JSON object of resolved plugin versions, for example `{"eval":"0.2.1","skill":"0.4.2"}`. |
| `cache-hit` | `true` when the plugin cache was restored, otherwise `false`. |

All outputs, logs, and cache keys use canonical no-`v` versions.

## Plugin input syntax

GitHub Actions inputs are strings, so `plugins` accepts comma-separated and/or multiline values:

```yaml
# Comma-separated
- uses: agore-dev/setup-agore@v0
  with:
    plugins: skill, eval
```

```yaml
# Multiline with pinned versions
- uses: agore-dev/setup-agore@v0
  with:
    plugins: |
      skill
      eval@0.2
```

```yaml
# List markers and comments are stripped for convenience
- uses: agore-dev/setup-agore@v0
  with:
    plugins: |
      # installed in one step
      - skill        # lints and packages skills
      - eval@0.2.1   # evaluates agents, models, skills and MCPs
```

- Duplicate plugins are installed once; the last constraint wins.
- Use `plugins: none` to install only `agore`, even when `agore.yaml` lists plugins.
- Omit `plugins` (or leave it empty) to install the plugins listed under `plugins:` in `agore.yaml`.
- A plugin in `plugins` without a version constraint inherits a pin from `agore.yaml` if present:
  `plugins: skill` with `- skill@0.4` in `agore.yaml` installs `agore-skill@0.4`; otherwise it resolves `latest`.
- Official short names:
  - `skill` -> `agore-dev/agore-skill` (binary `agore-skill`)
  - `eval` -> `agore-dev/agore-eval` (binary `agore-eval`)
- Third-party plugins use `<owner>/<repo>` specs, for example `acme/agore-foo@1`.

### `agore.yaml`

The canonical `agore` CLI format declares `plugins:` as an ordered list of plugin specifications. This is the primary format written by `agore plugin add` and read by `agore plugin sync`:

```yaml
version: 1

project:
  name: my-skills

workspace:
  base: main

plugins:
  - skill@0.4
  - eval@0.2
  # - acme/agore-foo@1

# Owned by agore-skill and ignored by this action.
skill:
  lint:
    strict: true

# Owned by agore-eval and ignored by this action.
eval:
  model: mock
```

The flow-style list `plugins: [skill, eval]` (or `plugins: [skill@0.4, eval@0.2]`) is equivalent YAML and also works. Each entry may be `name` or `name@version`, with `latest` as the default constraint when no version is given.

For backward compatibility, this action also accepts a mapping form for `plugins:`:

```yaml
plugins:
  skill: "0.4"
  eval: "0.2"
  # acme/agore-foo: "1"
```

Prefer the list form: the `agore` CLI only reads and writes the list syntax, while the mapping form remains an accepted alternative in this action.

If `agore.yaml` does not exist or has no `plugins:` field, the action logs an informational message and installs only `agore`. Missing `config` is not an error.

## Version resolution

Requested versions are resolved against the repository's GitHub Releases, matching tags with or without a leading `v` (`v0.4.2` or `0.4.2`):

| Constraint | Resolution |
| --- | --- |
| empty / `latest` | Highest stable release |
| `1` | Highest `1.x.x` stable release |
| `0.4` | Highest `0.4.x` stable release |
| `0.4.2` | Exact `0.4.2` release |
| `0.4.0-rc.1` | Exact prerelease release |

Drafts are always ignored. Prereleases are ignored unless an exact prerelease version is requested.

## Release assets and SHA-256 verification

The action matches release assets dynamically for Linux, macOS, and Windows on `x64`/`amd64`/`x86_64` and `arm64`/`aarch64`:

- `agore-skill_0.4.2_linux_amd64.tar.gz`
- `agore-eval_0.2.1_Linux_x86_64.tar.gz` (GoReleaser default naming)
- `agore-skill_0.4.2_Darwin_arm64.tar.gz`
- `agore-skill_0.4.2_Windows_x86_64.zip`

`.tar.gz`/`.tgz` and `.zip` archives are supported. Every release download is verified against the release's `checksums.txt` before extraction. If `checksums.txt` is missing, the archive entry is missing, or the SHA-256 differs, the action fails closed and never extracts the archive.

Asset downloads are public-first: the action tries `browser_download_url` without an `Authorization` header, so public releases download directly without consuming GitHub REST API rate limits. If `browser_download_url` is absent or returns HTTP 401, 403, or 404 and a token plus the API asset URL are available, the action falls back to the API asset URL with `Accept: application/octet-stream` and `Authorization: Bearer <token>`. Redirects are followed manually without forwarding the `Authorization` header to the redirected host.

## Installation layout and `PATH`

`agore` is installed into the runner tool cache via `@actions/tool-cache` and its directory is added to `PATH`.

Plugins are installed into the managed Agore layout, and each version directory is also added to `PATH` so both plugin styles work:

| Platform | Layout |
| --- | --- |
| Unix | `${XDG_DATA_HOME:-~/.local/share}/agore/plugins/<name>/<version>/agore-<name>` |
| Windows | `%LOCALAPPDATA%\agore\plugins\<name>\<version>\agore-<name>.exe` |

This means both forms work in later `run:` steps:

```yaml
- run: agore skill lint --strict
- run: agore-skill lint --strict
- run: agore eval eval eval.yaml
- run: agore-eval eval eval.yaml
```

The action does not define custom `AGORE_*` environment variables. It uses the standard `GITHUB_TOKEN` input, `PATH` via `core.addPath`, and standard XDG / OS data directories.

## Caching

When `cache: true`:

- All plugin versions are resolved first with fast Releases API calls.
- The deterministic plugin cache key is `setup-agore-v1-${platform}-${arch}-${sorted name@exactVersion pairs}`, for example `setup-agore-v1-linux-x64-eval@0.2.1_skill@0.4.2`.
- `@actions/cache` restores the managed plugin directories. On a miss, all plugins are downloaded, verified, and extracted in parallel with `Promise.all`, then saved to the cache.
- `cache-hit` reflects whether the plugin cache was restored (`true`) or plugins were downloaded (`false`).
- The resolved `agore` CLI version is also cached under its own versioned key and reused across jobs when the runner tool cache does not already have it.

## Problem matcher

With `problem-matcher: true` (the default), the action registers `matchers/agore-skill.json`, which turns `agore skill lint` diagnostics into workflow annotations. It understands both line-oriented diagnostics and the real rounded Unicode table that `agore-skill lint` prints in non-TTY CI logs.

Line-oriented diagnostics:

```text
<file>:<line>:<col>: <severity> <CODE>: <message>
<file>:<line>: <severity> <CODE>: <message>
```

For example, `SKILL.md:12:5: error SPEC-001: bad frontmatter` becomes an error annotation on `SKILL.md` at line 12, column 5, with code `SPEC-001`.

Table rows use the columns `Skill`, `Rule`, `Severity`, `File`, and `Message`. For example, a row containing `demo-skill`, `SPEC-001`, `Error`, `skills/demo-skill/SKILL.md`, and `missing description` becomes an error annotation on `skills/demo-skill/SKILL.md` with code `SPEC-001` and message `missing description`. Table rows do not carry a line number, so they produce file-level annotations.

The matcher definitions use unique owners (`agore-skill-coded`, `agore-skill-plain`, and `agore-skill-table`). The action's `post` script emits `::remove-matcher owner=<name>::` for each of them to clean up at the end of the job.

## Example: `agore skill` CI

```yaml
name: Skill CI

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: agore-dev/setup-agore@v0
        with:
          version: "0.2"
          plugins: skill

      - name: Inspect changed skills
        if: github.event_name == 'pull_request'
        run: agore skill inspect --changed

      - name: Lint changed skills
        if: github.event_name == 'pull_request'
        run: agore skill lint --changed --strict

      - name: Lint all skills
        if: github.event_name == 'push'
        run: agore skill lint --strict
```

The bundled problem matcher annotates lint errors and warnings directly on the pull request diff.

## Example: `agore eval` secure PR reporting (two workflows)

Evaluating a pull request often requires running untrusted PR code. Keep that workflow read-only and without secrets, upload its results as an artifact, and let a separate `workflow_run` workflow running from the default branch post checks and PR comments with write permissions.

### 1. Pull request workflow (untrusted, read-only)

```yaml
# .github/workflows/agore-eval.yml
name: agore-eval

on: pull_request

permissions:
  contents: read
  security-events: write

jobs:
  eval:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: agore-dev/setup-agore@v0
        with:
          version: latest
          plugins: eval@0.2

      - name: Inspect
        continue-on-error: true
        run: agore eval inspect eval.yaml --format sarif -o agore-eval.sarif

      - name: Upload SARIF
        if: always()
        continue-on-error: true
        uses: github/codeql-action/upload-sarif@v4
        with:
          sarif_file: agore-eval.sarif

      - name: Evaluate
        run: agore eval eval eval.yaml --out runs --quiet

      - name: Upload run artifacts
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: agore-eval-report
          path: runs/
          retention-days: 7
```

### 2. Reporting workflow (trusted, default branch, write permissions)

```yaml
# .github/workflows/agore-eval-report.yml
name: agore-eval report

on:
  workflow_run:
    workflows: ["agore-eval"]
    types: [completed]

permissions:
  contents: read
  checks: write
  pull-requests: write

concurrency:
  group: agore-eval-report-${{ github.event.workflow_run.head_branch }}
  cancel-in-progress: true

jobs:
  report:
    if: github.event.workflow_run.event == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.repository.default_branch }}

      - uses: actions/download-artifact@v4
        with:
          name: agore-eval-report
          run-id: ${{ github.event.workflow_run.id }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
          path: artifact/runs

      - uses: agore-dev/setup-agore@v0
        with:
          version: latest
          plugins: eval@0.2

      - name: Gate
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: agore eval ci gate --runs-dir artifact/runs --policy .agore/gate.yaml

      - name: Comment
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: agore eval ci comment --runs-dir artifact/runs
```

The PR workflow never receives write permissions or secrets. The `workflow_run` workflow checks out the trusted default branch, downloads the artifact produced by the PR run, and uses `GITHUB_TOKEN` only for the Agore gate check and PR comment. Keep `--out` (`runs`) in the eval workflow and `--runs-dir` (`artifact/runs`) in the report workflow consistent with the uploaded artifact path.

## Development

Requires Node.js 24 and npm.

```bash
npm ci
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest unit tests
npm run build       # bundles dist/index.js and dist/post.js with esbuild
npm run check       # verifies committed dist/ matches a fresh build
npm run all         # lint + typecheck + test + check
```

`dist/index.js` and `dist/post.js` are committed because GitHub Actions executes the bundled files directly. CI fails if `npm run build` produces a diff in `dist/`. See [CONTRIBUTING.md](CONTRIBUTING.md) for local tooling, commit conventions, and the pull request checklist.

## Releases

Pushing a semantic version tag matching `v*.*.*` runs [`.github/workflows/release.yml`](.github/workflows/release.yml):

1. Verifies the committed bundles with `npm ci && npm run check`.
2. Creates a GitHub Release with auto-generated release notes.
3. Moves the matching major version tag (for example `v0` for `v0.1.0`, `v1` for `v1.2.3`) to the released commit.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); all pull requests must pass `npm run all` and keep the committed `dist/` bundles in sync.

## Security

Report vulnerabilities through GitHub private security advisories, never as public issues: see [SECURITY.md](SECURITY.md).

## Changelog

All notable changes are documented in [CHANGELOG.md](CHANGELOG.md) (Keep a Changelog format).

## License

Apache-2.0. See [LICENSE](LICENSE).
