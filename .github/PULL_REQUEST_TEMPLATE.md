## Summary

<!-- What changed and why. Link the issue this resolves. -->

## Type of change

- [ ] Bug fix (behavior-preserving)
- [ ] New feature
- [ ] Refactor or tooling
- [ ] Documentation
- [ ] CI, release or infrastructure

## Verification

- [ ] `npm run lint` passes
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes (new behavior and bug fixes are covered by tests)
- [ ] `npm run build` was run and updated `dist/` is committed (`npm run check` passes)
- [ ] `mise x actionlint@1.7.12 -- actionlint` passes when workflows changed
- [ ] README.md and README.zh-CN.md are updated together when user-facing behavior, inputs, outputs, or examples change

## Behavior and compatibility

- [ ] Code, comments, tests, workflows, and documentation are in English (except README.zh-CN.md)
- [ ] No secrets or tokens are logged or forwarded across redirects
- [ ] Release asset downloads still verify SHA-256 checksums before extraction
- [ ] `src/` and `tests/` contain no non-ASCII characters

## Notes for reviewers

<!-- Screenshots, migration notes, follow-ups. Redact private data. -->
