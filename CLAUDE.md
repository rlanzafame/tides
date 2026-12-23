# Tide Cycle Explorer: notes for Claude

The README is the full reference (running, publishing, release steps, file table). Read the
section you need there instead of the whole codebase. This file adds only what an agent needs.

## The app

Plain HTML/JS, no build step, no dependencies (Plotly from a CDN). Tabs: **Home** (`js/homepage.js`, start page), **Explorer**
(`js/main.js`), **Mechanisms** (`js/mechpage.js`, `js/mechplot.js`), **Forecasting**
(`js/forecastpage.js`), **Documentation** (`#docs`, in `index.html` + `js/docs.js`),
Settings. Calculations live in page-free modules (`tides.js`, `analysis.js`,
`mechanisms.js`, `forecast.js`, …) with unit tests in `tests/`. Styles: `css/app.css`.

`main.js`, `forecastpage.js` and `mechpage.js` are large: grep for the function you need and
read that part only. Split a file only when you are already changing that area.

## Commands (conda env `tides`, see memory on allowlisted forms)

- Tests: `C:\code\miniforge\envs\tides\node.exe --test "tests/*.test.mjs"` (Node 22+).
- Local server: `server.mjs --port 8093` (8080 may be taken by another session); stop it after.
- Static build: `scripts/build-pages.mjs [--no-data]` → `_site/`.
- Start commands with the absolute env binary path; no `VAR=x` prefixes, no `cd … &&` chains.

## Branches, previews, releases

- New features always start from `dev`, never `main`. Worktree agents are created from `main`,
  so every agent prompt must say: first run `git reset --hard dev` in the worktree, then work.
  Check the branch base (`git merge-base`) before merging an agent branch.
- Work on `dev`; pushing it publishes `https://rlanzafame.github.io/tides/dev/` (the user
  checks there on phone and desktop). `main` changes only by PR from `dev` (merge commit).
- With each change: a line under **[Unreleased]** in `CHANGELOG.md`, and update the
  Documentation tab if users see the change.
- Release steps: README → "Versions and releases". Version must match in `CHANGELOG.md`,
  `package.json` and `js/version.js` (tests check it).
- No `gh` CLI here: use the GitHub API (see memory `dev-preview-branch`).

## Checking pages

- No browser tools: headless Edge from PowerShell, or a CDP script (memory
  `headless-edge-ui-checks`).
- Screenshot at screen size, not full page: phone 390×844, desktop 1400×900. Full-length only
  for a final review. Crop to the part that changed when possible.
- Phone layout: follow the `map-dashboard-ui` skill (700 px breakpoint, `minmax(0,1fr)`
  columns, folding boxes). `js/touch.js` already handles taps, swipes and pans on plots.

## Data traps

- CDEC has no CORS: local server proxy, CORS proxy, or the Pages snapshot (45 days).
- CNRFC fails TLS from this machine; NWPS, Open-Meteo, NWS and NOAA have CORS.
- For new NOAA stations or sources, probe first with the `marine-data-probe` skill.

## Working style

- Session routine: `/go <time> [review|noreview]`; items live in `INBOX.md`.
- `feedback.md` is the user's scratch space. Don't open, act on, or ask about new text in it
  until the user says to process it; leave it out of commits until then. Processing = capture
  every point into `INBOX.md` as numbered items, then clear the file back to its header
  (older feedback stays in git history).
- One topic per chat. The user likes multiple-choice question cards.
