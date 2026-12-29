# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-29

### Fixed

- Problem matcher definitions now use unique owners (`agore-skill-coded`, `agore-skill-plain`, and `agore-skill-table`), fixing `::add-matcher::` registration failures caused by duplicate owners, and the post step removes all three.

## [0.1.0] - 2026-12-19

### Added

- GitHub Action `agore-dev/setup-agore` that installs the `agore` CLI and Agore plugins (`skill`, `eval`, and third-party `<owner>/<repo>` plugins) on Linux, macOS, and Windows for `x64` and `arm64`.
- Version resolution for `latest`, major (`0`), major.minor (`0.4`), and exact (`0.4.2`) constraints against GitHub Releases, ignoring drafts and prereleases unless an exact prerelease is requested.
- `plugins` input supporting comma-separated and multiline lists, pinned versions (`name@version`), leading `- ` list markers, `#` comments, and the special value `none`.
- `agore.yaml` discovery through the `config` input: plugins are installed from the top-level `plugins:` list when the `plugins` input is empty, and version pins are inherited for plugins without an explicit constraint.
- Fail-closed SHA-256 verification of every `agore` and plugin archive against the release's `checksums.txt` before extraction.
- Managed plugin installation layout under the standard OS data directory, exposing both `agore <plugin>` and `agore-<plugin>` on `PATH`.
- Deterministic caching of the `agore` CLI and plugin binaries through `@actions/cache`, with a `cache-hit` output.
- Bundled problem matcher for `agore-skill lint` diagnostics, covering both `file:line:col` lines and the rounded Unicode table output, cleaned up by the action's post step.
- Public-first release asset downloads that fetch `browser_download_url` without sending an `Authorization` header, with an authenticated API fallback for private repositories that does not forward credentials across redirects.
- Unauthenticated GitHub Releases client support when `github-token` is empty, so the action works for public repositories without a token.
- Single-file `dist/index.js` and `dist/post.js` bundles targeting the Node 24 Actions runtime, with a build drift check (`npm run check`).
- English `README.md` and Simplified Chinese `README.zh-CN.md`, CI, release, CodeQL, and OpenSSF Scorecard workflows, and organization-standard community and contribution files.
