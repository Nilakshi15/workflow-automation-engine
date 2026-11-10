# Contributing

Branches: `main` is stable, `dev` is the integration branch, and each feature gets its own branch.
The full workflow, with exact commands, is in [`docs/TEAM_PLAN.md`](docs/TEAM_PLAN.md#9-github-collaboration-workflow).

1. Pull the latest `dev` before starting: `git checkout dev && git pull origin dev`.
2. Create a focused branch: `feat/<area>-<short-name>` (for example `feat/api-publish-versions`).
3. Make small commits as work progresses; the project brief expects a daily commit history.
4. Before pushing, run `npm run build`, `npm test`, and `npm run check`.
5. Open a pull request into `dev` with a short summary, screenshots for UI work, and verification notes.
6. Request one teammate review and resolve comments before merging.
7. Never commit `.env`, credentials, customer data, or generated build artifacts.

Use conventional commit prefixes: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.
