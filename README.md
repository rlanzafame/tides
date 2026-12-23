# Tide Cycle Explorer

Compare the observed water level at a gauge in the Sacramento–San Joaquin Delta or San
Francisco Bay with NOAA's tide predictions, see what makes them differ, and look ahead for
Van Sickle Island:

- **Home** (the start page, made for a phone): the water level at Mallard Island and the air
  pressure at Travis Air Force Base, 1 day back and 2 ahead, with the values at the time of
  interest, what contributes most to the anomaly, and the three forecast boxes.
- **Explorer**: the water level at a time of interest against a comparison point (by default
  the same moment one tidal cycle earlier), and how much of the change the tide explains.
- **Mechanisms**: observed − predicted split into the coastal sea level, the ocean signal
  through the Golden Gate, air pressure and Delta outflow, after van der Kooij (2020).
- **Forecasting**: the coming days at Van Sickle Island (the Mallard Island gauge), from
  CNRFC's forecast, lows over the North Pacific and reservoir releases.

Published at <https://rlanzafame.github.io/tides/>, with a preview of the `dev` branch at
<https://rlanzafame.github.io/tides/dev/>.

**The goal** is to repeat this hand-made reading for every point and time, then explain it
with the mechanisms (worked through, step by step, in
[notes/target-workflow.md](notes/target-workflow.md)):

> The tide bottomed out at around 5:40 this morning, so we are on the rising tide. At 7:00
> the water level was around 4.21 ft. At the same moment in the tidal cycle yesterday, around
> 6:30, it was 4.92 ft: 0.71 ft higher than today at the same point in the cycle. So today is
> not going to be as bad as yesterday compared to the tide book. *(Mallard Island, Tue 22 Dec 2026)*

**How to use it, and how every value is calculated, is in the app's Documentation tab**
(`#docs`). This README covers running, publishing and developing the app.

The app is plain HTML and JavaScript with no build step and no dependencies (Plotly loads from
a CDN). It runs from a small local server, or as a static site on GitHub Pages. The version is
at the foot of every page; [CHANGELOG.md](CHANGELOG.md) lists what changed in each one.

## Run it locally

You need Node.js 18 or newer, or Python 3.8 or newer. There is nothing to install.

```sh
node server.mjs        # or: python serve.py
```

Then open <http://127.0.0.1:8080>. Use `--port 8090` to pick another port, or
`--host 0.0.0.0` to allow other devices on your network. The `PORT` and `HOST` environment
variables also work.

**Why a server?** CDEC does not send CORS headers, so browsers block other websites from
reading its data. The local server serves the app and forwards CDEC data requests for it
(`/api/cdec/…`, cached for 60 s). If you open `index.html` straight from disk, only the NOAA
data loads. Sites whose observed data comes from NOAA need no CDEC data at all.

## Publish on GitHub Pages

1. Create a repository on GitHub (public, unless your plan includes Pages for private
   repositories) and push this one to its `main` branch.
2. In the repository, open **Settings → Pages → Build and deployment**, and set
   **Source** to **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` does the rest. The site is then at
   `https://<user>.github.io/<repository>/`. The workflow runs:
   - on pull requests to `main`: the unit tests and a full build, without deploying. The
     built site is kept with the run for 7 days, under **Artifacts**.
   - on pushes to `main`, twice an hour, and on demand (**Actions → Deploy to GitHub Pages →
     Run workflow**): the unit tests, the build with a fresh CDEC snapshot
     (`scripts/build-pages.mjs`), and the deployment.

   **Re-run all jobs** on a deployment run downloads the CDEC snapshot again and deploys
   it, so it also refreshes the data. Re-running only the Deploy job republishes the snapshot
   that run already has.

### Development preview

The `dev` branch is published with the site at `https://<user>.github.io/<repository>/dev/`,
to try work in progress on other devices before it reaches `main`. Its tab title starts with
"DEV", search engines are asked not to index it, and `dev/build.txt` shows the commit online.

GitHub Pages serves one site per repository, so every deployment from `main` also builds
`dev` into `dev/`. A push to `dev` runs its unit tests and then starts a deployment from
`main` (as **Run workflow** does), which is what the `github-pages` environment allows by
default. Both sites are on the same origin, so they share browser storage: settings and
cached downloads carry over between them.

### When something fails

A failing run does not take down what is online:

- `main` fails its tests or build: nothing is deployed, and Pages keeps serving the last
  deployment, including `dev/`.
