# Tide Cycle Explorer

Compare the observed water level at a gauge with NOAA tide predictions, at a chosen time and
at a comparison point: by default the same moment one tidal cycle earlier, or a moment you
choose. Observed data comes from CDEC (the Delta gauges)
or from NOAA (the San Francisco Bay stations). The default site is the Mallard Island gauge
(CDEC `MAL`, RIV STAGE) paired with NOAA tide predictions for station 9415112.

The app is plain HTML and JavaScript with no build step and no dependencies. It runs from a
small local server, or as a static site on GitHub Pages.

The current version is shown at the foot of every page; what changed in each version is in
[CHANGELOG.md](CHANGELOG.md), and each version has a release on GitHub.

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

## Using the app

- **Site.** Changing the site keeps the time of interest (or "latest reading"), the
  comparison point and the plot settings: range, view, alignment, covariates, moon phase and
  lines hidden in the legend. Only the zoom resets, since each site has its own levels.
- **Time of interest.** This defaults to the most recent reading, and keeps following new
  readings every 5 minutes until you choose another time. You can set it with:
  - the date and time field;
  - **Latest reading** or **Now**;
  - **Shift time of interest to… next / prior / closest HHW, LLW, LHW or HLW**, where each
    choice shows how far that tide is from the current time (for example `LHW (+06:29)`);
  - the step buttons: ±15 min, ±1 h, or ±1 tidal cycle.

  Times in the future show predictions only, with a note that observations are not yet
  available.
- **Comparison point.** The moment the time of interest is compared with. By default it is
  found by tide-phase matching (see below). Its row sits under the time of interest, with the
  same date field and controls, so the two moments line up:
  - a date and time field;
  - shift to the next, prior or closest HHW, LLW, LHW or HLW;
  - steps of ±1 tidal cycle, ±1 h or ±15 min;
  - **Tide-phase match**, which returns to the default.

  Beside each date, a note gives the weekday and how the moment was set, for example
  "Wednesday (yesterday) · 24 h 41 min before · tide-phase match". **Preview…** opens a window
  with the same controls, the number of hours before the time of interest, and **Move by**
  any number of hours. Its preview shows the predicted tide around the point, with the tide
  around the time of interest moved back on top of it (dashed); where the curves line up, the
  point is at the same point in the tide. Click the preview to move the point there. A chosen
  point is kept as an interval before the time of interest (1 hour to 7 days), so it moves
  with the time of interest when a new reading arrives. Intervals over 26 hours read in days,
  hours and minutes ("1 d 11 h 1 min").
- **Plot.**
  - Lines: observed stage, predicted tide, the previous cycle (or the chosen interval) laid
    over the current one, predicted and observed highs and lows, and the comparison moments
    marked.
  - Click a legend entry to show or hide its line. Drag across the plot to zoom in, and
    double-click to reset.
  - **Touch screens** (phones, tablets): tap the plot to see every line's value at that time
    (in a box under the plot, or at the bottom of the screen on a phone); swipe up or down to
    scroll past the plot; drag sideways to move in time. Nothing zooms or resets by gesture,
    so use the buttons above the plot to zoom. The same applies on the Mechanisms tab.
  - The buttons above the plot fit the whole range, the current cycle, or ±6 h, or zoom out.
  - **Plot range**: a sentence with two number fields, by default "2 tidal cycles before and
    0.5 tidal cycles after the time of interest." A tidal cycle here is the mean tidal day,
    24 h 50 min. Tick the small
    **Measure from the comparison point** box under it to count from the comparison point
    instead. A time of interest or
    comparison point outside the range is named at the edge of the plot. Earlier moments at
    the same interval are marked while they fall in the range, at most one per tidal cycle.
  - **Moon phase** (a toggle beside the covariates): an icon at each new moon, first quarter,
    full moon and last quarter in a thin strip above the plot, a dashed line at its time, and
    the details on hover. Computed in the browser (Meeus, *Astronomical Algorithms*, ch. 49).
- **View.**
  - *Absolute values.*
  - *Difference: observed − predicted.*
  - *Change from the comparison point.* This also shows the part of the change that the
    astronomical tide does not explain.
