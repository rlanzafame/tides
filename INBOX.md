# Inbox

Every point from our chats, numbered, so nothing is lost. Managed by `/go` (see `~/.claude/skills/go/SKILL.md`).
Letters: F feedback · I idea · T task · Q question for you. The section an item is in is its status.

Tags: `forecast` `mobile` `refactor` `general`
Last capture: 2026-12-22T19:23:20Z
Next number: 55

## Needs you

- **Q12** [forecast] Review T9–T11: renamed boxes, Travis AFB lines (green) on the pressure plot. OK? Look: [Forecasting on /dev/](https://rlanzafame.github.io/tides/dev/#forecast) · `index.html` *(12-22)*

- **Q15** [mobile] Review the new Home tab (T14) on the phone and desktop: plot, fixed readout box, contributions line, Level/Anomaly switch, calendar, forecast boxes. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · `js/homepage.js` *(12-22)*
- **Q16** [mobile] Home choices to confirm: barometer forecast is the GFS/ECMWF mean (one dashed line); a second contribution is listed only at ≥20%; the readout box sticks to the top only while the plot card is on screen. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · no page change needed: answer on the card *(12-22)*

- **Q34** [mobile] Review the new Home on your phone: swipe the plot (bullseye stays put), reach the forecast end ("Limit of …" boxes), Covariate picker, calendar icon, title popup, sideways phone. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · `js/homepage.js` *(12-22)*

- **Q39** [mobile] Review "I'm Old" mode on your phone (glasses button on Home, or try pinching Home). Choices made: phone only (button hidden over 700 px); High Tides compares levels at the tide book's high time; its arrows move the shared time by one high; Covariates view uses the shared Covariate button; "3 of 6" between the arrows; Forecast boxes don't open Forecasting. Look: [Home on /dev/ → glasses](https://rlanzafame.github.io/tides/dev/#home) · `js/oldmode.js` *(12-22)*

- **Q43** [forecast] Review Forecasting on your phone: headline first, folding boxes. Fold choices are remembered between visits, so a closed Water Level stays closed: keep, or always open Water Level? Look: [Forecasting on /dev/](https://rlanzafame.github.io/tides/dev/#forecast) · `js/forecastpage.js` *(12-22)*

- **Q45** [mobile] Wind and Delta outflow forecasts on Home: outflow data (DTO) is ~2 days behind, so right of the latest reading the outflow panel is all forecast from the last DTO day; the wind forecast (model, 10 m, hourly) can jump where it joins gusty observations. OK? Look: [Home, Delta outflow](https://rlanzafame.github.io/tides/dev/#home?cov=outflow) · [Home, wind](https://rlanzafame.github.io/tides/dev/#home?cov=wind) · `js/covforecast.js` *(12-22)*

- **Q46** [mobile] Review Explorer and Mechanisms on your phone. Mechanisms: fold its long summary list too? High-tide cards are ~10 lines each, long over 14 days: scroll box or fewer rows on phones? Look: [Explorer on /dev/](https://rlanzafame.github.io/tides/dev/) · `js/phonefold.js` *(12-22)*

- **Q52** [forecast] Email CNRFC (cnrfc.webmaster@noaa.gov) asking for archived MLIC1 forecast values (the database behind their historical forecast viewer, since 2003). Their archive folders block automated listing (403). The package's `README.md` (see T51) can go with it. *(12-22)*

## Claude can do

- **T54** [forecast] **Check on or after 2027-01-12** (3 weeks after I49 started): is the forecast archive working? Look at the repo's Actions runs (failures, skipped/delayed schedules) and `data/issuances.csv`: issuances per day per point vs the expected 2–4, gaps longer than ~12 h, missed forecasts (compare MLIC1 with RVFSAC bulletin times on Iowa State), repo growth vs ~5 MB/month. Then revise: check frequency, points, storage (e.g. drop repeated observed rows or zip by month), and report to the user. *(12-22)*

- **T4** [forecast] Some minor formatting on the Forecasting tab (now T9–T11). *(12-21)*
- **T5** [general] Review each round with phone + desktop screenshots in chat first, then on `/dev/` on the phone. *(12-21)*
- **T6** [refactor] Split the big JS files (`main.js`, `forecastpage.js`, `mechpage.js`) when an area is already being changed; no separate rewrite. *(12-21)*

## Doing

## Parked

- **T51** [forecast] Outsourced: digitize CNRFC forecast verification plots (MLIC1, since 2003). Images: `https://www.cnrfc.noaa.gov/archive2/YYYY/Mon/RVFverification/MLIC1.MMDDYYYY.CC_rvf.png`. Everything (scripts, README, pilot sample) is in `C:\code\rlanzafame\tides-data\cnrfc-rvf-package.zip`; not in the repo. Pilot CSV kept for app work: `C:\code\rlanzafame\tides-data\cnrfc-rvf\MLIC1\csv\`. Running in Claude Duet since 12-22 (Q53 done: package sent); the user will share the CSVs when ready. *(12-22)*
  Pilot done 12-22: 33 plots (3–4 issuances a day, posted ~1–2 AM, 7–9 AM, 1–2 PM, 7–8 PM PST; the middle tick = posting hour), all digitized (~95 forecast + ~190 observed points each). Blue line vs CDEC MAL gauge: median +0.01 ft, rms 0.12 ft after a 10-min time shift (0.15 unshifted). Forecast vs RVFSAC bulletin highs/lows: −0.42 ft mean, ±25 min, but the bulletin comes out ~2 h after the plot's forecast, so that gap is mostly product difference, not digitizing. Next: a winter's worth; teach any new hour digits (`--learn … --hour 11AM`); check the 10-min shift.

## Done

- **I50** [forecast] Forecast skill view from the RVFSAC text bulletins (Iowa State mirror, CORS). *(12-22)* → done 12-22: Forecasting tab "Forecast quality" box (`js/fcquality.js` + `js/fcqualitypage.js`): date range (30 days default, max 120), height and timing error vs lead time with bias per band, table per lead band (highs/lows), colour by non-tidal/outflow/pressure/wind, one target's forecast history. First 30 days: highs −0.12 ft bias (MAE 0.18), lows −0.17 (0.22), timing ±14 min; error grows from ~0.12 ft (0–12 h) to ~0.25 ft (48–72 h).

- **I49** Own forecast archive: repo [rlanzafame/tides-forecast-archive](https://github.com/rlanzafame/tides-forecast-archive) (public), hourly Action saves each new CNRFC issuance for MLIC1, ATIC1, RVBC1, FPOC1, VNSC1, LSBC1 to `data/<ID>/<YYYY>/<ID>_<issued UTC>Z.csv` + `data/issuances.csv`; readable by the app from raw.githubusercontent.com. ~5 MB/month. *(12-22)* → running since 12-22 (first test run green)

- **T48** Quick fixes (12-22, 2nd batch): full-height white bullseye line; Home readout boxes don't shift while sliding; I'm Old: values-only Time/Covariate buttons (bigger), inline value buttons on Overview, "Hey old man, you are…", arrows never dimmed. *(12-22)* → done on dev

- **T47** `#mech` didn't open Mechanisms. *(12-22)* → not a bug: the tab's hash is `#mechanisms`; `#mech` was a wrong guess in a screenshot script.

- **T1** Phone layout for Explorer and Mechanisms: settings fold behind "More settings", touch-sized controls, tables as labelled cards, no clipped columns (`js/phonefold.js`). *(12-21)* → done on dev

- **T44** Quick fixes (12-22 chat): conda/node approvals (added `Bash(C:\code\…\node.exe *)` forms; no more piped test runs); thin white line through the bullseye into the time axis; "I'M OLD" button with glasses beside big capitals, rounder lenses; one circled ✕ at the top right of every popup, bottom Close buttons gone. *(12-22)* → done on dev
- **T42** Wind (Open-Meteo) and Delta outflow (Forecasting outlook) forecast lines on Home and in I'm Old; limit pauses per covariate. *(12-22)* → done on dev (`js/covforecast.js`)

- **T2** Forecasting on phones: headline first (water level big, other two as rows that open their section), Background and sections fold (Water Level open). Also fixed the red border on the flooding level box. *(12-21)* → done on dev

- **T40** Desktop wheel scrolls the page; Shift+wheel / sideways trackpad / drag slides the Home plot (Q35). *(12-22)* → done on dev
- **T41** Share opens the share sheet on touch devices, copies the link elsewhere (Q31; Q30 frame OK as is). *(12-22)* → done on dev

- **T25** "I'm Old" mode: 6 views (Overview, Water Levels, High Tides, Forecast, Anomaly, Covariates), fixed header/footer, big arrows and swipes, shared Time and Covariate buttons, shared time with Home, pinch prompt on Home. *(12-22)* → done on dev 23169e6. Pinch prompt not tested on a real iPhone.

- **T17–T24** Home rework: fixed bullseye with sliding plot (`js/slideplot.js`, `js/slidewindow.js`), forecast limit pauses and loading back in time, fixed plot height (iPhone), title box + details popup, sticky controls (Level/Anomaly/Covariate/calendar icon/I'm Old), one-line landscape, covariate rolling picker (Barometer, Delta outflow, Wind, Coastal anomaly), sliding high-tide split bars, simpler legend, "Anomaly: Coast 52%, Ocean 29%", "Reset to most recent". *(12-22)* → done on dev 7d37633. Not on a real iPhone yet; only the barometer has a forecast line.
- **T3** Phone tables on Forecasting are stacked cards, one per row. *(12-21)* → done on dev
- **T33** `scripts/shot.mjs` phone shots via device emulation (true 390 px). *(12-22)* → done on dev
- **T38** Sideways phone on Home: app header hidden so the time axis shows. *(12-22)* → done on dev
- **T32** Phone header site line hidden on every tab. *(12-22)* → done on dev

- **T26–T29** Share/Help/Settings icons, Layout switch in Settings (Auto/Mobile/Tablet/Desktop), phone tabs replaced by big links at the end of Home + "← Home" on each tab, button tabs on tablet, tide favicon, "Air Pressure Forecast". *(12-22)* → done on dev 6112641. Tablet vs desktop before this: only the Docs contents fold below 900 px, and touch changes plot interaction; the new tablet tab style is the first real tablet layout.

- **T14** [mobile] New Home tab, the new start page, with a bit from each tab. Front and centre: an iPhone-first plot of observed + tide-only water level and Travis barometer, including the forecast; water level, barometer and day/hour easy to read. Dashed line / bullseye at the last observed reading by default; a fixed readout box with water level, anomaly and barometer; boxes/icons/colours for the most likely cause of the anomaly (from the Mechanisms bar chart), clicking jumps to Mechanisms. Small calendar to jump to a prior day (noon default); small toggle absolute ↔ anomaly. Below: the 3 forecast boxes, each linking to its section on Forecasting. iPad/desktop same but bigger; desktop may use hover and a different scroll. Ask questions up front, then work overnight. *(12-22)* → done on dev. Answers: window 1 day back / 2 ahead; no colours for the cause, use the text "Contributions to anomaly: A (xx%), B (xx%)" with only the top 1–2; Home first, other tabs kept, old #links still work. T13 applies only to labels users see (code names and the forecast box titles stay).
- **T13** [general] Replace the word "prediction" with "tide only" (for the astronomical tide series). *(12-22)* → done on dev

- **T9** [forecast] Rename the air pressure box to "Predicted Air Pressure". *(12-21)* → done on dev
- **T10** [forecast] Add Travis Air Force Base to the pressure prediction (Open-Meteo GFS + ECMWF at 38.26 N 121.93 W). *(12-21)* → done on dev
- **T11** [forecast] Rename the water level box to "Predicted Water Level". *(12-21)* → done on dev

- **Q7** [forecast] Which minor formatting changes on the Forecasting tab? Answered 12-21: see T9–T11. *(12-21)*

- **T8** [general] Write the project CLAUDE.md and seed this inbox. *(12-21)*
