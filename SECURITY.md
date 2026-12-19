# Security Policy

## Supported versions

The project is pre-1.0. Security fixes target the `main` branch and the latest published `v0.x` release on the moving `v0` tag. Older patch releases are not maintained separately until a formal support policy is published.

| Version / line | Supported |
| --- | --- |
| `main` (v0.x, pre-1.0 development) | :white_check_mark: |
| Latest `v0.x` release (`v0` moving tag) | :white_check_mark: |
| Older `v0.x` releases | Best effort only |

## Reporting a vulnerability

**Please do not report vulnerabilities in public issues, discussions, or pull requests.**

Report privately through **GitHub Security Advisories** (the *Security* tab -> *Report a vulnerability*):

<https://github.com/agore-dev/setup-agore/security/advisories/new>

If you cannot use GitHub Security Advisories, contact the maintainers through a private channel on GitHub and say that you have a security report.

Please include what you can of the following:

- The affected action version or commit SHA (for example `agore-dev/setup-agore@v0` and the resolved tag) and the affected file or workflow.
- A minimal reproduction (workflow snippet, `agore.yaml` sample with secrets redacted, and relevant logs).
- Impact and, if known, a suggested fix.
- Your contact for follow-up and your disclosure intentions.

## Scope

In scope:

- The action source in `src/`, the bundled `dist/index.js` and `dist/post.js`, and the bundled problem matcher in `matchers/`.
- Credential and token handling, including how `github-token` is used for GitHub Releases API requests and how `Authorization` headers are handled during asset downloads and redirects.
- Release archive selection and SHA-256 checksum verification before extraction.
- Managed installation paths, cache keys, and `PATH` handling.
- CI and release workflows and pinned actions insofar as they can affect the above.

Out of scope:

- Vulnerabilities in `agore`, `agore-skill`, `agore-eval`, third-party plugins, or the skills they lint; report those to their respective repositories.
- Vulnerabilities in dependencies that are not reachable through the action; Dependabot and dependency review cover dependency updates continuously.
- Output produced by user-configured commands or workflows.

## Token handling

- Public release assets are downloaded from `browser_download_url` without an `Authorization` header.
- Private repository assets use the API asset URL with `Bearer <token>` and follow redirects manually without forwarding the `Authorization` header to the redirected host.
- When `github-token` is empty or whitespace, the action uses an unauthenticated GitHub client.
- The action never logs the token value.

## Response expectations

- **Acknowledgement**: within 7 days.
- **Triage and severity assessment**: within 14 days, using CVSS as a guide.
- **Fix target**: high-severity issues within 30 days; medium within 90 days; low as capacity allows. Timelines are best-effort on a pre-1.0 project and we will communicate if they slip.
- **Disclosure**: coordinated. We confirm the report, develop and test a fix, publish it on `main` and in the next tagged release, and credit the reporter in the advisory and [CHANGELOG.md](CHANGELOG.md) unless anonymity is requested. We will not publish before a fix is available, and we ask you not to publish before we do.

---

Copyright 2026 Agore. Licensed under [Apache-2.0](LICENSE).