- **Covariates.** The water level anomaly (see below), barometric pressure, wind, air
  temperature and Delta outflow. Each is a panel stacked under the main plot, on the same
  time axis; the anomaly's panel comes first. Its label, "Water level anomaly" or "Water
  level anomaly (alternative site)", explains on hover which is shown and why.
  Mallard Island's wind and air temperature come from CDEC `MAL`, or from NOAA Port Chicago
  when CDEC has no data; the table then says so.
- **Summary and tables.**
  - The **Summary** heading opens into bullet points. The first is the headline, for example
    "4.16 ft at Thu, Dec 10, 7:45 AM · +0.16 ft since the comparison point, yesterday at
    7:01 AM · +0.08 ft non-tidal"; the others cover the reading, the comparison point, the
    change, the water level anomaly (with which site it is from and why), pressure, wind, the
    next high tide, and how the comparison point was found. It
    starts closed, and the app remembers whether it is open.
  - Tables give the values at the time of interest, the comparison point and earlier
    moments; the covariates; the minimum and maximum of each cycle; and predicted versus
    observed high and low tides. The high and low tides table also gives observed − predicted
    in height and in minutes, and the selected covariates at each predicted tide time. In the change view, each tide is
    compared with the same tide one tidal day earlier. "gap in record" marks a tide whose
    observed peak may fall in a gap in the data.
- **Sharing.** **Copy link** reproduces the exact view. **Download plotted data (CSV)**
  saves the plotted values.
- **Status box** (lower right). It shows each download while it is running, and any problems.
  Click it to see the log.
- **Documentation tab.** Explains how each value is calculated and lists every site's
  sources. **Check this view against the source data** links to the agency pages and the raw
  data (CSV, in Pacific time) for the plotted window, next to the app's own values at the time
  of interest.

## Mechanisms tab

The **Mechanisms** tab explains observed − predicted water level at a site over a window of
3 to 30 days. It splits that anomaly into the mechanisms identified by van der Kooij (2020),
*Fysische mechanismen die de waterstand bij Van Sickle Eiland beïnvloeden* (BSc thesis,
TU Delft), and shows each one beside the observed data:

- **Coastal sea level (El Niño, Kelvin waves)**, added here, not in the report: Monterey's
  (NOAA 9413450) anomaly minus its pressure effect, as a trailing 25-hour mean. It holds what
  changes over days to months: El Niño and the coastal Kelvin waves that carry it north,
  upwelling, and sea-level rise since the 1983–2001 epoch of NOAA's predictions. On 25-hour
  means San Francisco follows Monterey with r = 0.96–0.98 and slope 1.06–1.08 (2015–16 and
  2026), so it is applied with factor 1 at San Francisco, and with the Golden Gate signal's
  factor and delay elsewhere. Without Monterey data the tab falls back to the report's model.
- **Ocean signal, short-term (Golden Gate)**: San Francisco's anomaly minus its pressure effect
  and the coastal sea level, delayed by the high-water travel time to the site (from NOAA's
  predictions; the report found 2 h 23 min to Port Chicago) and scaled: 0.89 to Port Chicago,
  × 0.98 to Mallard Island. With the coastal sea level it adds up to the report's ocean signal.