- `dev` fails its tests, build or checkout: `main` still deploys, and `dev/` stays as it last
  built. Each good `dev` build is kept as the workflow artifact `dev-site` (14 days); a
  failing run deploys the newest one again, with a warning on the run, and keeps it again so
  it does not expire. Its CDEC snapshot is as old as that build.
- CDEC does not deliver a series: that series is kept from the site as deployed
  (`build-pages.mjs --previous <site URL>`), if it is at most 45 days old, with a warning on
  the run. The app's **About the data** and Settings say from when it is.

On GitHub Pages, NOAA data still loads live in the browser, so the bay sites are fully live.
CDEC data comes from a snapshot of the last 45 days, which the workflow saves with each
deployment. The newest readings are therefore usually 30 to 60 minutes old. The app says
which source it is using in **About the data**. If CDEC data is missing, everything else
still works: predictions, the cycle analysis and the NOAA covariates are shown, and the
summary says what is missing.

For live CDEC data on the static site, deploy the small proxy in
`proxy/cloudflare-worker.js` (a free Cloudflare account is enough; setup steps are at the top
of the file). Then paste its URL into **Settings → CORS proxy URL template**. To make the
proxy the default for every visitor, set `CDEC_PROXY_TEMPLATE` in `js/config.js` instead.

Things to know about the schedule:

- GitHub runs schedules on a best-effort basis: runs are often late or skipped, sometimes
  for hours, especially in a new or quiet repository. For a dependable refresh, set up the
  Worker below.
- GitHub pauses scheduled runs in a repository with no activity for 60 days. Re-enable the
  workflow on the Actions tab.
- Actions minutes are free for public repositories.

### Dependable refresh

`proxy/refresh-worker.js` is a small Cloudflare Worker (a free account is enough) with its
own timer. Every 30 minutes it starts the workflow through GitHub's API, as **Run workflow**
does, which GitHub does not skip. The workflow's own schedule stays as a fallback.

1. GitHub → your profile → **Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**. Repository access: **Only select
   repositories** → this one. Repository permissions → **Actions: Read and write**. Choose
   an expiry date, and note it: renew the token before then.
2. Cloudflare dashboard → **Workers & Pages → Create → Hello World** Worker → **Edit code**
   → paste `proxy/refresh-worker.js` → **Deploy**.
3. The Worker's **Settings → Variables and Secrets**: add `GITHUB_REPO` (text,
   `owner/repository`) and `GITHUB_TOKEN` (secret, the token from step 1).
4. The Worker's **Settings → Trigger events → Add → Cron Triggers**: `*/30 * * * *`.

Within half an hour, runs with the event `workflow_dispatch` appear on the Actions tab. If
they don't, the Worker's **Logs** show GitHub's answer (a 401 or 403 means the token or its
permission is wrong).

To build locally, run `node scripts/build-pages.mjs` (add `--no-data` to skip the snapshot, or
`--previous https://<user>.github.io/<repository>/` to keep series CDEC does not deliver from
the published site).
Then serve `_site/` with any static server, for example `python -m http.server -d _site`.

## Data sources

- [CDEC](https://cdec.water.ca.gov), California Department of Water Resources (provisional
  data).
