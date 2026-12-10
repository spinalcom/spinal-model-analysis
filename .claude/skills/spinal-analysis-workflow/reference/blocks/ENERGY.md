<!-- Generated from the module by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->
# Energy & savings (IPMVP) (ENERGY)

Energy per day from a meter, degree-days, and the measurement and verification of savings: baseline, adjusted baseline, avoided energy, uncertainty.

## TIMESERIES_CONSUMPTION

Energy per Interval · French label in the builder: « Énergie par intervalle »

`TIMESERIES_CONSUMPTION(series: SpinalDateValue[]) → SpinalDateValue[]`

The energy of each day (or hour, week, month) from a meter, dated at the interval's start. "source": "index" (default) for a counter that only grows (kWh, m³): each step between two readings is shared out over its time, so a day gets its part of a step across midnight; a reading lower than the one before is a counter that restarted from 0 (a meter replaced, a rollover) and counts as the new reading — remove momentary dropouts first with TIMESERIES_DESPIKE. "power" for an instantaneous power, integrated over time: kW gives kWh; readings more than "maxGap" apart are not integrated across. An interval is given only when the readings cover it — one at or before its start, one at or after its end — so the partial days at the edges of a window are left out, and the next run gives them whole: read the window with GET_ENDPOINT_TIMESERIES "includeValueAtBegin".

Inputs, in this order:
1. `series` (SpinalDateValue[]) — The meter's readings ({ date, value }[]): an index, or a power.

