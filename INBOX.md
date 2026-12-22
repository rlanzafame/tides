# Inbox

Every point from our chats, numbered, so nothing is lost. Managed by `/go` (see `~/.claude/skills/go/SKILL.md`).
Letters: F feedback · I idea · T task · Q question for you. The section an item is in is its status.

Tags: `forecast` `mobile` `refactor` `general`
Last capture: 2026-12-22T12:15:00Z
Next number: 40

## Needs you

- **Q12** [forecast] Review T9–T11: renamed boxes, Travis AFB lines (green) on the pressure plot. OK? Look: [Forecasting on /dev/](https://rlanzafame.github.io/tides/dev/#forecast) · `index.html` *(12-22)*

- **Q15** [mobile] Review the new Home tab (T14) on the phone and desktop: plot, fixed readout box, contributions line, Level/Anomaly switch, calendar, forecast boxes. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · `js/homepage.js` *(12-22)*
- **Q16** [mobile] Home choices to confirm: barometer forecast is the GFS/ECMWF mean (one dashed line); a second contribution is listed only at ≥20%; the readout box sticks to the top only while the plot card is on screen. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · no page change needed: answer on the card *(12-22)*

- **Q34** [mobile] Review the new Home on your phone: swipe the plot (bullseye stays put), reach the forecast end ("Limit of …" boxes), Covariate picker, calendar icon, title popup, sideways phone. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · `js/homepage.js` *(12-22)*

- **Q39** [mobile] Review "I'm Old" mode on your phone (glasses button on Home, or try pinching Home). Choices made: phone only (button hidden over 700 px); High Tides compares levels at the tide book's high time; its arrows move the shared time by one high; Covariates view uses the shared Covariate button; "3 of 6" between the arrows; Forecast boxes don't open Forecasting. Look: [Home on /dev/ → glasses](https://rlanzafame.github.io/tides/dev/#home) · `js/oldmode.js` *(12-22)*

## Claude can do

- **T42** [mobile] Forecast lines for Wind (Open-Meteo) and Delta outflow (Forecasting outlook) on Home's covariate panel; coastal anomaly stays observed only (Q37). Limit pauses stay as now, "10:00 Sat" OK (Q36). *(12-22)*


- **T32** [mobile] On non-Home tabs on phones the header subtitle wraps to 3 lines: hide it as on Home. *(12-22)*

- **T17** [mobile] Home: "Contributions to anomaly" → "Anomaly"; short cause names ("Coast", "Unexplained", "Barometer") so it fits on one line. *(12-22)*
- **T18** [mobile] Home plot: bullseye and vertical dashed line stay fixed mid-screen; axes, lines, gridlines slide behind on swipe and the readout box updates. Preload more data than fits. At the forecast end: pause with a small box ("limit of X forecast DD:hh"), a further swipe goes on until "limit of forecast data". Tap elsewhere or the box dismisses. Going back: "loading data" box, then scroll continues once loaded. *(12-22)*
- **T19** [mobile] iPhone: plot window changes size when scrolling the page up/down (URL bar). Stop it. *(12-22)*
- **T20** [mobile] Home header in its own box: centered title "Van Sickle Island Overview", short text below (24 h time, abbreviations); tap opens a popup with more details. *(12-22)*
- **T21** [mobile] Controls in a separate sticky box: Level / Anomaly / Covariate / calendar icon / "I'm Old" icon (glasses, be creative) that opens Old Person Mode. Sticky behaviour is good in portrait; in landscape fit on one line (numbers only) and keep the day/time axis visible (simplified is fine). *(12-22)*
- **T22** [mobile] Calendar becomes an icon only; in its popup "Reset" → "Reset to most recent". *(12-22)*
- **T23** [mobile] "Covariate" button between Anomaly and calendar: popup picker (rolling/scroll wheel) with covariates from the other tabs. Use the freed space for a sliding view (same bullseye) of the "split at each high tide" bar figure, with value boxes like the main readout. *(12-22)*
- **T24** [mobile] Simpler legend: colours (orange/blue) labelled "water level" types; solid vs dashed labelled observed vs forecast. *(12-22)*
- **T25** [mobile] Old Person Mode (phone only, portrait): fixed header (view title + circled X to leave) and footer (huge high-contrast ← → arrows; swipe also, except inside a scrolling plot). No page scrolling; fits home-screen web app and browser with URL bar. Consistent controls across views (covariate button, date). Shared time across views. Views: Overview (sentence with gauge, last observed time, covariate; tap covariate → list, tap time → jump to day at noon); Water Levels + Covariate plot (big axes, same sliding bullseye, tap boxes → huge values, one-word labels); High-tide table (2 before/after, tide book vs observed/forecast + anomaly, covariate if room, earlier/later arrows, N/A, forecast coloured, reset); Forecast (home boxes, bigger); Anomaly (like covariate popup); Covariates (plot + big menu). Pinch-zoom anywhere on Home → huge prompt "Are you having trouble reading this? Click here:" + I'm Old button. *(12-22)*
- **T26** [general] "Copy link"/"Settings" → share and settings icons, plus a "?" help icon on phone; words shown on tablet/desktop. Settings popup: buttons at top to force Mobile / Tablet / Desktop view. *(12-22)*
- **T27** [mobile] Remove the top tabs on phone (navigation at the bottom instead); make tabs higher contrast / button-like on tablet. Also answer: is tablet different from desktop or only in plot interaction? *(12-22)*
- **T28** [general] Add a favicon with a semi-diurnal tide shape. *(12-22)*
- **T29** [forecast] Forecasting: "Predicted Air Pressure" → "Air Pressure Forecast". *(12-22)*
  - Answers 12-22: covariates = Barometer (Travis), River/Delta outflow, Wind, Coastal anomaly. Phone nav = links at the end of Home + back-to-Home on each tab (no bottom bar). Order = quick wins (T17, T22, T24, T26, T28, T29) → T18/T19 → T20–T23 → T25. Button and mode both named "I'm Old" for now (a joke; may change later).
- **T1** [mobile] Responsive phone version of the app (same site, one codebase, layout below 700 px, `map-dashboard-ui` patterns); Forecasting tab first, then the others. *(12-21)*
- **T2** [mobile] Forecasting on phones: a simplified headline view with toggles to expand details, then links that jump down to the relevant data box. The water-level forecast is the most important part. *(12-21)*
- **T4** [forecast] Some minor formatting on the Forecasting tab (now T9–T11). *(12-21)*
- **T5** [general] Review each round with phone + desktop screenshots in chat first, then on `/dev/` on the phone. *(12-21)*
- **T6** [refactor] Split the big JS files (`main.js`, `forecastpage.js`, `mechpage.js`) when an area is already being changed; no separate rewrite. *(12-21)*

## Doing

- T2 (Forecasting phone headline view with folding sections): agent working, started 12-22 14:20Z.

## Parked

## Done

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
