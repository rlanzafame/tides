# Target workflow: what the app should do for every moment

The app is built to repeat one hand-made reading of the gauge, for any point and time, and
then to explain it with the mechanisms (Mechanisms tab). The example below is the reference.
Features are judged by how directly they answer it.

## The example: Tuesday morning, 22 Dec 2026, Mallard Island

> If I look at the observed water levels, the tide bottomed out at around 5:40 this morning,
> so we are on the rising tide. At 7:00 this morning the water level was around 4.21 ft. If I
> look at the same moment in the tidal cycle yesterday, the time of interest is around 6:30
> in the morning and at that time the water level was around 4.92 ft. The water level
> yesterday was therefore around 0.71 ft higher compared to the same point in the tidal cycle
> today. This indicates today is not going to be as bad as yesterday when it comes to the
> observed water level compared to the prediction from the tide book.

## The steps, and where the app does them

| Step in the example | In the app | Notation |
|---|---|---|
| Find where we are in the tide cycle (low ~5:40, rising) | Tide cycle marks on the Home plot (HHW, LHW, HLW, LLW), shading of the tide-only height, sliding sticks at highs and lows | |
| Read the level now (7:00, 4.21 ft) | Home readout box, view **t** | H @ t |
| Find the same point in the cycle yesterday (~6:30) | **Δt** button (Compare Cycles): tide-phase match one tidal day earlier, or a chosen earlier higher high; Explorer comparison point | t−Δt, Δt (DD HH:mm) |
| Read the level then (4.92 ft) | Readout view **t−Δt**; dotted line at t−Δt drawn at t | H @ t−Δt |
| The difference (0.71 ft higher yesterday) | Readout view **Δt** | Change in H; ΔH Δt for the anomaly |
| Compare with the tide book (is it "as bad"?) | H / ΔH button: anomaly view; ΔH @ t vs ΔH @ t−Δt | ΔH = observed − tide only |
| Why (next) | Mechanisms split; shares at t and (grey) at t−Δt | |

Notation (also in the Documentation tab): **ΔH @ t** is the anomaly (observed − tide only) at
the time of interest, **ΔH @ t−Δt** the anomaly at the comparison point, and
**ΔH Δt = ΔH @ t − ΔH @ t−Δt** the change between them. The raw change in level (−0.71 ft in
the example, today minus yesterday) also contains the change in the tide; ΔH Δt takes it out.

## Open work towards it

- Smoothing the anomaly and the comparison (research/anomaly-smoothing, T69): a 1 h
  exponential average applied the same way at t and t−Δt is the first candidate.
- Summary text in plain words (Explorer and Focused View share one sentence builder, T65).
- Focused View should read out this example's sentence for the current time.
