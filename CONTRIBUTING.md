# Contributing

Thanks for helping out. Bug reports from real printers are the most useful thing you can send. Each model and firmware version behaves a little differently, and nobody owns all of them.

## Setup

You need Node.js 22.18 or newer and pnpm (`corepack enable` gets you the right version). The published package runs on Node 20, but the build tooling needs 22.18.

```sh
git clone https://github.com/AndrewLemons/bambu-js.git
cd bambu-js
pnpm install
```

`pnpm install` also installs two git hooks. One formats staged code with Biome, and the other checks your commit message.

## Everyday commands

| Command                 | What it does                                          |
| ----------------------- | ----------------------------------------------------- |
| `pnpm test`             | Runs the test suite once                              |
| `pnpm test:watch`       | Re-runs tests as you edit                             |
| `pnpm lint:fix`         | Formats and lints with Biome, fixing what it can      |
| `pnpm typecheck`        | Type-checks `src`, `test`, `scripts`, and `examples`  |
| `pnpm build`            | Builds ESM and CommonJS output into `dist/`           |
| `pnpm verify`           | Everything CI runs, in one go                         |
| `pnpm run docs`         | Builds the API reference into `docs-site/`            |
| `pnpm hms:update`       | Refreshes the HMS message catalog from Bambu Lab      |
| `pnpm filaments:update` | Refreshes filament and color names from ha-bambulab   |

The tests don't need a printer. `test/support/fake-printer.ts` starts an MQTT broker, an FTPS server, and a camera stream on localhost that answer the way a printer does. If you find something the fake gets wrong, fix the fake too.

To try your change against a real printer, the scripts in `examples/` read connection details from environment variables:

```sh
BAMBU_HOST=192.168.1.50 BAMBU_SERIAL=01P00A000000000 BAMBU_ACCESS_CODE=12345678 \
  pnpm tsx examples/status.ts
```

## Project layout

```
src/
  printer.ts        BambuPrinter: MQTT session, state, high-level methods
  commands.ts       Pure payload builders for every command
  models.ts         Per-model facts (camera type, URL scheme, quirks)
  files.ts          FTPS client
  camera/           Port-6000 JPEG stream and RTSP-through-ffmpeg
  discovery.ts      SSDP listener
  state/            Raw report types, merging, and the normalized status
  project/          Reads sliced 3MF files
  hms/              HMS helpers and the generated message catalog
  filaments/        Filament and color names, also generated
test/               Vitest suites and the fake printer
examples/           Runnable scripts
docs/               Guides, also published with the API reference
```

## Adding a printer model

1. Add an entry to `MODELS` in `src/models.ts`. The `codes` are what the printer announces over SSDP (`DevModel.bambu.com`) and what Bambu Studio writes into 3MF files.
2. If the model reports state in a new shape, extend `src/state/report.ts` and teach `parseStatus` in `src/state/` to read it. Save the report in `test/fixtures/` and test it in `test/fixtures.test.ts`.
3. Update the model table in `README.md`.

Please attach a real `pushall` report to the PR. Log the `report` event, or subscribe to `device/<serial>/report` with any MQTT client, then remove the serial number and anything else personal.

## Commits and pull requests

The project uses [Conventional Commits](https://www.conventionalcommits.org/). Pull requests are squash-merged, so the PR title becomes the commit message, and a check makes sure it follows the format.

- `feat: ...` adds something users can see, and triggers a minor release.
- `fix: ...` fixes a bug, and triggers a patch release.
- `feat!: ...`, or a `BREAKING CHANGE:` footer, triggers a major release.
- `docs`, `test`, `refactor`, `build`, `ci`, and `chore` don't trigger a release.

## Releases

[release-please](https://github.com/googleapis/release-please) handles releases. Every push to `main` updates an open release pull request with the next version number and changelog. Merging that PR tags the release, creates a GitHub release, publishes to npm with provenance, and deploys the docs.

Don't edit the version in `package.json` or `CHANGELOG.md` by hand.

### One-time repository setup

These settings live on GitHub and npm rather than in the repo:

- **npm.** On npmjs.com, add a trusted publisher for GitHub Actions to the package: repository `AndrewLemons/bambu-js`, workflow `release.yml`, environment `npm`. No npm token is stored in GitHub.
- **Environments.** The `npm` environment allows deployments from `main` and needs a maintainer's approval. The `github-pages` environment allows tags matching `v*`, because the release workflow starts the docs deploy on the release tag.
- **Actions.** Settings › Actions › General has "Allow GitHub Actions to create and approve pull requests" ticked, so release-please and the weekly HMS update can open PRs.
- **Pages.** The source is "GitHub Actions".
- **Merging.** Squash merging only, with the PR title as the default commit message.
