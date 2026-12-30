# Contributing to DragonBot

We welcome all contributions — bug reports, feature requests, design suggestions, and pull requests. Thank you for helping improve DragonBot!

## Getting Started

Follow the [setup steps in the README](README.md#setup), cloning your fork instead of this repository. Use your own Discord application and database.

The rules every change follows, with the architecture, commands and style, are in [AGENTS.md](AGENTS.md). They apply to people as well as coding agents. Longer explanations are in [docs/](docs/).

## Bug Reports

[Open an issue](https://github.com/dotKevinWong/DragonBot/issues/new) with:

- Steps to reproduce the bug
- Expected behavior
- Actual behavior
- Screenshots (if applicable)

## Feature Requests

[Open an issue](https://github.com/dotKevinWong/DragonBot/issues/new) with:

- The feature you'd like to see
- Why it would be useful
- How you imagine it working

## Pull Requests

1. Create a branch from `main`
2. Make your changes following the code style above
3. Run `pnpm typecheck`, `pnpm lint` and `pnpm test` to verify; CI runs them again on the pull request
4. Submit a PR with a clear description of what changed and why

### PR Checklist

- [ ] Code follows the project's layered architecture
- [ ] TypeScript strict mode — no `any` types
- [ ] `pnpm typecheck` passes
- [ ] `pnpm lint` passes
- [ ] `pnpm test` passes (if applicable)
- [ ] New features include appropriate error handling with `AppError`
- [ ] Sensitive replies use `ephemeral: true`
- [ ] No hardcoded guild/channel/role IDs

## Security Vulnerabilities

See [SECURITY.md](SECURITY.md) for reporting security issues. **Do not open public issues for vulnerabilities.**
