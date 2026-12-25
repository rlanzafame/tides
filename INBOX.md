# Inbox

Every point from our chats, numbered, so nothing is lost. Managed by `/go` (see `~/.claude/skills/go/SKILL.md`).
Letters: F feedback · I idea · T task · Q question for you. The section an item is in is its status.

Tags: `forecast` `mobile` `refactor` `general`
Last capture: 2026-12-23T12:00:00Z
Next number: 91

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

- **Q76** [mobile] Review Compare Cycles on Home (phone + desktop): H/ΔH button, Δt popup (default tide-phase match; earlier higher high with ◀ ▶ or a day), dotted/dash-dot lines at t−Δt, ⟳ readout toggle t / t−Δt / Δt with shading, grey shares at t−Δt, tide-cycle marks + shading, sticky highs/lows. Look: [Home with Δt on](https://rlanzafame.github.io/tides/dev/#home?dt=phase) · [anomaly + Δt](https://rlanzafame.github.io/tides/dev/#home?dt=phase&view=anomaly) · `js/homepage.js` *(12-22)*
- **Q79** [mobile] Compare Cycles choices: with "Also after the latest reading" off, the t−Δt lines stop at the latest reading (not at the bullseye, which moves); the default for both line checkboxes and "after" is on; a chosen high tide is lined up with the higher high nearest t and kept as a fixed Δt (max 7 days). OK? Look: [Home with Δt on](https://rlanzafame.github.io/tides/dev/#home?dt=phase) · no page change needed: answer on the card *(12-22)*

- **Q80** [general] Review the Explorer rework (T65): titled boxes "Compare Data at Different Tidal Cycles", Plot Settings, ΔH view with previous-cycle line, new first summary sentence. Item said "Absolute values → ΔH"; the agent made the non-tidal view the ΔH view and kept the water level plot (renamed). OK? Look: [Explorer on /dev/](https://rlanzafame.github.io/tides/dev/) · open Summary · `js/comparetext.js` *(12-22)*
- **Q82** [general] Explorer tables still have a "tide-only change" column, and older summary bullets repeat the new first sentence. Remove both? Look: [Explorer on /dev/](https://rlanzafame.github.io/tides/dev/) · Summary and tables *(12-22)*

- **Q89** [general] Averaging (T88) choices: Explorer table averages ΔH Δt but not the observed/tide-only change columns (they no longer add up exactly): average those too, or show raw ΔH Δt? With the 25 h mean, readouts near the latest reading show "—": OK or fall back to 1 h? 3 h is exponential (reaches the latest reading), not the study's centred 3 h mean: OK? Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · [Explorer](https://rlanzafame.github.io/tides/dev/) *(12-23)*

## Claude can do

- **T84** [explorer] Explorer comparison point follows Home's model (T83): phase matching N tidal days back by default (shared `compareMapper` in `js/cyclecompare.js`), ◀ ▶ for N; the date field jumps to the nearest phase match on that day; shift/step buttons land on phase matches (shift to the opposite tide = half-cycle step, or drop it for ◀ ▶); keep an exact time only as an explicit "Custom time (fixed Δt; lines up only at that point)" option; cycles before/after always use phase-matched boundaries, even with a custom point; `cmp=` link uses the same "N back" value as Home's `dt=phaseN` (old fixed-lag links → nearest N). Preview window reworked to match. *(12-23)*


- **T54** [forecast] **Check on or after 2027-01-12** (3 weeks after I49 started): is the forecast archive working? Look at the repo's Actions runs (failures, skipped/delayed schedules) and `data/issuances.csv`: issuances per day per point vs the expected 2–4, gaps longer than ~12 h, missed forecasts (compare MLIC1 with RVFSAC bulletin times on Iowa State), repo growth vs ~5 MB/month. Then revise: check frequency, points, storage (e.g. drop repeated observed rows or zip by month), and report to the user. *(12-22)*

- **T4** [forecast] Some minor formatting on the Forecasting tab (now T9–T11). *(12-21)*
- **T5** [general] Review each round with phone + desktop screenshots in chat first, then on `/dev/` on the phone. *(12-21)*
- **T6** [refactor] Split the big JS files (`main.js`, `forecastpage.js`, `mechpage.js`) when an area is already being changed; no separate rewrite. *(12-21)*

## Doing

## Parked

- **T51** [forecast] Outsourced: digitize CNRFC forecast verification plots (MLIC1, since 2003). Images: `https://www.cnrfc.noaa.gov/archive2/YYYY/Mon/RVFverification/MLIC1.MMDDYYYY.CC_rvf.png`. Everything (scripts, README, pilot sample) is in `C:\code\rlanzafame\tides-data\cnrfc-rvf-package.zip`; not in the repo. Pilot CSV kept for app work: `C:\code\rlanzafame\tides-data\cnrfc-rvf\MLIC1\csv\`. Running in Claude Duet since 12-22 (Q53 done: package sent); the user will share the CSVs when ready. *(12-22)*
  Pilot done 12-22: 33 plots (3–4 issuances a day, posted ~1–2 AM, 7–9 AM, 1–2 PM, 7–8 PM PST; the middle tick = posting hour), all digitized (~95 forecast + ~190 observed points each). Blue line vs CDEC MAL gauge: median +0.01 ft, rms 0.12 ft after a 10-min time shift (0.15 unshifted). Forecast vs RVFSAC bulletin highs/lows: −0.42 ft mean, ±25 min, but the bulletin comes out ~2 h after the plot's forecast, so that gap is mostly product difference, not digitizing. Next: a winter's worth; teach any new hour digits (`--learn … --hour 11AM`); check the 10-min shift.

## Done

- **F90** [mobile] Focused View page 2: "The app is currently showing:" — Data at Mallard Island; App last updated at HH:mm; Readings compared for X tidal cycles prior. *(12-25)* → done on dev (X opens the cycles picker; old bullets and covariate link removed)

- **F87** [mobile] Focused View: a small Share button next to ✕ that shares the …/focus link. *(12-25)* → done on dev (share sheet, else copy)
- **F88** [mobile] Focused View Overview: move the top paragraph to a second page, reworded (to review later). *(12-25)* → done on dev (new page 2 "What You See", with the old bullets)
- **F89** [mobile] Focused View Overview list, 24-hour clock: highest tide today (river forecast center X.XX ft at HH:mm; tide book; X.XX ft higher/lower), highest tide yesterday (actual high X.XX ft at HH:mm; tide book; forecast; X.XX ft higher/lower), then "Data in this app was last updated at HH:mm". *(12-25)* → done on dev (forecasts from CNRFC RVFSAC bulletins via IEM; check the open choices)

- **I75** [forecast] Forecast quality box: read observations older than 45 days from the companion archive, so the published site can show any range since 2015. *(12-22)* → done on dev (js/data/archive.js; archive for readings > 40 days old, live source for the rest)
- **T90** [mobile] Small polish: Focused View cycles-back ◀ ▶ arrows render smaller than intended; Home landscape readout time line ends with a stray "·". *(12-23)* → done on dev (CSS specificity; dot only when there is a label)
- **F85** [mobile] Home, phone landscape: window not full screen width; readout (value) boxes overlap the data: move below and to the right if needed; three left-most buttons use short symbols, not words. *(12-23)* → done on dev (full width, readout column right of plot, H/ΔH Δt Cov.); flicker not reproduced headless: check on phone
- **F86** [mobile] Home calendar (portrait + landscape): opening the day picker flickers and disappears. Open the calendar straight away, reset button below as now. Text "Show a day (from 12:00)" → "Jump to day (12:00)". *(12-23)* → done on dev (picker opens in the same tap; "Jump to day (12:00)")
- **T87** [mobile] Focused View rework: delete "Hey old man," (Q78); after "the most recent…" sentence add "You are comparing values to the previous tidal cycle." / "…data from [X] cycles ago." (tap opens ◀ ▶ panel); "The plot is currently showing X data."; one font size across the page (between top and bottom boxes); day popup button "Choose this day"; covariate popup title "Choose Covariate"; bottom box as aligned bullets, 24 h clock (Q81): last high tide [LHW] at [time], now [falling] · last observed [05:45] at [4.01 ft] · [x.xx ft] [higher] than tide book · same point [1] cycle before: [x.xx ft] · that was [x.xx ft] [higher] than tide book; new view after High Tides: table High / Current / Prior / Δ, text says how many cycles back (◀ ▶ popup); move Anomaly view up one; bug: Overview said "there is no reading" before data loaded: wait for data or offer a load button; draft a more readable layout. *(12-23)* → done on dev (Compare Highs view, bullets with earlier time, load box); cycles-back stays linked with Home Δt
- **T88** [general] Averaging (Q77 → build): 1 h exponential average applied the same at t, t−Δt and their difference, over a faint raw line; easy picker for averaging window (raw / 1 h / 3 h / 25 h hindsight); used in Home, Explorer and Focused View Overview text. *(12-23)* → done on dev (js/smoothing.js; Raw/1 h/3 h EMA/25 h mean; Home menu, Explorer Plot Settings, Settings; Focused View via homeApi)
- **Q77, Q78, Q81** Answered 12-23 via feedback: build averaging (T88); delete "Hey old man"; 24 h clock in Focused View. *(12-23)*
- **T83** [mobile] Home Δt popup: no choice of mode; always tide-phase matching, 1–7 tidal days back (◀ ▶); old fixed-Δt links → nearest N (`dt=phaseN`). *(12-23)* → done on dev 59a3412

- **T65** [general] Explorer: new names + Δ symbols (docs too); time of interest and comparison point as titled boxes ("Compare Data at Different Tidal Cycles"); plot range etc. in a "Plot Settings" box; Absolute values plot → ΔH, keep the "previous cycle" line; draft a revised summary, worded the same as Focused View (user reviews); remove "tide-only change since previous cycle". *(12-22)* → merged into dev 5c6510e (0a44c1c): non-tidal view became the ΔH view (Absolute values kept as "Water level"); Focused View Overview uses the same sentences (986f2e7)
- **T60** [mobile] Tablet: if not already so, the Explorer plot uses Home's "fixed line, swipe figure" behaviour. *(12-22)* → done on dev 9f71354 (touch screens: fixed centre line, plot slides, values at the line)
- **T63** [general] "Delta" always means the Δ symbol, everywhere (labels, docs). *(12-22)* → done: Δ symbol in all new labels and docs; no "Delta" was used as a symbol before

- **F55** [general] Settings popup: fixed-width Layout button on desktop; clicking a layout (Mobile/Tablet/…) applies at once, no Save; Save button moves to the top next to ✕, floppy-disk icon. *(12-22)* → done on dev 0bb83da
- **F56** [mobile] Phone Help/Docs popup: use the same ✕ as Settings. *(12-22)* → done on dev 0bb83da
- **F57** [mobile] Light mode: the bullseye line on the Home plot is black, not white. *(12-22)* → done on dev 0bb83da
- **F58** [mobile] Focused View: "1 of 6" text bigger, to fill its space. *(12-22)* → done on dev 0bb83da
- **T62** [mobile] "I'M OLD" → glasses icon only, named "Focused View"; short shareable URL `…github.io/tides/focus` for a bookmark that opens straight into it (read view 1, then other views or exit to Home). *(12-22)* → done on dev 0bb83da (`focus/index.html`; Focused View also opens on desktop from the link, as a phone-width column)
- **I61** [mobile] Show where the tides are on the plot: light dashed lines (greyer/more transparent than the point-of-interest lines) at all 4 cycle points (HHW, LHW, HLW, LLW); very light background shading of tidal height to show the part of the cycle; Home scrolling "sticks" slightly at them (like hover on desktop Explorer). *(12-22)* → done on dev f2ed5a7 (dotted lines + labels, shading behind the water-level panel, 7 px snap while dragging)
- **I64** [mobile] Compare Cycles on Home (the Explorer comparison point on Home; time of interest set by scrolling, comparison point only at prior higher high tides). Buttons right of Level/Anomaly, left of Covariate: phone "H"/"ΔH" and "Δt"; tablet name + symbol if it fits; "Barometer" button → "Cov.". Parts: T65–T68. *(12-22)* → done on dev f2ed5a7 (T66–T68)
- **T66** [mobile] Home: ΔH button toggles anomaly, label switches H ↔ ΔH. Δt button opens a popup: checkboxes for tide-only and observation lines at the comparison point (same colours, dashed/dotted, distinct from forecast), lines also past the point of interest (a kind of forecast); default comparison = same cycle point 1 day earlier by tide-phase match; calendar + simple buttons to pick a high tide; show point-of-interest day/time, comparison day/time and gap (DD HH:mm). *(12-22)* → done on dev f2ed5a7
- **T67** [mobile] Readout boxes: three views (t, comparison point, difference), toggled by a small circular-arrows box at the top right, which shows the view name; box keeps a fixed size; different shading per view for now. (Labels: Q71.) *(12-22)* → done on dev f2ed5a7
- **T68** [mobile] Summary sentence under the readouts uses ΔH; each mechanism's % also shows its value at the reference point (lighter grey, as in the readouts). *(12-22)* → done on dev f2ed5a7
- **T59** [mobile] Focused View Anomaly: jump to a high tide, not noon. After picking a day in the calendar, a popup to pick which high tide, showing the tide book time and level clearly. *(12-22)* → done on dev ee139ef
- **T69** [general] Side project: how to show anomaly and comparison data better (lots of variation): smoothing, removing components (periodic signals; subtract the tide difference between t and comparison point from the anomaly first), local trend only within a quarter cycle; pick real time series and make screenshot sets comparing strategies (observed, tide only, anomaly) so we can choose quickly. Open to suggestions. (Q74.) *(12-22)* → research/anomaly-smoothing/README.md (ff59a74; images local only). Recommendation: Q77
- **T70** [general] Document the target workflow (the Dec 22 AM example: low ~5:40, 4.21 ft at 7:00; same cycle point yesterday ~6:30 at 4.92 ft, so 0.71 ft higher yesterday, today not as bad) in README, planning files and the Documentation tab. The tool should do this for every point and time, then explain mechanisms. *(12-22)* → README + notes/target-workflow.md (9d7e8ca); Documentation tab "Notation" comes with T65

- **Q71–Q74** Answered 12-22: readout toggle labels "t" / "t−Δt" / "ΔH"-style difference (Q71); ΔH = anomaly (observed − tide only) everywhere (Q72), so Explorer's renamed "ΔH" plot is the anomaly plot and the difference view label needs a symbol that doesn't clash; the `/tides/focus/` link opens Focused View on any screen, button stays phone-only (Q73); T69 study goes on a `research/` page in the repo, images git-ignored, not committed (Q74). *(12-22)*
  Follow-up 12-22: notation "ΔH @ t" (anomaly at t), "ΔH @ t−Δt" (anomaly at comparison point), "ΔH Δt" (= ΔH@t − ΔH@t−Δt); explain in docs. Readout toggle t / t−Δt / Δt, shown only when Δt is on. T69 and T65 (worktree) run as subagents. T69 data: last 30 days, 3 picks (calm, storm/high anomaly, 12-21–12-22).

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
