# Notes on Inspektor

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [raucao/inspektor](https://gitea.kosmos.org/raucao/inspektor)
- **Live site:** <https://inspektor.pondersource.com>, published on every push
  to `master` (`.github/workflows/pages.yml`)

## Checks

Use Node.js 22 and `npm ci`.

- `npm test`
- `npm run build-prod`
- `node --test acceptance/atomic-view.test.cjs` for the Atomic version