- [NOAA CO-OPS](https://tidesandcurrents.noaa.gov): tide predictions, water level, pressure,
  wind and air temperature.
- Forecasting tab: the [NWS water prediction service](https://water.noaa.gov) (CNRFC
  forecasts), [Open-Meteo](https://open-meteo.com) (GFS and ECMWF pressure; weather data by
  Open-Meteo.com, [CC BY 4.0](https://open-meteo.com/en/licence), credited on the tab) and
  [api.weather.gov](https://www.weather.gov/documentation/services-web-api).

NOAA, NWPS, Open-Meteo and api.weather.gov allow cross-origin requests, so the browser reads
them directly. CDEC does not: it goes through the local server's proxy, a CORS proxy, or the
snapshot published with the site.

## Development

The tests need Node.js 22 or newer (the workflow uses 24):

```sh
node --test 'tests/*.test.mjs'     # or: npm test
```

The calculations are in modules without page code, so they can be tested: `js/tides.js`,
`js/analysis.js`, `js/mechanisms.js`, `js/forecast.js` and others. User-facing explanations
go in the Documentation tab (in `index.html`), not here.

Feedback: write it in `feedback.md`; it is processed into `INBOX.md` and then cleared.

### Branches

- **`dev`**: work in progress. Push it to see it at `/dev/` on the published site (see
  [Development preview](#development-preview)). Note each change under **[Unreleased]** in
  `CHANGELOG.md` as you go, and update the Documentation tab with it.
- **`main`**: what is published. It changes through pull requests from `dev`, and for an
  urgent fix (to the app or to the workflow) by a commit straight to `main`.
- After a commit to `main`, merge `main` into `dev` (`git switch dev && git merge main`), so
  that the preview gets the fix too: `/dev/` is built from `dev`'s own files.

### Versions and releases

The project uses [semantic versioning](https://semver.org/): MAJOR.MINOR.PATCH. A patch fixes
something, a minor version adds features, and a major version breaks old links, saved custom
sites or settings (or changes results enough to change conclusions).

To release from `dev`:

1. Bring `dev` up to date with `main`: `git switch dev && git merge main`.
2. In `CHANGELOG.md`, rename **[Unreleased]** to the new version and today's date
   (`## [1.3.0] - 2026-12-20`), add an empty **[Unreleased]** above it, and update the
   compare links at the bottom: **[Unreleased]** from the new tag, and one for the new version.
3. Set the same version in `package.json` and in `js/version.js` (`VERSION` and
   `RELEASE_DATE`). The unit tests fail if these and the changelog disagree.
4. In the Documentation tab (`index.html`, **Version and changes**), replace **New in this
   version** with the new version's highlights and add the previous version to **Earlier
   versions**.
5. Run the tests, commit, push `dev`, and check the preview.
6. Open a pull request from `dev` to `main`. The workflow tests and builds it, without
   deploying. Merge it with **Create a merge commit** (not squash or rebase), so `dev` and
   `main` keep a shared history and later merges stay clean.
7. After the merge, the workflow deploys `main`, tags the merge commit `v1.3.0` and publishes
   a GitHub Release with the version's changelog notes. Pushes to `main` that don't change
   the version release nothing.
8. `git switch dev && git merge main` (a fast-forward) to carry on.

If the date in the changelog has passed by the time the pull request is merged, the release
still goes out; correct the date in a later release if it matters.

| Path | Contents |
|------|----------|
| `index.html`, `css/app.css` | page and styles |
| `js/main.js` | controls, state, rendering |
| `js/config.js` | sites, covariates, defaults |
| `js/data/` | CDEC and NOAA fetching and caching |
| `js/tides.js` | high and low tides, tide-phase matching |
| `js/analysis.js`, `js/statement.js` | comparisons and the plain-language summary |
| `js/plot.js`, `js/tables.js` | figure (Plotly) and tables |
| `js/compare.js` | the comparison point window and its preview |
| `js/docs.js`, `js/links.js` | Documentation tab and the agency links it uses |
| `js/moon.js` | times of the moon's phases (Meeus, ch. 49) |
| `js/mechanisms.js` | the split of observed − predicted into mechanisms, and the fit |
| `js/home.js`, `js/homepage.js` | the Home tab's calculations, and the tab |
| `js/mechpage.js`, `js/mechplot.js` | the Mechanisms tab and its figure |
| `js/forecast.js`, `js/forecastpage.js` | the Forecasting tab's calculations, and the tab |
| `js/fcquality.js`, `js/fcqualitypage.js` | the Forecast quality box: CNRFC bulletins against observations, and the box |
| `js/time.js`, `js/status.js` | time-zone helpers, the data status dot |
| `js/touch.js` | touch screens: tap for values, swipe to scroll, drag to pan |
| `js/version.js`, `CHANGELOG.md` | the version number and the changes in each version |
| `server.mjs`, `serve.py` | local server with the CDEC proxy (Node or Python) |
| `scripts/build-pages.mjs` | static build with the CDEC snapshot |
| `proxy/cloudflare-worker.js` | optional CORS proxy for live CDEC data |
| `proxy/refresh-worker.js` | optional Worker that starts the Pages workflow every 30 minutes |
| `scripts/release-notes.mjs` | a version's changelog notes, for its GitHub Release |
| `tests/` | unit tests |
| `.github/workflows/pages.yml` | tests, build, deployment (with `dev/`) and releases |
| `notes/` | working notes, such as the review of Lawniczak (2020) |

Plotly (`plotly-basic` 2.35.2) loads from a CDN, with a second CDN as a fallback.

To add a site for everyone, add an entry to `SITES` in `js/config.js`; the CDEC series it uses
are then included in the Pages snapshot. (Visitors can add their own sites in the app:
Site → Add a custom site….)
