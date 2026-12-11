<!-- Generated from the module by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->
# Predictive maintenance (PREDICTIVE)

Trends, time left before a limit, anomalies, and models that learn the normal behaviour of an equipment.

## TIMESERIES_TREND

Trend · French label in the builder: « Tendance »

`TIMESERIES_TREND(series: SpinalDateValue[]) → number`

The slope of a timeseries: how much its value changes per hour, day (default) or week, from the line fitted through its points. Positive when it rises. Use a window long enough to see the drift, and resample it per day (TIMESERIES_RESAMPLE "1d") when the measure follows a daily cycle. Fewer than 2 points, or none apart in time, have no slope: the block fails unless defaultOnEmpty is set.

Inputs, in this order:
1. `series` (SpinalDateValue[]) — The timeseries ({ date, value }[]) whose trend to measure.

Parameters:
- `unit` (string, optional, one of "hour", "day", "week", default "day") — The time unit of the slope, horizon or remaining time: "hour", "day" (default) or "week".
- `method` (string, optional, one of "least-squares", "theil-sen", default "theil-sen") — How the line is fitted: "theil-sen" (default — the median of the slopes between pairs of points, which a few aberrant readings do not move) or "least-squares" (the usual regression line).
- `defaultOnEmpty` (number, optional) — Value to return when the series has fewer than 2 points (e.g. 0: no trend). If omitted, the block fails.

## TIMESERIES_FORECAST

Forecast · French label in the builder: « Prévision »

`TIMESERIES_FORECAST(series: SpinalDateValue[]) → number`

The value the trend of a timeseries reaches "horizon" hours, days (default) or weeks after the run's time — the line fitted through its points, extended. A straight-line forecast: right for a slow drift (fouling, wear, a counter), not for a measure with a daily cycle (resample it per day first). Fewer than 2 points: the block fails unless defaultOnEmpty is set.

Inputs, in this order:
1. `series` (SpinalDateValue[]) — The timeseries ({ date, value }[]) to extend.

Parameters:
- `horizon` (number, required) — How far after the run's time, in "unit" (0: the trend's value now).
- `unit` (string, optional, one of "hour", "day", "week", default "day") — The time unit of the slope, horizon or remaining time: "hour", "day" (default) or "week".
- `method` (string, optional, one of "least-squares", "theil-sen", default "theil-sen") — How the line is fitted: "theil-sen" (default — the median of the slopes between pairs of points, which a few aberrant readings do not move) or "least-squares" (the usual regression line).
- `defaultOnEmpty` (number, optional) — Value to return when the series has fewer than 2 points. If omitted, the block fails.

## TIMESERIES_TIME_TO_THRESHOLD

Time Before Limit · French label in the builder: « Temps avant une limite »

`TIMESERIES_TIME_TO_THRESHOLD(series: SpinalDateValue[]) → number`

Remaining useful life: how long, from the run's time, until the trend of a timeseries reaches a limit — e.g. the days before a filter's pressure drop reaches the clogging threshold, or before a counter reaches its service interval. The trend is the line fitted through the points (see TIMESERIES_TREND). "direction" says which way is wear: rising (default — the limit is a maximum) or falling (a minimum). 0 when the trend is at or past the limit; "maxHorizon" when it does not reach it within that time — flat, moving away, too slow, or a fit poorer than "minR2" — so that LESS_THAN on the result always gives an answer. Fewer than 2 points: the block fails unless defaultOnEmpty is set. The window must be long enough to see the drift: an endpoint keeps the days of history its « timeSeries maxDay » attribute says.

Inputs, in this order:
1. `series` (SpinalDateValue[]) — The timeseries ({ date, value }[]) whose trend to extend.

Parameters:
- `threshold` (number, required) — The limit, in the measure's unit.
- `direction` (string, optional, one of "rising", "falling", default "rising") — "rising" (default): wear makes the value rise toward the limit. "falling": it makes it fall toward it.
- `unit` (string, optional, one of "hour", "day", "week", default "day") — The time unit of the slope, horizon or remaining time: "hour", "day" (default) or "week".
- `maxHorizon` (number, optional, default 365) — The longest time looked ahead, in "unit" (default 365): what the block gives when the trend does not reach the limit within it.
- `minR2` (number, optional, default 0) — The trend is trusted only when the line explains at least this share of the variance (0 to 1; default 0: always). Below, the block gives maxHorizon.
- `method` (string, optional, one of "least-squares", "theil-sen", default "theil-sen") — How the line is fitted: "theil-sen" (default — the median of the slopes between pairs of points, which a few aberrant readings do not move) or "least-squares" (the usual regression line).
- `defaultOnEmpty` (number, optional) — Value to return when the series has fewer than 2 points. If omitted, the block fails.

## TIMESERIES_ANOMALY_SCORE

Anomaly Score (window) · French label in the builder: « Score d'anomalie (fenêtre) »

`TIMESERIES_ANOMALY_SCORE(series: SpinalDateValue[]) → number`

