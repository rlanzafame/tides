# Changelog

All notable changes to Tide Cycle Explorer are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html):

- **major** (2.0.0): links, saved custom sites or settings from earlier versions stop working,
  or a value is calculated differently enough to change conclusions;
- **minor** (1.3.0): new features, sites or data, with everything earlier still working;
- **patch** (1.2.1): fixes and wording that change no feature.

How to release: see [README → Versions and releases](README.md#versions-and-releases).

## [Unreleased]

## [2.2.0] - 2026-12-25

### Added

- Focused View: a small Share button next to ✕ shares the short `…/focus` link (the phone's
  share sheet, or copied to the clipboard on a computer).

### Changed

- Focused View Overview: now lists the highest tide today (river forecast center, tide book,
  difference) and yesterday (actual high, tide book, the forecast, difference) in a 24-hour
  clock, and when the data was last updated. The forecasts come from CNRFC bulletins. The
  former text moved to a new second page, "What You See" (eight views now), which lists what
  the app is showing: data at Mallard Island, the last update, and the tidal cycles compared
  (tap the number to change it).

## [2.1.0] - 2026-12-23

- Focused View Overview: no time and covariate buttons at the top (both are links in the text),
  and the text scrolls if it does not fit.
- Focused View: the Compare Highs view is now called Compare Anomaly; its text says which
  averaging (1 h, 3 h, 25 h) the values use, when averaging is on.
- Home plot, Compare Cycles: the tide only @ t−Δt line is dotted like the other t−Δt lines;
  dash-dot only within the forecast zone.
- Forecast quality box: any date range since 2015; observed readings older than 40 days come
  from the tides-forecast-archive repository (`js/data/archive.js`), so the published site is
  no longer limited to the 45-day snapshot.
- Focused View ◀ ▶ cycle arrows show at their intended large size; Home readout time line no
  longer ends with a stray "·".
- Focused View Overview reworked (the "cycles before" bullet shows that earlier time): "Hey old man," is gone; it says which tidal cycle the
  reading is compared with ("the previous tidal cycle" or "N cycles ago", tap for ◀ ▶, shared
  with Home's Δt) and "The plot is currently showing X data."; the reading is now five aligned
  bullets on a 24-hour clock (last high/low tide, last observed level, vs tide book, the same
  point N cycles before, vs tide book); one type size across the view.
- Focused View: new Compare Highs view after High Tides (anomaly at the surrounding high
  tides now, N cycles before, and Δ); Anomaly moved before Forecast. Day popup button
  "Choose this day"; covariate popup "Choose Covariate".
- Fix: Focused View Overview no longer says "there is no reading" while the water levels are
  still loading; it waits (loading earlier data for the comparison) or shows a tap-to-load box.
- Home, phone held sideways (F85): the page uses the full screen width; the readout numbers sit in a narrow column to the right of the plot instead of over it; the left buttons show their short forms (H / ΔH, Δt, Cov.).
- Home calendar (F86): tapping the icon opens the date picker straight away, with Reset to most recent below; the label reads "Jump to day (12:00)"; on phones the day box no longer flickers open and closes again.
### Added

- Averaging of the anomaly ΔH (T88): Raw, 1 h average (default), 3 h average or 25 h mean (hindsight, only where its window is complete). The same filter is used at t and t−Δt, so ΔH Δt is the difference of two averaged values. Applied to the ΔH lines (over a faint raw line) and readouts on Home and the Explorer and to Focused View's values; picked by the ΔH button on Home, under View in the Explorer or in Settings; saved in the browser and kept in links (`avg=`). New page-free module `js/smoothing.js` with tests.

- Home Δt popup: no choice of mode any more. The comparison point is always the same point
  in the tide cycle, 1 to 7 tidal days back (◀ ▶), matched tide by tide, so the lines stay
  lined up while the plot scrolls. The "earlier higher high" (fixed Δt) option is gone; old
  links with a fixed Δt open at the nearest number of tidal days (`dt=phase3` for three).
- Home Δt popup tidied: cycle stepper (◀ n ▶, up to 14, older data loads as needed) at the
  top, then the times (Δt written as 3d 1h 39m), "Included in plot" checkboxes, and one
  short note at the bottom.

- Home plot: the tide-only shading now sits exactly under the Tide only line (water-level
  view), in blue; the same shading behind the split at each high tide; small moon-quarter
  icons along the top of both plots; the HHW/LLW labels are gone.

- Focused View, Overview: the comparison in plain words, the same sentences as the
  Explorer's summary (`js/comparetext.js`).

- Explorer on touch screens (tablets, phones): a fixed dashed line in the middle of the plot;
  a sideways drag slides the plot behind it and the values box shows the values at the line,
  as on the Home tab. A tap still shows the values at the tapped time.

- Focused View, Anomaly: the Time button leads from a day to its high tides (tide book time
  and level, large) and jumps to the one you pick, instead of to noon.

- Home: **Compare Cycles (Δt)**. The Level/Anomaly switch is one **H / ΔH** button; the new
  **Δt** button compares the time of interest t with t−Δt (default: tide-phase match one
  tidal day earlier, or a chosen earlier higher high), draws the lines at t−Δt (observed
  dotted, tide only dash-dot, optionally beyond the latest reading), and adds a ⟳ toggle to
  the readout box: values at t, at t−Δt, and the change (ΔH Δt = ΔH @ t − ΔH @ t−Δt). The
  anomaly split line shows each part's share at t−Δt in grey. The covariate button reads
  "Cov.".
- Home: dotted lines and labels at each high and low (HHW, LHW, HLW, LLW), light shading of
  the tide-only height, and sliding sticks briefly at each high and low.

- "I'm Old" is now **Focused View**: the Home button is the glasses icon only, and the short
  address `…/tides/focus` opens the app straight in it, on any screen.
- Settings: Save sits at the top next to ✕ (floppy-disk icon); the Layout buttons have one
  width and a choice applies at once (it did not reload inside a forced-layout frame).
- Phones: Help (Documentation) closes with the same circled ✕ as the popups, back to where
  you were. Focused View's "1 of 6" is larger. Light mode: the line through the Home
  bullseye is black.

- Documentation, Forecasting: how the water level forecast's quality will be judged
  (archived CNRFC forecasts: text bulletins, verification plots, our own archive; short- and
  long-term plan). MLIC1 is forecast two to four times a day, not once.
- Forecasting: new **Forecast quality** box. CNRFC's Delta Tide Forecast bulletins (Iowa
  Environmental Mesonet archive) against the observed water level for a date range (last 30
  days by default): height and timing error of each forecast high and low against lead time,
  bias and mean absolute error per lead-time band, points coloured by non-tidal level, Delta
  outflow, pressure or wind, and every bulletin's forecast for one chosen high or low.
  Calculations in `js/fcquality.js` (tested). Also the largest single misses (max error per
  lead band, top five) and the longest stretches when the latest forecast stayed off by a
  chosen amount.
- Explorer (T65): new notation ΔH (anomaly, observed − tide only), ΔH @ t, ΔH @ t−Δt, ΔH Δt
  and Δt on labels, legend and tables; time of interest and comparison point in titled boxes
  under "Compare Data at Different Tidal Cycles" (Δt shown as DD HH:mm); plot range, view
  and alignment in a "Plot Settings" box; the non-tidal view is now the ΔH view with a dotted
  previous-cycle line; the "tide-only change since previous cycle" line is gone; the summary
  starts with the comparison in plain words (shared module `js/comparetext.js`, for Focused
  View too). Documentation: new Notation subsection.

## [2.0.0] - 2026-12-22

A major version because the app now opens on the new Home tab instead of the Explorer, and on
a phone the row of tabs is gone (Home links to the others). Old links to a tab still work.

### Added

- Forecasting on phones: the statuses come first, the water level large (peak, time, margin to the flooding level) and Pacific lows and reservoirs/rivers as one-line rows that open their section; Background and the sections fold to their title, only the water level open at first. Desktop unchanged (T2).
- Home: forecasts (dashed) for Wind (Open-Meteo, hourly, at Van Sickle Island) and Delta outflow (the Forecasting tab's outlook: latest DTO plus the change in CNRFC flows at Freeport and Vernalis), joined at the latest observation, marked "fc" in the box, with a forward pause at each one's end ("Limit of wind forecast (Open-Meteo) · 10:00 Sat"); also in "I'm Old" mode. Coastal anomaly stays observed only (T42).
- Home tab, the new start page, made for a phone first: one plot of the water level at Mallard Island (observed, tide only, CNRFC forecast) above the air pressure at Travis Air Force Base (observed and forecast), 1 day back and 2 ahead. A dashed line and rings mark the time of interest (the latest reading by default; tap or click to move it). A box that stays in view gives the water level, anomaly and barometer there, and "Contributions to anomaly" from the Mechanisms tab's split, which opens that tab. A Level/Anomaly switch, a calendar to show an earlier day from noon, the Forecasting tab's three boxes (each opens its section), and a line from each other tab.
- Home: the bullseye and dashed line stay fixed in the middle of the plot; drag, swipe, the mouse wheel or ← → slide the data behind it, and the box above updates as it moves. Three days are loaded back from the time shown, and more as you go back ("Loading data…"). Going forward pauses at the end of each forecast ("Limit of water level forecast (CNRFC) · 10:00 Sat"), then stops at "Limit of forecast data"; tap the box to close it (T18).
- "I'm Old" mode (phones, upright): the glasses button on Home opens a full-screen, very large and simple sequence of views (Overview, Water Levels, High Tides, Forecast, Anomaly, Covariates) with big ← → arrows (or a sideways swipe) and a circled X to leave; all views share Home's time and covariate. A pinch or two-finger touch on Home offers it ("No thanks" hides the offer for the session) (T25).
- Home: a Covariate button picks the lower panel from a rolling list: Barometer (Travis AFB, GFS/ECMWF forecast), Delta outflow, Wind (Mallard Island) or Coastal anomaly (Monterey); one that cannot be loaded is shown disabled with the reason (T23).
- Home: under the plot, the Mechanisms tab's split at each high tide slides with the main plot, with small value boxes for the high tide at the bullseye (T23).
- Home: a header box "Van Sickle Island Overview" with the gauge and latest reading (24 h clock, e.g. "Mallard gauge · obs 13:40 Tue"); tap it for details on the data (T20).
- Home: an "I'm Old" button (glasses) in the controls; it asks for the large, simple mode, which comes later (T21).
- `js/slideplot.js` (reusable sliding plot) and `js/slidewindow.js` (its limits and chunk merging, tested).
- Settings → Layout: Auto, Mobile, Tablet or Desktop, to show that layout on any screen (forced Mobile or Tablet on a wider screen shows the app in a centred column of that width; forced Desktop on a phone shows it zoomed out). Saved in the browser.
- Header: Share (was "Copy link"), Help (opens the Documentation tab) and Settings are icons on a phone, icon and word on a tablet or desktop.
- Phones: no row of tabs; large buttons at the end of the Home tab open the other tabs (and Settings), and "← Home" at the top of each leads back. Tablets: the tabs are higher-contrast buttons.
- Favicon and home-screen icon: one tidal day of the local mixed semi-diurnal tide (two high and two low tides of unequal height); the header logo uses the same curve.
- `scripts/shot.mjs`: one-command headless Edge screenshot of a page (phone or desktop size) for development.

### Changed

- Forecasting tab: boxes renamed to "Water Level Forecast" and "Air Pressure Forecast"; the pressure plot also shows the GFS and ECMWF forecasts at Travis Air Force Base, with its lowest forecast pressure in the summary.
- Wording everywhere: "predicted tide" is now "tide only"; "observed − predicted" is now "non-tidal (observed − tide)"; "Align predictions" is now "Align tide-only curve"; predicted highs and lows are now "high and low tides". NOAA product names (tide predictions, prediction station) are unchanged. The last few labels saying "prediction" (the high and low tides table title, the tide-only error message, the anomaly's source line) now say "tide only".
- Phones: the header's site line is hidden on every tab (it wrapped to three lines), so the header stays one line.
- Explorer and Mechanisms on a phone: the settings box folds to the site and time of interest ("More settings ▸", remembered in this browser) so the plot comes sooner; buttons and menus are touch-sized, step and zoom buttons sit in even rows; each table row is a labelled card instead of a table cut off at the side. Desktop unchanged (T1).
- Forecasting tab on a phone: each table row (high tides, lows, reservoirs, outlook, rivers) is a card with one labelled line per value, instead of a table to scroll sideways.
- Home plot on a computer: a plain mouse wheel scrolls the page; Shift + wheel, a sideways trackpad swipe or dragging slides the plot.
- Share opens the phone's share sheet on touch devices; on a computer it still copies the link.
- Forecasting: the flooding level box no longer shows a red "invalid" border at 7.84 ft (it accepted steps of 0.05 ft only).
- Home plot: a thin white line the full height of the plot, through the bullseyes and into the time axis, to read the time off the axis.
- Home: the boxes above the plot keep their size while the values change as the plot slides (sub-lines cut with … instead of wrapping).
- "I'm Old" mode: the Time and Covariate buttons show only their values, larger; on Overview the values you can change are buttons in the sentence, which now starts "Hey old man, you are viewing…"; the ← → arrows are never dimmed.
- "I'M OLD" button: glasses next to large capital words; rounder lenses.
- Every popup (Settings, Home details, covariate, comparison point, custom site) closes with the same circled ✕ at the top right, which stays in view while the popup scrolls; the bottom "Close" buttons are gone.
- Sideways phone on Home: the app header is hidden too, so the plot's time axis is on screen from the start.
- `scripts/shot.mjs` uses device emulation, so phone shots are laid out at 390 px (headless Edge would not go below about 500 px); new sizes `land` and `tablet`.
- Home: "Contributions to anomaly" is now "Anomaly" with short cause names (Coast, Ocean, Barometer, Outflow, Unexplained), on one line on a phone (T17).
- Home: the calendar is an icon; its box has "Reset to most recent" (T22).
- Home: a simpler legend under the plot: a colour per series (water level, tide only, the covariate) and solid = observed, dashed = forecast (T24).
- Home: the controls and the readout share a box that stays in view; on a phone held sideways they squeeze into one line with numbers only, and the plot is shorter so its time axis stays visible (T21). Times use the 24 h clock, with the day at midnight on the axis.

### Fixed

- Home on iPhone: the plot no longer changes size when the address bar shows or hides while scrolling (its height no longer follows the window height, and height-only resizes are ignored) (T19).

## [1.3.0] - 2026-12-15

### Added

- **Forecasting** tab, for Van Sickle Island (Mallard Island) for now, with a Low / Elevated /
  High status for each of three views:
  - water level: CNRFC's forecast for the Mallard Island gauge against the predicted tide and
    the flooding level (7.84 ft, at which Van Sickle Island flooded in 2017 and 2019, or a level
    entered under Background), high water by high water;
  - Pacific lows: the deepest lows over the North Pacific in the GFS and ECMWF forecasts
    (Open-Meteo), their distance, whether high pressure lies between them and California, San
    Francisco's pressure, NWS alerts and forecast-discussion key messages, with links to the
    Ocean Prediction Center and rain and atmospheric-river forecasts;
  - reservoirs and rivers: storage, flood-control space and releases of nine major reservoirs,
    their travel time and share of Delta outflow and its effect on the water level, an
    unexplained remainder, and a Delta outflow outlook from CNRFC's flow forecasts.
- Forecasting tab, **Background**: what the tab is based on, the floods of January 2017 and
  February 2019 and the conditions then (water level, air pressure, Delta outflow), and a
  box to enter another flooding level, kept in the browser.
- Documentation: **Forecasting tab**, how each status is worked out and the 2017 and 2019
  conditions in detail; **Using the app**, the controls, sharing and adding a site; and
  **Links to a view**, every link parameter (from the README).
- The GitHub Pages snapshot includes the reservoir storage, flood-control and release series.
- A development preview: the `dev` branch is published at `/dev/` with the site (see
  [README → Development preview](README.md#development-preview)). If `dev` fails to build,
  the last good preview stays online.

### Changed

- The README covers running, publishing and developing the app, and the release procedure
  through the `dev` branch; how to use the app is in the Documentation tab.

### Fixed

- A CDEC outage while the published site is rebuilt no longer removes CDEC data from the site:
  each series CDEC does not deliver keeps the data of the previous update, and **About the
  data** and Settings say from when.

## [1.2.0] - 2026-12-11

### Added

- The version number, shown at the foot of every page and in the Documentation tab, with
  this changelog. Each new version on `main` is tagged and gets a GitHub Release.
- Documentation tab: a table of contents (a sidebar on wide screens, a list at the top on
  phones), and **Data in this app**, a summary of every series: what it is, its source and
  station, its time step, the period loaded, and how it is retrieved.
- Touch screens (phones and tablets): tap a plot to see every line's value at that time;
  swipe up or down to scroll past the plot; drag sideways to move in time. On phones the
  values show in a box at the bottom of the screen.
- The data status pill (the coloured dot in the lower right) explains itself when opened,
  with a link to the documentation.
- `proxy/refresh-worker.js`: an optional Cloudflare Worker that starts the Pages workflow
  every 30 minutes, because GitHub's own schedule is best effort.

### Changed

- Touch screens: plots no longer zoom on a drag or reset on a double tap (the buttons above
  the plot set the zoom), and Plotly's tool bar is hidden.
- Phones: a compact legend under the plot, no longer covering the date labels, and a
  narrower left margin.
- The Documentation tab's list of changes is now a short summary of the current version
  with a link to this file.

### Fixed

- The site was rarely refreshed: GitHub skipped most scheduled runs. See the refresh Worker
  above; the workflow's own schedule remains as a fallback.

## [1.1.0] - 2026-12-11

### Added

- **Mechanisms** tab: observed − predicted water level split into the coastal sea level
  (measured at Monterey), the short-term ocean signal arriving through the Golden Gate, air
  pressure, Delta outflow and an unexplained remainder, after van der Kooij (2020). Stacked
  bars at each high tide, a high-tide table, the report's coefficients or a fit to the
  window, a time of interest with shift and step controls, and a legend per panel.

## [1.0.0] - 2026-12-10

First published version.

### Added

- Explorer: observed water level against NOAA's predicted tide, one tidal cycle at a time,
  around a time of interest (by default the latest reading) and a comparison point (by
  default the same point in the tide one tidal day earlier, or one you choose in a window
  with a preview).
- Sites: five Delta and Suisun Bay sites with CDEC stage, four San Francisco Bay sites with
  NOAA water level, and custom sites (any NOAA prediction station, with observed data from
  NOAA, CDEC or none).
- Absolute, difference and change views; prediction alignment by observed mean, at the
  comparison point, by datum conversion, none or a custom offset.
- Covariates: water level anomaly (at the site, or at an alternative site when the site has
  none), barometric pressure, wind, air temperature and Delta outflow; moon phases.
- Summary, tables (moments, covariates, tidal cycle extremes, high and low tides), link and
  CSV export, light and dark themes.
- Documentation tab with links to check every series against its source.
- Publishing on GitHub Pages with a CDEC snapshot, refreshed by a scheduled workflow;
  pull requests are tested and built without deploying.

### Fixed

- The workflow's unit tests ran on Node 24, which needs a file pattern rather than a folder.
- Deployment runs in its own job, so the Pages deploy step finds the uploaded site.

[Unreleased]: https://github.com/rlanzafame/tides/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/rlanzafame/tides/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/rlanzafame/tides/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/rlanzafame/tides/compare/v1.3.0...v2.0.0
[1.3.0]: https://github.com/rlanzafame/tides/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/rlanzafame/tides/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/rlanzafame/tides/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/rlanzafame/tides/releases/tag/v1.0.0
