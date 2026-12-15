# Issues found in Ławniczak (2020)

*Evaluatie van storm en rivier omstandigheden die dijkdoorbraak veroorzaken*, BSc final report,
TU Delft, June 2020. Page numbers are the report's printed numbers.

The data checks below use CDEC and NOAA CO-OPS records for January 2017. Issues are listed
roughly in order of their effect on the conclusions.

## 1. Tide prediction left in MLLW, while the observations are NAVD88 (p. 5, Fig. 3, Fig. 4)

Section 5.1 (p. 5) describes the CDEC data as "uitgedrukt in MLLW NAVD88", and the Fig. 3
caption reads "t.o.v. MLLW NAVD88". These are two different datums. CDEC `MAL` is in NAVD88.
NOAA's predictions for 9415112 are relative to MLLW, which lies about 0.41 m (1.34 ft) below
NAVD88 at Mallard Island.

The figure values match unconverted data. On 12 January 2017:

| | Data | + 1.5 ft slope correction | Fig. 3 |
|---|---|---|---|
| Observed peak, CDEC MAL (13:30–13:45) | 2.58 m NAVD88 (8.46 ft) | 3.04 m | ≈ 3.05 m |
| Predicted high, NOAA 9415112 (13:31) | 1.505 m **MLLW** | 1.96 m | ≈ 2.0 m |

So the predicted tide was never converted to NAVD88. Every observed − predicted difference in
Fig. 4 (0.65–1.22 m, p. 8) and Fig. 14 (p. 14) is too large by about 0.41 m. At the 12 January
peak the actual difference was about 0.67 m, not about 1.05 m. This is the "te verklaren
verschil" (the difference to be explained) that the rest of the report sets out to explain.
p. 3 has the same mix-up ("MLWW (Mean Low-Lower Water) NAVD88").

## 2. River slope correction is about twice too large (p. 5, Fig. 3)

