# Anomaly smoothing (T69)

**Question.** The anomaly ΔH (observed − tide only) and the comparison ΔH Δt = ΔH @ t − ΔH @ t−Δt
have a lot of short-term variation. Which filtering makes the Explorer statement ("At 7:00 water
level 4.21 ft; same point in the tide cycle yesterday it was 4.92 ft, so 0.71 ft higher yesterday")
easier to read, and which filters still work at the live edge (the latest reading)?

**Data.** Default Explorer site, Mallard Island: CDEC MAL sensor 1 (15 min, NAVD88) and NOAA
9415112 6-min predictions in MLLW + 1.34 ft (the app's datum conversion), 2026-11-19 to
2026-12-22 12:45 PST. Δt = one tidal day (24 h 50 min). Times PST.

| Pick | Window (PST) | How chosen |
| --- | --- | --- |
| Calm | 12-16 18:00 – 12-18 18:00 | 48 h window with the smallest anomaly spread + wiggle |
| Storm / high anomaly | 11-28 06:00 – 11-30 06:00 | 48 h window with the highest smoothed anomaly (to 2.2 ft) |
| Live edge | 12-21 00:00 – 12-22 12:45 | Requested; ends at the latest reading |

Overview figures (observed + tide only, ΔH with hindsight smoothers, ΔH with live smoothers,
ΔH Δt): [calm](img/calm-overview.png), [storm](img/storm-overview.png),
[12-21/22](img/dec21-overview.png). Images are git-ignored; regenerate them (see the end).

## What the variation is

- The raw 15-min anomaly is not noisy in the instrument sense; 1 h smoothing changes it little.
  Most of the "short-term variation" is a **tidal-band wobble of ±0.2–0.4 ft with a 6–12 h period**,
  largest around low water (observed lows are higher and later than predicted: river flow and
  shallow-water distortion at Mallard Island). RMS of ΔH about its 25 h low-pass: 0.22 ft.
- Smoothers with windows ≤ 3 h cannot remove a 12 h wobble; they only round it off (≈ 20–30 % less
  wiggle). Only a ≥ 25 h low-pass removes it, and that cannot reach the live edge.
- **ΔH Δt is already much cleaner than ΔH**, because comparing at the same tide phase cancels
  most of the wobble that repeats from one tidal day to the next (see the bottom panels). This is
  the app's own workflow, so the statement number is in better shape than the ΔH curve suggests.

## Strategies

Live = can be computed at the latest reading using only past data. "Wiggle" = RMS of the series
about the Godin low-pass, relative to raw ΔH (1.00 = no change), averaged over calm / storm / live
picks. "ΔH Δt roughness" = RMS of 15-min steps in ΔH Δt, relative to raw. Lag measured against the
centred LOESS. Full numbers: `analyze.mjs` output.

| # | Strategy | Figure | Live? | Lag | Wiggle (calm/storm/live) | ΔH Δt roughness | Risk of hiding real changes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Moving average 1 h, centred | [img](img/strategy-ma1c.png) | no (needs +0.5 h) | 0 | 0.96 / 0.95 / 0.92 | 0.36–0.47 | low |
| 2 | Moving average 3 h, centred | [img](img/strategy-ma3c.png) | no (+1.5 h) | 0 | 0.83 / 0.76 / 0.69 | 0.20–0.30 | low–medium (cuts surge peaks ~0.1 ft) |
| 3 | Gaussian σ = 1 h, centred | [img](img/strategy-gau1.png) | no (+3 h) | 0 | 0.83 / 0.76 / 0.69 | 0.19–0.29 | low–medium |
| 4 | LOESS local linear ±3 h, centred | [img](img/strategy-loess3.png) | no (+3 h) | 0 | 0.77 / 0.68 / 0.60 | 0.16–0.24 | medium; keeps trends, flattens peaks |
| 5 | Godin 24-24-25 h low-pass | [img](img/strategy-godin.png) | no (+35 h; ends 15 h+ before latest here) | 0 | 0 (by definition) | ≈ 0.03 | high: removes everything shorter than a day, incl. a 6 h surge |
| 6 | Moving average 3 h, trailing | [img](img/strategy-ma3t.png) | yes | 1.5 h | 0.82 / 0.72 / 0.91 | 0.20–0.31 | medium: peaks shown late |
| 7 | Exponential average τ = 1 h | [img](img/strategy-ema1.png) | yes | ≈ 0.75 h | 0.85 / 0.79 / 0.83 | 0.29–0.37 | low–medium |
| 8 | Local linear trend, trailing 3 h (value at now) | [img](img/strategy-ll3t.png) | yes | ≈ 0.25 h | 1.08 / 1.12 / 1.11 | 0.48–0.60 | low, but overshoots at turns |
| 9 | Leftover tide removed: fit M2 S2 N2 K1 O1 M4 MS4 M6 + mean + trend to ΔH over trailing 14 d, subtract the periodic part | [img](img/strategy-harm.png) | yes | 0 | 0.81 / 0.88 / 1.07 | ≈ 1.0 | medium: the wobble changes with river flow and spring/neap, so the fit is wrong in storms (worse on 12-21/22) |
| 10 | 9 + trailing 3 h local linear | [img](img/strategy-harmll.png) | yes | ≈ 0.25–0.5 h | 0.89 / 1.01 / 1.17 | 0.52–0.65 | medium |
| 11 | Tide rescaled/shifted: refit amplitude factor a and lag L of the tide only on the trailing 50 h, ΔH = obs − (mean + a·(tide(t−L) − mean)) | [img](img/strategy-scaled.png) | yes | 0 | 0.80 / 0.81 / 1.01 | ≈ 1.0–1.16 | medium: a = 0.93–1.13, L = 0 to −18 min; absorbs real tide–surge interaction and shifts ΔH level by up to 0.2 ft |
| 12 | 11 + trailing 3 h local linear | [img](img/strategy-scaledll.png) | yes | ≈ 0.25 h | 0.88 / 0.92 / 1.13 | 0.49–0.61 | medium |
| — | Subtract the tide-only difference between t and t−Δt | (ΔH Δt panels) | yes | 0 | — | — | This is identical to ΔH Δt (Δobs − Δtide). It matters: the grey dotted "observed change, no tide correction" line in the overviews is off by up to 0.4 ft. Nothing extra to build. |

Other notes:

- **Mixed causal/centred:** the comparison point is ≥ 24.8 h in the past, so a centred filter with
  half-width < 24 h is valid there even live. But using a centred value at t−Δt and a lagged value at
  t biases ΔH Δt whenever ΔH is changing; use the same filter at both ends.
- Worked example, latest reading 12-22 12:45 vs 12-21 12:00: raw ΔH Δt −0.33 ft; EMA 1 h −0.36;
  trailing 3 h trend −0.34; trailing 3 h MA −0.37; leftover tide removed −0.34; rescaled tide −0.26.
  All but the rescaled tide agree within 0.04 ft, i.e. smoothing changes the statement little when
  comparing at the same phase.

## Recommendation

1. **Show a light causal smoothed line over the raw ΔH and ΔH Δt: exponential average, τ ≈ 1 h**
   (or a trailing 2–3 h local-linear trend if lag must be ~0). Same filter at t and t−Δt. It
   removes the 15-min jitter that makes the statement number jump, lags < 1 h, needs ~5 lines of
   code, and is safe at the live edge. Keep the raw line faint underneath so nothing is hidden.
2. **Add an optional "daily mean anomaly" line (Godin or 25 h centred mean)** for hindsight, drawn
   only where it is complete (stops ~35 h before the latest reading, labelled so). It answers "is
   the water generally higher than yesterday" without the tidal-band wobble.

Not recommended to build first: harmonic removal of leftover constituents and rescaling the tide.
They help in calm weeks (~20 % less wobble) but get worse in storms and at the live edge, change ΔH
levels, and need explanation. Better to lean on the same-phase comparison, which already cancels
most of the wobble.

## Reproduce

```
C:\code\miniforge\envs\tides\node.exe research/anomaly-smoothing/scripts/fetch.mjs     # → img/data/mal.json
C:\code\miniforge\envs\tides\node.exe research/anomaly-smoothing/scripts/analyze.mjs   # metrics + img/*.html
C:\code\miniforge\envs\tides\node.exe research/anomaly-smoothing/scripts/render.mjs    # img/*.png (headless Edge)
```

Node fetches CDEC directly (CORS only applies in browsers). The calm/storm picks are chosen
automatically, so they move if the fetch window changes.