How unusual the last readings of a timeseries are next to the rest of its window, with no model to learn: (recent − usual) / spread, in standard deviations — 0 is usual, beyond ±3 rare. "recent" is the end of the window scored (e.g. "1h": the mean of the last hour), the last point by default; the rest of the window is the usual. "robust" (default) takes the median and the median absolute deviation, which the anomalies themselves do not move. Signed: positive when higher than usual (ABS for both ways). For a measure with a daily or weekly rhythm, a learned baseline (LEARN_BASELINE, MODEL_ANOMALY_SCORE) compares each hour with the same hour. Fewer than 3 usual points: the block fails unless defaultOnEmpty is set.

Inputs, in this order:
1. `series` (SpinalDateValue[]) — The window ({ date, value }[]): its usual part, then the recent part.

Parameters:
- `recent` (string, optional) — The end of the window that is scored: "15m", "1h"… Default: the last point only.
- `method` (string, optional, one of "robust", "zscore", default "robust") — "robust" (median and median absolute deviation, default) or "zscore" (mean and standard deviation).
- `minStd` (number, optional) — The smallest spread taken, in the measure's unit — e.g. the sensor's resolution, so that a very steady measure does not score huge on a tiny change.
- `defaultOnEmpty` (number, optional) — Value to return when the window has fewer than 3 points before the recent part. If omitted, the block fails.

## LOAD_PREDICTIVE_MODEL

Load Model · French label in the builder: « Charger un modèle »

`LOAD_PREDICTIVE_MODEL(node: SpinalNode) → object`

Reads a model kept in an attribute of a node (by SAVE_PREDICTIVE_MODEL) — or nothing (null) when the node has none yet, which the learning blocks take as « start from scratch ». Wire it to LEARN_BASELINE / LEARN_REGRESSION to go on learning, or to MODEL_ANOMALY_SCORE / MODEL_EXPECTED_VALUE to use it. It also reads an IPMVP baseline (IPMVP_LEARN_BASELINE) and a savings ledger (IPMVP_TRACK_SAVINGS). Fails when the attribute holds something else than a model: delete the attribute to start again.

Inputs, in this order:
1. `node` (SpinalNode) — The node the model is kept on — usually the equipment.

Parameters:
- `categoryName` (string, optional, default "Maintenance prédictive") — The attribute category the model is kept in. Default « Maintenance prédictive ».
- `label` (string, required) — The attribute holding the model — one per model, e.g. « Modèle température de soufflage ».

In a replay: runs, but reads today's value for every past run — it has no history.

## SAVE_PREDICTIVE_MODEL

Save Model · French label in the builder: « Enregistrer un modèle »

`SAVE_PREDICTIVE_MODEL(node: SpinalNode, model: object | string) → object`

Keeps a model in an attribute of a node, as JSON (created when missing) — written only when it changed. Learning again and saving every run keeps the model up to date; a model is a few kB at most (a baseline per hour of the week is 168 values). It also keeps an IPMVP baseline and a savings ledger (about 13 kB a year of daily intervals). A simulation does not save it, nor does a replay preview; a catch-up (« Rejouer » → « Rattrapage ») saves it run after run, so a model learns from the history the building already has. Returns the model.

Inputs, in this order:
1. `node` (SpinalNode) — The node to keep the model on — usually the equipment.
2. `model` (object | string) — The model, from LEARN_BASELINE, LEARN_REGRESSION or IPMVP_LEARN_BASELINE — or a ledger from IPMVP_TRACK_SAVINGS.

Parameters:
- `categoryName` (string, optional, default "Maintenance prédictive") — The attribute category the model is kept in. Default « Maintenance prédictive ».
- `label` (string, required) — The attribute holding the model — one per model, e.g. « Modèle température de soufflage ».

In a replay: undefined

## LEARN_BASELINE

Learn Normal Behaviour · French label in the builder: « Apprendre le comportement normal »

`LEARN_BASELINE(model: object | string, series: SpinalDateValue[]) → object`

Learns the normal behaviour of a measure: its usual value and spread for each hour of the week (default), of the day, or overall. The points are averaged per "interval" first; only the intervals over at the run's time and not learned yet are taken, so a run reading an overlapping window learns nothing twice. Old intervals weigh less and less ("halfLifeDays"), so the baseline follows the seasons; a value far from its hour's normal ("clampZ") is learned as if it were at that distance, so a fault does not become the norm. Wire the model from LOAD_PREDICTIVE_MODEL (nothing the first time), then save the output with SAVE_PREDICTIVE_MODEL. An hour of the week is known after about 10 intervals — two to three weeks of history at 15 min with "hourOfWeek"; a longer window at the first run learns from what the endpoint keeps. Changing the seasonality, interval or time zone starts a new model.

Inputs, in this order:
1. `model` (object | string) — The model learned so far (LOAD_PREDICTIVE_MODEL): nothing to start from scratch.
2. `series` (SpinalDateValue[]) — The measure's points to learn ({ date, value }[]), e.g. GET_ENDPOINT_TIMESERIES over the last day.