Parameters:
- `source` (string, optional, one of "index", "power", default "index") — "index" (default): a counter that only grows. "power": an instantaneous power, integrated over time.
- `interval` (string, optional, default "1d") — The length of an interval: "1d" (default), "1h", "1w", or calendar months: "month".
- `factor` (number, optional, default 1) — Multiplies the result (default 1): a pulse weight, 0.001 for a power in W to get kWh…
- `maxGap` (string, optional, default "1h") — Power only: readings further apart than this are not integrated across, and the intervals they span are left out (default "1h"; "0": always integrated).
- `partial` (boolean, optional, default false) — Also give the intervals the readings only partly cover, with what they cover (default false).
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the days and months follow: "local" (the server's, default) or "utc".

## TIMESERIES_DEGREE_DAYS

Degree-Days · French label in the builder: « Degrés-jours (DJU) »

`TIMESERIES_DEGREE_DAYS(temperature: SpinalDateValue[]) → SpinalDateValue[]`

Degree-days (DJU) from the outdoor temperature: for each day, how far it was below the base (heating, default) or above it (cooling), summed over each interval — the weather variable of an energy baseline. "method": "mean" (default) takes the day's mean temperature, time-weighted; "minmax" (min + max) / 2 of the day's readings, the Météo-France convention; "hourly" counts each hour on its own (/ 24), so a mild day with cold hours still counts. A day is given only when the readings cover it, with no gap longer than "maxGap"; an interval of several days only when all its days are covered — the partial days at the edges of a window are left out, the next run gives them whole. Dated at the interval's start.

Inputs, in this order:
1. `temperature` (SpinalDateValue[]) — The outdoor temperature ({ date, value }[]), in °C.

Parameters:
- `kind` (string, optional, one of "heating", "cooling", default "heating") — "heating" (default): degrees below the base. "cooling": degrees above it.
- `base` (number, optional, default 18) — The base temperature, °C (default 18, the usual base of French DJU). The temperature above which the building no longer needs heating (below which, for cooling).
- `method` (string, optional, one of "mean", "minmax", "hourly", default "mean") — "mean" (default): from the day's time-weighted mean. "minmax": from (min + max) / 2. "hourly": each hour on its own, / 24.
- `interval` (string, optional, default "1d") — Degree-days are summed per interval: "1d" (default), "1h", "1w", or calendar months: "month".
- `maxGap` (string, optional, default "3h") — A day with readings further apart than this is left out (default "3h"; "0": no limit).
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the days and months follow: "local" (the server's, default) or "utc".

## TIMESERIES_DAY_TYPE

Working Day · French label in the builder: « Jour ouvré »

`TIMESERIES_DAY_TYPE(series: SpinalDateValue[]) → SpinalDateValue[]`

A calendar variable: for each point of a series, 1 when its day is a working day — one of "days" (Monday to Friday by default), not a holiday — else 0, at the point's date. Wire the daily energy series: you get 1 or 0 per day, next to it, the variable a baseline needs for an occupied building. With an "interval" ("1w", "month"), the number of working days of the interval that starts at each point instead — for a weekly or monthly baseline. "publicHolidays" adds the French public holidays (Easter Monday, Ascension, Whit Monday included), "holidays" any other days off.

Inputs, in this order:
1. `series` (SpinalDateValue[]) — A series whose dates to classify ({ date, value }[]): usually the energy per day.

Parameters:
- `days` (string, optional, default "mon-fri") — The working days: "mon-fri" (default), "mon-sat", "lun,mar,jeu", "1-5" (1 is Monday)…
- `publicHolidays` (string, optional, one of "none", "france", "france-alsace-moselle", default "none") — Public holidays that are not working days: "none" (default), "france", or "france-alsace-moselle" (with Good Friday and 26 December).
- `holidays` (string, optional) — Other days off, separated by commas: "2025-12-24, 2025-12-31" or "24/12/2025, 31/12/2025".
- `interval` (string, optional) — Empty (default): 1 or 0 for each point's day. "1w", "month"…: the number of working days of the interval holding each point.
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the days and months follow: "local" (the server's, default) or "utc".

## IPMVP_LEARN_BASELINE

Learn Baseline (IPMVP) · French label in the builder: « Apprendre la situation de référence (IPMVP) »

`IPMVP_LEARN_BASELINE(model: object | string, energy: SpinalDateValue[], ...variables?: SpinalDateValue[]) → object`

Learns the baseline of an IPMVP measurement and verification (options B and C): how the energy measured during the baseline period depends on its variables — degree-days, working days, a production… — by linear regression, energy ≈ a + b₁·variable₁ + b₂·variable₂…; with no variable, the mean energy. The energy and the variables come one point per "interval" (a day by default) and are paired by interval: compute them with the same interval (TIMESERIES_CONSUMPTION, TIMESERIES_DEGREE_DAYS, TIMESERIES_DAY_TYPE) — a series with several points in an interval is refused. Only the intervals wholly within the baseline period ("baselineStart" to "baselineEnd", a year covering every season as a rule), over at the run's time and not learned yet are taken: learning every night from the last two days gives the model learned from the whole period at once, and after "baselineEnd" the model no longer changes. A monthly baseline needs whole months in the window: on the 1st, read the last 35 days of endpoints that keep them (their « timeSeries maxDay »). Wire the model from LOAD_PREDICTIVE_MODEL (nothing the first time), the energy, then the variables, and save the output with SAVE_PREDICTIVE_MODEL. Check it with IPMVP_BASELINE_STATISTICS; it is also a regression, which MODEL_EXPECTED_VALUE and MODEL_ANOMALY_SCORE read. Changing the interval, the time zone or the number of variables starts a new model; changing the period does not unlearn what was learned.

Inputs, in this order:
1. `model` (object | string) — The baseline learned so far (LOAD_PREDICTIVE_MODEL): nothing to start from scratch.
2. `energy` (SpinalDateValue[]) — The energy measured ({ date, value }[]), one point per interval: TIMESERIES_CONSUMPTION with the same interval.
3. `variables` (SpinalDateValue[], optional, one or more) — The variables the energy depends on, one series per input, in the order the baseline learned them (e.g. degree-days, then the day type).

Parameters:
- `baselineStart` (string, required) — The first day of the baseline period: "2025-01-01" (midnight, in the time zone), "01/01/2025", or epoch ms.
- `baselineEnd` (string, required) — The day after the baseline period ends: "2026-01-01" for the year 2025. Intervals ending after it are not learned.
- `interval` (string, optional, default "1d") — The interval of the energy and the variables, one point each, paired by interval: "1d" (default), "1h", "1w", or calendar months: "month".
- `variableNames` (string, optional) — The variables' names, in the order wired, separated by commas — e.g. « DJU, Jours ouvrés » — shown by IPMVP_BASELINE_STATISTICS.
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the days and months follow: "local" (the server's, default) or "utc".

## IPMVP_BASELINE_STATISTICS

Baseline Statistics (IPMVP) · French label in the builder: « Statistiques de la référence (IPMVP) »

`IPMVP_BASELINE_STATISTICS(model: object | string) → object`

How good a baseline is, by the statistics of ASHRAE Guideline 14 and IPMVP — an object: "r2" (share of the energy's variation the variables explain), "cvrmse" and "nmbe" (%, the spread and the bias of what they do not explain, next to the mean energy), "coefficients" (each variable's value, standard error and t-statistic), "samples", "autocorrelation" of the residuals, "complete" (the baseline period is over), the "checks" against the limits, and "valid" when the period is over and all pass. Default limits: CV(RMSE) ≤ 15 % and |NMBE| ≤ 5 % for monthly data, 30 % and 10 % for shorter intervals (Guideline 14's hourly limits); R² ≥ 0.75 and |t| ≥ 2 for each variable (common practice). Read one figure with GET_PROPERTY (key "cvrmse", "r2", "valid"…).

Inputs, in this order:
1. `model` (object | string) — The baseline, from IPMVP_LEARN_BASELINE or LOAD_PREDICTIVE_MODEL.

Parameters:
- `maxCvrmse` (number, optional) — The largest CV(RMSE) accepted, % (default 15 for monthly intervals, 30 otherwise).
- `maxNmbe` (number, optional) — The largest |NMBE| accepted, % (default 5 for monthly intervals, 10 otherwise).
- `minR2` (number, optional, default 0.75) — The smallest R² accepted (default 0.75).
- `minTStat` (number, optional, default 2) — The smallest |t| accepted for each variable's coefficient (default 2: significant at about 95 %).

## IPMVP_ADJUSTED_BASELINE

Adjusted Baseline (IPMVP) · French label in the builder: « Référence ajustée (IPMVP) »

`IPMVP_ADJUSTED_BASELINE(model: object | string, energy: SpinalDateValue[], ...variables?: SpinalDateValue[]) → SpinalDateValue[]`

The adjusted baseline: for each interval of the energy series, the energy the baseline expects under that interval's conditions (its variables) — what the building would have used without the improvement. "result" gives it (default), the energy measured, or the savings (adjusted baseline − measured: the avoided energy), one point per interval the energy and the variables share, dated at its start. The variables are wired in the order the baseline learned them, and combined per interval the same way. For a chart (INSERT_TIMESERIES into an endpoint of its own) or a total over a window (TIMESERIES_SUM); IPMVP_TRACK_SAVINGS keeps the intervals run after run. "nonRoutineAdjustment" adds a fixed energy to each interval, for a change the variables do not account for (a floor added, a new use).

Inputs, in this order:
1. `model` (object | string) — The baseline, from IPMVP_LEARN_BASELINE or LOAD_PREDICTIVE_MODEL.
2. `energy` (SpinalDateValue[]) — The energy measured per interval ({ date, value }[]), e.g. TIMESERIES_CONSUMPTION per day.
3. `variables` (SpinalDateValue[], optional, one or more) — The variables the energy depends on, one series per input, in the order the baseline learned them (e.g. degree-days, then the day type).

Parameters:
- `result` (string, optional, one of "adjustedBaseline", "measured", "savings", default "adjustedBaseline") — "adjustedBaseline" (default), "measured", or "savings" (adjusted baseline − measured).
- `nonRoutineAdjustment` (number, optional, default 0) — Energy added to the adjusted baseline of each interval (default 0; negative to remove).

## IPMVP_TRACK_SAVINGS

Track Savings (IPMVP) · French label in the builder: « Suivre les économies (IPMVP) »

`IPMVP_TRACK_SAVINGS(ledger: object | string, model: object | string, energy: SpinalDateValue[], ...variables?: SpinalDateValue[]) → object`

Keeps the savings of the reporting period, interval by interval, in a ledger: for each interval over at the run's time, within the reporting period ("reportingStart", the end of the baseline period by default, to "reportingEnd"), the adjusted baseline (what the baseline expects for its variables) and the energy measured. An interval tracked again is replaced, not added: a run reading the last two days every night keeps each day once, and the cumulative savings stay right however often it runs. Wire the ledger from LOAD_PREDICTIVE_MODEL (nothing the first time), the baseline, the energy and the variables in the order learned; save the output with SAVE_PREDICTIVE_MODEL in its own attribute, and read it with IPMVP_SAVINGS. Before the reporting period it stays empty. The ledger also keeps the baseline's statistics, for the uncertainty. About 13 kB a year of daily intervals.

Inputs, in this order:
1. `ledger` (object | string) — The ledger kept so far (LOAD_PREDICTIVE_MODEL): nothing to start.
2. `model` (object | string) — The baseline, from IPMVP_LEARN_BASELINE or LOAD_PREDICTIVE_MODEL.
3. `energy` (SpinalDateValue[]) — The energy measured per interval ({ date, value }[]), e.g. TIMESERIES_CONSUMPTION per day.
4. `variables` (SpinalDateValue[], optional, one or more) — The variables the energy depends on, one series per input, in the order the baseline learned them (e.g. degree-days, then the day type).

Parameters:
- `reportingStart` (string, optional) — The first day of the reporting period: "2026-01-01"… Default: the end of the baseline period.
- `reportingEnd` (string, optional) — The day after the reporting period ends. Default: none, it goes on.
- `nonRoutineAdjustment` (number, optional, default 0) — Energy added to the adjusted baseline of each interval tracked (default 0; negative to remove): a change the variables do not account for.
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the days and months follow: "local" (the server's, default) or "utc".

## IPMVP_SAVINGS

Savings (IPMVP) · French label in the builder: « Économies (IPMVP) »

`IPMVP_SAVINGS(ledger: object | string) → number`

Totals a savings ledger (IPMVP_TRACK_SAVINGS) over a range of the reporting period. "result": "savings" (default: avoided energy, adjusted baseline − measured; positive when energy was saved), "percent" (of the adjusted baseline), "adjustedBaseline", "measured", "uncertainty" (of the savings, in energy, at "confidence"), "uncertaintyPercent" (that uncertainty as a % of the savings: Guideline 14 asks for less than 50 % at 68 % confidence) or "intervals" (how many were tracked). "range": "all" (default: cumulative since the start of the reporting period), "last" (the last interval), "currentMonth", "previousMonth", "currentYear", "previousYear" (calendar, at the run's time). The uncertainty follows Guideline 14 (Annex B): t × 1.26 × CV(RMSE) × √((n/n′)·(1 + 2/n′)/m) × adjusted baseline, n′ correcting for the autocorrelation of daily or hourly residuals. No interval in the range: the block fails unless defaultOnEmpty is set.

Inputs, in this order:
1. `ledger` (object | string) — The ledger, from IPMVP_TRACK_SAVINGS or LOAD_PREDICTIVE_MODEL.

Parameters:
- `result` (string, optional, one of "savings", "percent", "adjustedBaseline", "measured", "uncertainty", "uncertaintyPercent", "intervals", default "savings") — What to give: "savings" (default), "percent", "adjustedBaseline", "measured", "uncertainty", "uncertaintyPercent" or "intervals".
- `range` (string, optional, one of "all", "last", "currentMonth", "previousMonth", "currentYear", "previousYear", default "all") — Which intervals: "all" (default, since the start of the reporting period), "last", "currentMonth", "previousMonth", "currentYear" or "previousYear".
- `from` (string, optional) — Only the intervals from this day: "2026-03-01"… (within the range).
- `to` (string, optional) — Only the intervals before this day (within the range).
- `confidence` (number, optional, default 0.68) — The confidence of the uncertainty, 0 to 1 (default 0.68, Guideline 14's; 0.9 is common in IPMVP reports).
- `defaultOnEmpty` (number, optional) — Value to return when the range has no interval (or the result cannot be told: a percentage of 0). If omitted, the block fails.
