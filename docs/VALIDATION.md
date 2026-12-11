# Validation on history: predictive maintenance and IPMVP

BOS-DEMO's endpoints keep two days of history and its connectors do not run, so an analytic run there
proves the wiring, never the numbers. This validation runs the skill's analytics, **unchanged**, on a
building in memory whose endpoints have months of realistic history with a known truth. The analytic
is created today; the past is learned with « Rejouer » → « Rattrapage », and the detection is replayed
over the past with « Aperçu ».

`test/history-validation.test.js` runs it with `npm test`. `VALIDATION_REPORT=1 node --test
test/history-validation.test.js` prints the figures below.

## The history

Generated with a seeded random generator, so it is the same at every run.

- **Supply air**, two air handling units, every 15 min, 2 March to 24 April 2026. 19 °C while
  occupied (working days 7–19 h, French public holidays off), 15 °C setback otherwise, a slow drift
  (AR(1)) and ± 0.3 °C sensor noise. On Tuesday 21 April, from 10:00 to 16:00, CTA 2 blows 6 °C too
  warm (a heating valve stuck open).
- **Filter pressure drop**, hourly, 2 March to 30 June. Measured only while the fan runs; a stopped
  fan reads about 2 Pa at night, on weekends and on holidays. CTA 1's filter clogs from 95 Pa,
  1.2 Pa a day: 250 Pa on 10 July. CTA 2's stays at 90 Pa.
- **Energy**, 1 January 2025 to 28 February 2026. Hourly outdoor temperature: seasons (5 °C in
  January, 21 °C in July), a day / night swing, weather spells (AR(1)). Two meters, hourly index, more
  in occupied hours. Daily energy = 180 + 11 × DJU(18) + 95 × working day + noise (σ 12 kWh). The main
  meter saves 15 % from 1 January 2026; the control meter saves nothing.

## Results

| Analytic | How it ran | Truth | Found |
|---|---|---|---|
| endpoint-normal-behaviour-learn | catch-up, nightly, 49 nights | 19 °C weekday 11 h, 15 °C Sunday 11 h | 19.0 / 15.0 °C (± 0.6) on both units; every quarter learned once, the summer-time night included |
| endpoint-anomaly-detect | preview, hourly, 20–23 April | 6 fault hours | **6 / 6** fault hours with \|score\| > 4, **1 / 184** normal hours |
| filter-clogging-forecast | preview, every morning, 90 mornings | 250 Pa on 10 July | days left: 54.7 for 60, 29.0 for 30, 13.9 for 14, 8.0 for 9; over the last 60 days, error **1.4 days** on average, 6.3 at worst; the clean filter always 365 |
| ipmvp-baseline-and-savings-track | catch-up, nightly, 424 nights | E = 180 + 11·DJU + 95·working day | 366 days learned; E = 176.7 + 10.95·DJU + 97.7·working day; R² 0.94, CV(RMSE) 6.2 %: valid under Guideline 14 |
| ipmvp-savings-report | one run, 1 March 2026 | 15 % (3216 kWh) on the main meter, 0 on the control | **15.1 %** (3237 kWh) ± 12.0 % at 90 %; control meter **0.0 %** |

## What it changed

Two problems showed only on realistic history. Both are fixed in this version.

1. **A catch-up did not learn.** SAVE_PREDICTIVE_MODEL was `replay: "state"`, so a replay never ran
   it, and « Rattrapage » of a learning analytic learned nothing. A BOS with a year of history had to
   wait a year of nightly runs, or have its windows widened by hand for a first run. It is now
   `replay: "learn"`: a catch-up runs it, run after run in time order, so the model ends where the
   nightly runs would have left it. This is safe because what the learning blocks keep only grows:
   intervals not learned yet, ledger rows keyed by interval. A catch-up over a period already
   learned changes nothing. A preview and a dry run still hold it. What a catch-up does not write
   (attributes, such as « Référence conforme ») the next nightly run writes.
2. **The filter forecast said 365 days on every morning.** Its daily mean mixed the readings of a
   running fan with those of a stopped one (2 Pa at night and on weekends). The trend was then too
   irregular (R² < 0.5), and the block answered « no rise ». The new block TIMESERIES_FILTER_RANGE
   keeps the readings within a range. The example now keeps those above 20 Pa before the daily mean,
   which brings the average error down to 1.4 days.

## What it does not show

- The history is generated. Its shape follows what these measures do, but a real BOS has its own
  faults: frozen sensors, gaps, meter resets (TIMESERIES_DESPIKE), clock changes.
- One fault type (a step of 6 °C over 6 hours). A drift of 1 °C over weeks is learned as the new
  normal (halfLifeDays 30, clampZ 4); that is how a baseline that follows the seasons behaves.
- IPMVP is checked for option C with one variable set (DJU, working day) and daily intervals. Monthly
  intervals need whole months of history in the window (endpoints with timeSeries maxDay ≥ 35).
- On a real BOS, a catch-up writes models and ledgers: try it with « Aperçu » first, then
  « Rattrapage ».