Parameters:
- `seasonality` (string, optional, one of "none", "hourOfDay", "hourOfWeek", default "hourOfWeek") — What "normal" depends on: "hourOfWeek" (default — weekdays and weekends apart), "hourOfDay", or "none" (one normal value).
- `interval` (string, optional, default "15m") — The points are averaged per interval before learning: "15m" (default), "1h"… The same interval is used to score.
- `halfLifeDays` (number, optional, default 30) — After this many days an interval weighs half as much (default 30); 0: it weighs as much forever.
- `clampZ` (number, optional, default 4) — A value farther than this many standard deviations from its hour's normal is learned at that distance (default 4); 0: learned as is.
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the intervals and hours follow: "local" (the server's, default) or "utc".

## LEARN_REGRESSION

Learn Expected Behaviour · French label in the builder: « Apprendre le comportement attendu »

`LEARN_REGRESSION(model: object | string, target: SpinalDateValue[], ...measures: SpinalDateValue[]) → object`

Learns how a measure depends on others — an expected-behaviour model: e.g. a fan's power from its speed, a chiller's power from its load and the outdoor temperature. A linear regression: target ≈ a + b₁·measure₁ + b₂·measure₂…; what it does not explain is the residual, and its usual spread is learned too. When the equipment wears, the same conditions take more power: MODEL_ANOMALY_SCORE sees the residual grow. The series are averaged per "interval" and paired by interval; only the intervals over at the run's time and not learned yet are taken. Old intervals weigh less and less ("halfLifeDays"). Wire the model from LOAD_PREDICTIVE_MODEL (nothing the first time), the target series, then one series per measure; save the output with SAVE_PREDICTIVE_MODEL. Its coefficients are known once it has more intervals than measures + 1.

Inputs, in this order:
1. `model` (object | string) — The model learned so far (LOAD_PREDICTIVE_MODEL): nothing to start from scratch.
2. `target` (SpinalDateValue[]) — The measure to explain ({ date, value }[]), e.g. the power.
3. `measures` (SpinalDateValue[], one or more) — The measures that explain it, one series per input.

Parameters:
- `interval` (string, optional, default "15m") — The series are averaged and paired per interval: "15m" (default), "1h", "1d"… or "month".
- `halfLifeDays` (number, optional, default 30) — After this many days an interval weighs half as much (default 30); 0: it weighs as much forever.
- `timezone` (string, optional, one of "local", "utc", default "local") — The clock the intervals and hours follow: "local" (the server's, default) or "utc".

## MODEL_ANOMALY_SCORE

Anomaly Score (model) · French label in the builder: « Score d'anomalie (modèle) »

`MODEL_ANOMALY_SCORE(model: object | string, actual: SpinalDateValue[] | number | string, ...measures?: SpinalDateValue[] | number | string) → number`

How far a measure is from what a learned model expects, in standard deviations: 0 is normal, beyond ±3 rare, signed (positive: higher than expected; ABS for both ways). With a baseline (LEARN_BASELINE): the actual value against the normal of its hour. With a regression (LEARN_REGRESSION): the actual value against the one expected from the measures, wired after it in the same order as when learning. The actual value is a number (scored at the run's time) or a series, averaged per the model's interval and scored interval by interval, then "reduce"d: the mean (default — a lasting drift, not one odd reading), the last, or the farthest from 0. 0 while the model does not know yet (fewer than "minSamples" intervals for that hour, or in all).

Inputs, in this order:
1. `model` (object | string) — The learned model (LOAD_PREDICTIVE_MODEL, or a learning block).
2. `actual` (SpinalDateValue[] | number | string) — The measure: a value, or its recent series.
3. `measures` (SpinalDateValue[] | number | string, optional, one or more) — Regression only: the measures that explain it, in the order learned — series with a series, values with a value.

Parameters:
- `reduce` (string, optional, one of "mean", "last", "maxAbs", default "mean") — For a series: "mean" of the interval scores (default), "last", or "maxAbs" (the farthest from 0).
- `minSamples` (number, optional, default 10) — Intervals the model must have learned (for that hour, with a baseline) before it scores (default 10). Before: 0.
- `minStd` (number, optional) — The smallest spread taken, in the measure's unit — e.g. the sensor's resolution, so that a very steady measure does not score huge on a tiny change.

## MODEL_EXPECTED_VALUE

Expected Value (model) · French label in the builder: « Valeur attendue (modèle) »

`MODEL_EXPECTED_VALUE(model: object | string, ...measures?: SpinalDateValue[] | number | string) → number`

The value a learned model expects: with a baseline, the normal value of the run's hour; with a regression, the value expected from the measures wired after the model (values, or series whose last point is taken), in the order learned. E.g. to record the expected power next to the actual one, for a chart. When the model does not know yet (that hour never learned, no coefficients yet): the block fails unless defaultOnEmpty is set.

Inputs, in this order:
1. `model` (object | string) — The learned model (LOAD_PREDICTIVE_MODEL, or a learning block).
2. `measures` (SpinalDateValue[] | number | string, optional, one or more) — Regression only: the measures, in the order learned.

Parameters:
- `minSamples` (number, optional, default 1) — Baseline: intervals the hour must have learned to give its value (default 1).
- `defaultOnEmpty` (number, optional) — Value to return when the model does not know yet. If omitted, the block fails.