- **Air pressure**: −0.009449 m per mb from 1023.9 mb (the report's fit at San Francisco).
- **Delta outflow**: (3.42e-5·Q + 0.0081) m when CDEC DTO outflow Q exceeds 600 m³/s.
- **Unexplained**: the rest, including wind and errors in the predicted tide.

An El Niño index was considered instead of Monterey: monthly sea level at San Francisco rises
about 4 cm per °C of the Oceanic Niño Index a month earlier, but the index is monthly, misses
part of what the coastal Kelvin waves bring, and its sources (NOAA CPC and PSL) do not allow
cross-origin requests, so it would need the local server's proxy or a snapshot at deploy time.

The figure shows the water level with "predicted + mechanisms", the anomaly and each mechanism
as lines, stacked bars at each high tide, and the drivers; each panel has its own legend. The
window runs from 3 to 30 days before a **time of interest** (by default the latest reading) to
half a lunar day after it. **Shift time of interest to…** moves it to the next, prior or closest
HHW, LLW, LHW or HLW, and buttons step it by one tidal cycle or one hour. The summary starts with
the split at the time of interest. A table gives every high tide's
split, and for Mallard Island its margin to the level at which Van Sickle Island flooded in
2017 and 2019: 2.39 m (7.84 ft) NAVD88. **Coefficients** switches between the report's values
and a least-squares **fit to this window**. The fit uses 25-hour averages, so variation at tidal
periods does not swamp it.
Where the report did not calibrate a site, the tab says so. The Documentation tab has the details.

The model is in `js/mechanisms.js` (no DOM), the page in `js/mechpage.js` and the figure in
`js/mechplot.js`. The site and time zone are shared with the Explorer. The tab's own state is
in the link's hash: `#mechanisms?t=2019-02-17T08:00Z&days=14&coef=fit&flood=7.9`. Every part
is optional: `t` is the time of interest in UTC, or left out for the latest reading (`end`, from
older links, is read as `t`); `days` is 3, 7, 14 or 30; `flood` is in feet, or `none`.

## Forecasting tab

The **Forecasting** tab (`#forecast`) brings three independent views of the coming days
together, for Van Sickle Island (the Mallard Island gauge) only for now. Each has a coloured
status: Low, Elevated or High. These are rules of thumb, not official warnings.

- **Water level**: the NWS California Nevada River Forecast Center (CNRFC) forecast for the
  Mallard Island gauge (NWPS `MLIC1`, about 5 days, NAVD88) against NOAA's predicted tide and
  the 7.84 ft flooding level. It lists each predicted high water with the forecast's non-tidal part.
- **Pacific lows**: GFS and ECMWF sea-level pressure from Open-Meteo on a 5° grid over the
  North Pacific (30–60° N, 175–120° W) for 7 days. The app finds the lows and, for each day,
  the most significant one: how deep it is (960 mb or deeper is the most serious), how far it
  is, and whether high pressure (1020 mb or more) lies between it and California. It also shows
  San Francisco's forecast pressure with its effect on the water level, NWS alerts, and the key
  messages of the Sacramento and Bay Area forecast discussions. Links lead to the Ocean
  Prediction Center charts, CW3E atmospheric-river forecasts and CNRFC/WPC rain forecasts.
- **Reservoirs and rivers**: storage, flood-control space and release of nine major reservoirs
  (CDEC), with a travel time to the Delta, each one's share of the net Delta outflow (CDEC `DTO`)
  and of its effect on the water level, and an **unexplained** row for the rest (uncontrolled
  rivers, bypasses and runoff, minus exports and diversions). An outlook carries Delta outflow
  forward with the change in CNRFC's flow forecasts at Freeport and Vernalis, through the
  Mechanisms tab's outflow relation.

The Documentation tab describes every rule, the reservoirs, gauges and travel times. The logic
is in `js/forecast.js` (no DOM, unit-tested) and the page in `js/forecastpage.js`. NWPS,
Open-Meteo and api.weather.gov allow cross-origin requests, so only the CDEC reservoir series go
through the proxy or the Pages snapshot. Pressure forecasts: Weather data by
[Open-Meteo.com](https://open-meteo.com/) ([CC BY 4.0](https://open-meteo.com/en/licence)).

## How the comparison point is found

A tidal cycle is not a fixed length. It averages about 24 h 50 min, but varies from roughly
23 to 26 hours as the daily inequality between the two tides changes. By default the
comparison point is found by **tide-phase matching**. Find where the time of interest falls
between the predicted high and low tides around it (for example, 7% of the way from LLW to
LHW). Then take the same fraction between the matching tides one tidal day earlier. The
result follows that station's predicted tide on that day.

A comparison point you choose is a fixed interval before the time of interest. Earlier
moments in the plot and tables are further multiples of it. The last bullet of the summary
explains how the comparison point was placed, and where it and the time of interest fall
between the predicted highs and lows.

## Datums and alignment

CDEC stage at the Delta gauges is in feet relative to NAVD88. NOAA publishes predictions
relative to MLLW, except at Martinez-Amorco, where NAVD88 is available. At the bay sites,
observed water level and predictions both come from the same NOAA station in MLLW.
**Align predictions** offers:

- **Match observed mean (plotted range)** (default at the Delta sites). Shift the predictions
  by the average of observed minus predicted over the plotted range, up to the time of
  interest. This absorbs both the datum difference and the average effect of river flow and
  weather.
- **Match at the comparison point**. Shift the predictions so they agree with the observed
  reading at the comparison point. Observed − predicted at the time of interest is then the
  non-tidal change since the comparison point.
- **Datum conversion** (default at the bay sites, where it is zero, so values match NOAA's
  pages). Apply a fixed offset where one is known or estimated. For Mallard Island it is
  +1.34 ft, estimated from Port Chicago datums, because NOAA 9415112 has no published NAVD88
  value.
- **None (as published)** or **Custom offset**.

The offset is one number for the whole plot. It moves every prediction up or down by the same
amount, so it cancels in every change, including the non-tidal change. Nothing else is
shifted up or down: the observed readings, including those at the time of interest and the
comparison point, are never adjusted. The dotted "previous cycle" lines are moved in time
only, forward by the comparison interval. The Documentation tab has this as a table.

## Water level anomaly

Observed minus predicted water level, in feet: the part of the water level the astronomical
tide does not explain. One toggle, **Water level anomaly**, shows one of two series:

- **Water level anomaly**, at the site itself, whenever the site has observed data in the
  plotted range. It uses the datum conversion, not the plotted mean, so it keeps its level.
  At the bay sites the conversion is zero. NOAA no longer records water level at Mallard
  Island (9415112), so there the anomaly is CDEC `MAL` minus the NOAA prediction plus the
  estimated +1.34 ft; its level carries that estimate's uncertainty, but its change over a
  cycle does not. Where no conversion is known, it is relative to the plotted range. Its
  change since the comparison point equals the summary's change "not explained by the
  astronomical tide".
- **Water level anomaly (alternative site)**, only when the site has none of its own for the
  plotted range: a site with predictions only, or no observed data for the period (for
  example CDEC data this page cannot read). It is NOAA observed minus NOAA predicted at
  another station: Port Chicago (9415144) for the Delta sites and custom sites, San Francisco
  (9414290) for the other bay sites. San Francisco has no alternative site. Both series come
  from NOAA in the same datum, so the difference is exact, but it shows conditions across the
  area rather than at the site, and it is drawn in its own colour.

Hovering over the label in the anomaly panel says which one is shown and why; the summary,
the covariates table and the notes say the same.

## Time zones

NOAA data is requested in UTC. CDEC timestamps are Pacific clock time (PST or PDT, depending
on the date), and the app converts them. Times can be shown in Pacific time, PST all year, or
UTC. Across a daylight-saving change, "earlier in the day" compares clock times, and the
summary mentions the clock change.

## Sites

| Site | Observed | NOAA predictions |
|------|----------|------------------|
| Mallard Island | CDEC MAL (NAVD88) | 9415112 Mallard Island Ferry Wharf |
| Antioch | CDEC ANH (NAVD88) | 9415064 Antioch |
| Martinez | CDEC MRZ (NAVD88) | 9415102 Martinez-Amorco Pier (NAVD88) |
| Rio Vista | CDEC RVB (NAVD88) | 9415316 Rio Vista |
| Collinsville | CDEC CSE (NAVD88) | 9415176 Collinsville (highs and lows only; the curve between them is interpolated) |
| San Francisco | NOAA 9414290 (MLLW) | 9414290 San Francisco |
| Richmond | NOAA 9414863 (MLLW) | 9414863 Richmond |
| Alameda | NOAA 9414750 (MLLW) | 9414750 Alameda |
| Redwood City | NOAA 9414523 (MLLW) | 9414523 Redwood City |

Each bay site takes pressure, wind and air temperature from its own station. The Delta sites
use Port Chicago (9415144), except that Martinez takes pressure and wind from its own
station, and Mallard Island takes wind and air temperature from CDEC `MAL`.

There are two ways to add a site:

- In the app, choose **Site → Add a custom site…**. Enter a NOAA prediction station and
  choose the observed data: NOAA water level at that station (the default), a CDEC sensor, or
  none (predictions only). No CDEC station is needed. The site is saved in your browser only.
- Add an entry to `SITES` in `js/config.js`. The site is then available to everyone. CDEC
  series it uses are included in the GitHub Pages snapshot.

## Link parameters

| Parameter | Values |
|-----------|--------|
| `site` | `MAL`, `ANH`, `MRZ`, `RVB`, `CSE`, `9414290`, `9414863`, `9414750`, `9414523`, or a custom site's id (`X-…`) |
| `t` | `latest`, or an ISO time such as `2026-11-01T20:00Z` |
| `range` | tidal cycles before (0.25–14) and after (0–7), such as `range=3,1`; the default is `2,0.5`. Older links with `cycles=` (cycles before) and `after=` (hours after) still work. |
| `rel` | `cmp` to measure the plot range from the comparison point |
| `cmp` | a chosen comparison point, as hours:minutes before the time of interest (`cmp=30:00`); leave it out for tide-phase matching. Older links with `method=fixed&fixed=24:30` still work. |
| `view` | `abs`, `diff`, `change` |
| `align` | `auto`, `cmp` (match at the comparison point), `datum`, `none`, `custom` (with `offset=2.1`) |
| `tz` | `pacific`, `pst`, `utc` |
| `cov` | comma-separated: `anomaly,pressure,wind,airtemp,outflow`. `anomaly` is the water level anomaly (the site's own, or the alternative site's when the site has none); older links with `surge` show it too. |
| `moon` | `1` to show the moon phases |

Add `#docs` to a link to open the Documentation tab for that view, or `#mechanisms` (with
the options under [Mechanisms tab](#mechanisms-tab)) to open the Mechanisms tab.

## Data sources

- [CDEC](https://cdec.water.ca.gov), California Department of Water Resources. The data is
  provisional.
- [NOAA CO-OPS](https://tidesandcurrents.noaa.gov): tide predictions, plus water level,
  barometric pressure, wind and air temperature observations.
- Forecasting tab: [NWS water prediction service](https://water.noaa.gov) (CNRFC river and
  water level forecasts), [Open-Meteo](https://open-meteo.com) (GFS and ECMWF pressure, CC BY 4.0)
  and [api.weather.gov](https://www.weather.gov/documentation/services-web-api) (alerts and
  forecast discussions).

Tide predictions describe the astronomical tide only. River flow, wind and air pressure all
move the actual water level away from them, which is what the comparison shows.

## Development

```sh
node --test 'tests/*.test.mjs'     # or: npm test
```

### Versions and releases

The project uses [semantic versioning](https://semver.org/): MAJOR.MINOR.PATCH, where a
patch fixes something, a minor version adds features, and a major version breaks old links,
saved custom sites or settings (or changes results enough to change conclusions).

While working, note each change under **[Unreleased]** in `CHANGELOG.md`. To release:

1. In `CHANGELOG.md`, rename **[Unreleased]** to the new version and date
   (`## [1.3.0] - 2026-12-20`), add an empty **[Unreleased]** above it, and add the
   version's compare link at the bottom.
2. Set the same version in `package.json` and in `js/version.js` (`VERSION` and
   `RELEASE_DATE`). The unit tests fail if the three disagree.
3. Commit and push to `main` (directly or through a pull request). After the deployment,
   the workflow tags the commit `v1.3.0` and publishes a GitHub Release with the version's
   changelog notes. Pushes that don't change the version release nothing.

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
| `js/mechpage.js`, `js/mechplot.js` | the Mechanisms tab and its figure |
| `js/time.js`, `js/status.js` | time-zone helpers, status box |
| `js/touch.js` | touch screens: tap for values, swipe to scroll, drag to pan |
| `js/version.js`, `CHANGELOG.md` | the version number and the changes in each version |
| `server.mjs`, `serve.py` | local server with the CDEC proxy (Node or Python) |
| `scripts/build-pages.mjs` | static build with the CDEC snapshot |
| `proxy/cloudflare-worker.js` | optional CORS proxy for live CDEC data |
| `proxy/refresh-worker.js` | optional Worker that starts the Pages workflow every 30 minutes |
| `scripts/release-notes.mjs` | a version's changelog notes, for its GitHub Release |
| `tests/` | unit tests |

Plotly (`plotly-basic` 2.35.2) loads from a CDN, with a second CDN as a fallback.
