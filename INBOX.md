# Inbox

Every point from our chats, numbered, so nothing is lost. Managed by `/go` (see `~/.claude/skills/go/SKILL.md`).
Letters: F feedback · I idea · T task · Q question for you. The section an item is in is its status.

Tags: `forecast` `mobile` `refactor` `general`
Last capture: 2026-12-22T12:15:00Z
Next number: 17

## Needs you

- **Q12** [forecast] Review T9–T11: renamed boxes, Travis AFB lines (green) on the pressure plot. OK? Look: [Forecasting on /dev/](https://rlanzafame.github.io/tides/dev/#forecast) · `index.html` *(12-22)*

- **Q15** [mobile] Review the new Home tab (T14) on the phone and desktop: plot, fixed readout box, contributions line, Level/Anomaly switch, calendar, forecast boxes. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · `js/homepage.js` *(12-22)*
- **Q16** [mobile] Home choices to confirm: barometer forecast is the GFS/ECMWF mean (one dashed line); a second contribution is listed only at ≥20%; the readout box sticks to the top only while the plot card is on screen. Look: [Home on /dev/](https://rlanzafame.github.io/tides/dev/#home) · no page change needed: answer on the card *(12-22)*

## Claude can do

- **T1** [mobile] Responsive phone version of the app (same site, one codebase, layout below 700 px, `map-dashboard-ui` patterns); Forecasting tab first, then the others. *(12-21)*
- **T2** [mobile] Forecasting on phones: a simplified headline view with toggles to expand details, then links that jump down to the relevant data box. The water-level forecast is the most important part. *(12-21)*
- **T3** [mobile] Phone tables (e.g. reservoirs) become stacked cards, one per row. *(12-21)*
- **T4** [forecast] Some minor formatting on the Forecasting tab (now T9–T11). *(12-21)*
- **T5** [general] Review each round with phone + desktop screenshots in chat first, then on `/dev/` on the phone. *(12-21)*
- **T6** [refactor] Split the big JS files (`main.js`, `forecastpage.js`, `mechpage.js`) when an area is already being changed; no separate rewrite. *(12-21)*

## Doing

## Parked

## Done

- **T14** [mobile] New Home tab, the new start page, with a bit from each tab. Front and centre: an iPhone-first plot of observed + tide-only water level and Travis barometer, including the forecast; water level, barometer and day/hour easy to read. Dashed line / bullseye at the last observed reading by default; a fixed readout box with water level, anomaly and barometer; boxes/icons/colours for the most likely cause of the anomaly (from the Mechanisms bar chart), clicking jumps to Mechanisms. Small calendar to jump to a prior day (noon default); small toggle absolute ↔ anomaly. Below: the 3 forecast boxes, each linking to its section on Forecasting. iPad/desktop same but bigger; desktop may use hover and a different scroll. Ask questions up front, then work overnight. *(12-22)* → done on dev. Answers: window 1 day back / 2 ahead; no colours for the cause, use the text "Contributions to anomaly: A (xx%), B (xx%)" with only the top 1–2; Home first, other tabs kept, old #links still work. T13 applies only to labels users see (code names and the forecast box titles stay).
- **T13** [general] Replace the word "prediction" with "tide only" (for the astronomical tide series). *(12-22)* → done on dev

- **T9** [forecast] Rename the air pressure box to "Predicted Air Pressure". *(12-21)* → done on dev
- **T10** [forecast] Add Travis Air Force Base to the pressure prediction (Open-Meteo GFS + ECMWF at 38.26 N 121.93 W). *(12-21)* → done on dev
- **T11** [forecast] Rename the water level box to "Predicted Water Level". *(12-21)* → done on dev

- **Q7** [forecast] Which minor formatting changes on the Forecasting tab? Answered 12-21: see T9–T11. *(12-21)*

- **T8** [general] Write the project CLAUDE.md and seed this inbox. *(12-21)*