p. 5 assumes a slope of 0.0001 over about 1.5 miles and turns that into a 1.5 ft rise. But
1.5 mi ≈ 2,414 m, and 2,414 m × 0.0001 = 0.24 m ≈ **0.8 ft**, not 1.5 ft (0.46 m). Because the
correction is added to both series, it cancels in Fig. 4. It does not cancel where the levels
are compared with the dike height of 2.65 m: in Fig. 3, p. 8 ("al meerdere malen ... hoger
dan de dijkring", already several times higher than the dike) and in Figs. 17 and 33–36.

## 3. Oroville outflow does not match the gauge records (p. 6, p. 11, Fig. 10, Fig. 32)

Fig. 10 shows Oroville at about 600 m³/s (≈ 21,000 cfs) on 12 January, after a 2-day delay,
which means a release of about 21,000 cfs on 10 January. p. 11 says the breach "valt exact
samen met een piek in de afvoer van het Oroville meer" (coincides exactly with a peak in
Oroville's outflow). The CDEC records disagree:

| Date (2017) | CDEC ORO outflow (sensor 23, daily) | Feather River at Gridley (GRL, hourly) |
|---|---|---|
| 9 Jan | 1,624 cfs | ≈ 1,800 cfs |
| 10 Jan | 1,599 cfs | 1,750 → 5,400 cfs |
| 11 Jan | 3,317 cfs | ≈ 5,500 cfs |
| 12 Jan | 7,315 cfs | |
| 13 Jan | 15,521 cfs | |

Releases were about 1,600 cfs (45 m³/s) on 10 January and only reached the magnitude shown
in Fig. 10 on 13 January, after the breach. The report gives no station numbers for the
reservoir series (p. 6), so the series could not be traced. It may be an inflow series or a
different gauge. Fig. 32 (p. 29) has the same problem. The "Oroville peak at the breach" in
Figs. 9–10 and the Discussion (p. 17) should not be relied on.

## 4. Conclusion contradicts the report's own figures (p. 16, Fig. 17, Fig. 3)

The Conclusion (p. 16) states that the maximum tide alone, without any river discharge, can
reach the dike height. Two problems:

- **The tide falls short.** Fig. 3 shows the predicted tide peaking near 2.0 m on 12 January,
  0.65 m below the dike line of 2.65 m. In a consistent NAVD88 frame without the slope error,
  NOAA's high of 1.91 m NAVD88 is about 0.5 m below the 2.39 m at which van der Kooij (2020)
  places flooding at the gauge.
- **Fig. 17 cannot isolate the tide.** It plots total measured flow, which includes river
  flow, against water level, and only for flood years. The 9,065 m³/s "maximale debiet getij"
  (maximum tidal discharge) is a maximum of total − filtered flow, and that maximum occurred
  during high river flow. Points above the dike line therefore do not show that the tide
  alone suffices.

## 5. Four-branch flow error is largest at the breach (p. 10, Fig. 28)

p. 10 accepts the merged four-branch flow because its mean error in January is +300 m³/s.
Fig. 28 shows the error swinging to about −650 m³/s on 10–11 January, the days just before
the breach, so the approximation is weakest exactly when it matters.

## 6. Rain-runoff model has no losses (p. 6–7, Fig. 12, Fig. 13, Table 1)

Runoff is daily rain × region area, with no infiltration, evaporation or storage. This is an
upper bound, not an estimate. Fig. 13 shows it peaking earlier and higher than the measured
outflow; p. 13 acknowledges this, yet calls it a good order-of-magnitude estimate. Other
weaknesses:

- **Regions:** the "San Joaquin – Fresno" and "San-Joaquin – bergen" regions (Table 1,
  Fig. 25) appear to include parts of the Tulare Basin, which normally does not drain to the
  Delta.
- **Circular remainder:** p. 14 and Fig. 15 treat rain runoff as whatever is left after
  reservoirs and groundwater, rather than as the computed value from p. 13.

## 7. Smaller points

- **Wind set-up (p. 4):** g has units "m³k⁻¹s⁻²"; it should be m/s². Table 2 depths are in
  feet; p. 5 does not say they were converted. Fetches of 1.7–4.2 km cover only Suisun Bay
  near the site, so set-up across the wider Bay is outside the method. The conclusion that
  local set-up is negligible (Fig. 5) is plausible, but only for that local set-up.
- **Inverse barometer (p. 5–6):** the reference is given as "1013.25 mPa"; this should be hPa
  (mbar). The full 1 cm/mbar response is an upper bound for the Delta, as p. 17 notes; van der
  Kooij (2020) fitted about 0.94 cm/mbar at San Francisco and 0.89 × that to Port Chicago.
- **Reservoir selection and gauges (p. 2, p. 6):** only Shasta, Oroville and Millerton are
  included. Folsom, New Bullards Bar and the Stanislaus, Tuolumne and Merced reservoirs are
  left out, and Folsom released heavily in January 2017. Shasta's own outflow is used instead
  of the Keswick release to the river.
- **Delays (p. 6):** the delays of 8, 4 and 2 days are not derived from Fig. 24, which gives
  hours between gauges. Keswick → Freeport adds up to roughly 3 days.
- **USGS station numbers (p. 6):** "1131433" and "1337080" are incomplete. They should
  presumably be 11313433 (Dutch Slough) and 11337080 (Threemile Slough).
- **Typos and captions:** the water year is "2017/2017" on p. 5–6. Figs. 33 and 36 are
  captioned "2006/2007", but the text (p. 7) and the Fig. 36 legend refer to 2005/2006.
- **Groundwater (p. 4, p. 6, Fig. 11):** a baseflow filter (BFI+) applied to regulated,
  tidally filtered Delta flow mostly separates slow reservoir releases. It does not measure
  groundwater.

## What holds up

- Net Delta outflow (CDEC `DTO`) of about 8,000 m³/s on 12 January (Fig. 8) matches CDEC:
  283,187 cfs.
- The timing of the breach (12 January, 15:30) is about two hours after the observed peak
  of 8.46 ft NAVD88 at 13:30–13:45. That fits a failure on the falling limb, as p. 8 describes.
- The main finding, that no single mechanism explains the levels and the river discharge
  relation is the missing piece, still stands. With the 0.41 m datum offset removed there is
  less left to explain: about 0.67 m at the 12 January peak.
