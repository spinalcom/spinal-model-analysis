/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { attributeService } from 'spinal-env-viewer-plugin-documentation-service';
import { AlgorithmDefinition, AlgorithmRunContext, AlgorithmRunResult, AlgorithmParams, createAlgorithm } from './core';
import { withKeyLock } from '../../services/concurrency';
import {
  AGGREGATES,
  DAY_MS,
  FILLS,
  FIT_METHODS,
  HOUR_MS,
  LearnedModel,
  REDUCES,
  SEASONALITIES,
  TimeZoneMode,
  WEEK_MS,
  alignRows,
  baselineAt,
  centerAndSpread,
  choiceParam,
  fitLine,
  isSeries,
  learnBaseline,
  learnRegression,
  numberParam,
  parseDuration,
  periodsOf,
  readModel,
  regressionAggregates,
  reduceScores,
  regressionAt,
  resample,
  toPoints,
  toValue,
  valueOnLine,
  zScore,
} from './learning';

/**
 * Predictive maintenance: what the history of a measure says about what comes next.
 *
 * - On a window, no memory: TIMESERIES_TREND, TIMESERIES_FORECAST, TIMESERIES_TIME_TO_THRESHOLD
 *   (how long before a limit — e.g. a filter clogging), TIMESERIES_ANOMALY_SCORE (the last
 *   readings against the rest of the window). TIMESERIES_RESAMPLE (listed with the timeseries)
 *   puts a series on regular intervals first.
 * - Learned models, kept in an attribute of the equipment: LEARN_BASELINE (the normal value per
 *   hour of the week), LEARN_REGRESSION (the value expected from other measures), read back by
 *   MODEL_ANOMALY_SCORE and MODEL_EXPECTED_VALUE; LOAD_PREDICTIVE_MODEL and SAVE_PREDICTIVE_MODEL
 *   keep them. Learning takes only the points not learned yet: a run costs what it reads.
 */

const isSpinalNode = (value: unknown): value is SpinalNode<any> =>
  Boolean(value) && typeof value === 'object' && typeof (value as SpinalNode<any>).getId === 'function';

const TIME_UNITS = ['hour', 'day', 'week'] as const;
type TimeUnit = (typeof TIME_UNITS)[number];
const UNIT_MS: Record<TimeUnit, number> = { hour: HOUR_MS, day: DAY_MS, week: WEEK_MS };
const ZONES: readonly TimeZoneMode[] = ['local', 'utc'];

const referenceTimeOf = (context?: AlgorithmRunContext): number => context?.execution?.referenceTime ?? Date.now();

/** No usable points: the block's `defaultOnEmpty`, else an error naming what is missing. */
function onEmpty(params: AlgorithmParams | undefined, name: string, what: string): number {
  const fallback = params?.defaultOnEmpty;
  if (fallback === undefined || fallback === null || String(fallback).trim() === '') {
    throw new Error(`${name}: ${what} — set "defaultOnEmpty" to return a value instead`);
  }
  return numberParam(fallback, 'defaultOnEmpty', 0);
}

const DEFAULT_ON_EMPTY = (what: string) => ({
  name: 'defaultOnEmpty',
  type: 'number',
  description: `Value to return when ${what}. If omitted, the block fails.`,
  required: false,
});

const UNIT_PARAM = {
  name: 'unit',
  type: 'string',
  description: 'The time unit of the slope, horizon or remaining time: "hour", "day" (default) or "week".',
  options: [...TIME_UNITS],
  default: 'day',
  required: false,
};

const METHOD_PARAM = {
  name: 'method',
  type: 'string',
  description:
    'How the line is fitted: "theil-sen" (default — the median of the slopes between pairs of points, which ' +
    'a few aberrant readings do not move) or "least-squares" (the usual regression line).',
  options: [...FIT_METHODS],
  default: 'theil-sen',
  required: false,
};

const TIMEZONE_PARAM = {
  name: 'timezone',
  type: 'string',
  description: 'The clock the intervals and hours follow: "local" (the server\'s, default) or "utc".',
  options: [...ZONES],
  default: 'local',
  required: false,
};

const MODEL_STORE_PARAMS = [
  {
    name: 'categoryName',
    type: 'string',
    description: 'The attribute category the model is kept in. Default « Maintenance prédictive ».',
    default: 'Maintenance prédictive',
    required: false,
  },
  {
    name: 'label',
    type: 'string',
    description: 'The attribute holding the model — one per model, e.g. « Modèle température de soufflage ».',
    required: true,
  },
];

const DEFAULT_MODEL_CATEGORY = 'Maintenance prédictive';

function modelAttribute(params: AlgorithmParams | undefined, name: string): { categoryName: string; label: string } {
  const categoryName = String(params?.categoryName ?? '').trim() || DEFAULT_MODEL_CATEGORY;
  const label = String(params?.label ?? '').trim();
  if (!label) throw new Error(`${name}: missing "label" — the attribute that holds the model`);
  return { categoryName, label };
}

/** The value of a measure for a prediction: a number, or the last point of a series. */
function lastValue(value: unknown, label: string): number {
  if (isSeries(value)) {
    const points = toPoints(value, label);
    if (points.length === 0) throw new Error(`${label}: the series is empty`);
    return points[points.length - 1].value;
  }
  return toValue(value, label);
}

/** The fitted line of a block's series, with its parameters read. */
function fitOf(input: unknown, params: AlgorithmParams | undefined, name: string) {
  const points = toPoints(input, name);
  const method = choiceParam(params?.method, 'method', FIT_METHODS, 'theil-sen');
  const unitMs = UNIT_MS[choiceParam(params?.unit, 'unit', TIME_UNITS, 'day')];
  return { fit: fitLine(points, method), unitMs, points };
}

/** The score of the actual value(s) against a learned model (see MODEL_ANOMALY_SCORE). */
function scoreAgainstModel(model: LearnedModel, actual: unknown, measures: unknown[], params: AlgorithmParams | undefined, referenceTime: number): number {
  const name = 'MODEL_ANOMALY_SCORE';
  const minSamples = numberParam(params?.minSamples, 'minSamples', 10);
  const minStd = numberParam(params?.minStd, 'minStd', 0);
  const reduce = choiceParam(params?.reduce, 'reduce', REDUCES, 'mean');

  if (model.model === 'savings') throw new Error(`${name}: a savings ledger is not a model — wire a model learned by LEARN_BASELINE, LEARN_REGRESSION or IPMVP_LEARN_BASELINE`);
  if (model.model === 'baseline') {
    const intervalMs = parseDuration(model.interval, 'interval');
    if (measures.length > 0) throw new Error(`${name}: a baseline takes no measures — wire the model and the actual value only`);
    const scoreAt = (value: number, t: number): number | undefined => {
      const expected = baselineAt(model, t, minSamples);
      return expected ? zScore(value, expected.mean, expected.std, minStd) : undefined;
    };
    if (isSeries(actual)) {
      const scores = resample(toPoints(actual, name), intervalMs, 'mean', model.timezone)
        .map((interval) => scoreAt(interval.value, interval.date))
        .filter((s): s is number => s !== undefined);
      return reduceScores(scores, reduce);
    }
    return scoreAt(toValue(actual, `${name} actual`), referenceTime) ?? 0;
  }

  // A regression: the residual over its usual spread.
  if (measures.length !== model.features) {
    throw new Error(`${name}: the model was learned from ${model.features} measure(s), ${measures.length} wired`);
  }
  if (!model.coefficients || model.residualStd === null || model.weight < minSamples) return 0;
  const residualScore = (value: number, xs: number[]): number =>
    zScore(value - (regressionAt(model, xs) as number), 0, model.residualStd as number, minStd);
  if (isSeries(actual)) {
    if (!measures.every(isSeries)) throw new Error(`${name}: with a series as the actual value, the measures must be series too`);
    const periods = periodsOf(model.interval, model.timezone);
    const rows = alignRows([toPoints(actual, name), ...measures.map((m) => toPoints(m, name))], periods, model.timezone, undefined, { aggregates: regressionAggregates(model) });
    return reduceScores(rows.map((row) => residualScore(row.values[0], row.values.slice(1))), reduce);
  }
  return residualScore(toValue(actual, `${name} actual`), measures.map((m, i) => lastValue(m, `${name} measure ${i + 1}`)));
}

export const PREDICTIVE_ALGORITHMS: AlgorithmDefinition[] = [
  createAlgorithm({
    name: 'TIMESERIES_RESAMPLE',
    category: 'TIMESERIES',
    description:
      'Puts a timeseries on regular intervals — one point per interval, dated at its start: the mean (default), ' +
      'min, max, sum, first, last value or the count of the points in it. Intervals that divide a day ("15m", "1h") ' +
      'start at midnight, whole days at midnight, whole weeks on a Monday and months on their first day. Use it before a trend over weeks ' +
      '(the daily mean hides the daily cycle) or to compare series read at different rates. "fill" gives a value to ' +
      'the intervals without points: none (they are left out, default), the previous value, or zero.',
    inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'The timeseries ({ date, value }[]) to resample.', required: true }],
    outputType: 'SpinalDateValue[]',
    parameters: [
      { name: 'interval', type: 'string', description: 'The length of an interval: "15m", "1h", "1d", "1w"… (a number is minutes), or calendar months: "month", "3mo" (quarters), "12mo" (years).', required: true },
      { name: 'aggregate', type: 'string', description: 'The value of an interval, from its points: mean (default), min, max, sum, first, last or count.', options: [...AGGREGATES], default: 'mean', required: false },
      { name: 'fill', type: 'string', description: 'Intervals without points: "none" leaves them out (default), "previous" repeats the value before, "zero" gives 0.', options: [...FILLS], default: 'none', required: false },
      TIMEZONE_PARAM,
    ],
    keywords: ['rééchantillonner', 'agréger', 'aggregate', 'downsample', 'moyenne horaire', 'moyenne journalière', 'daily', 'hourly', 'bucket', 'grille'],
    run: async (input, params): AlgorithmRunResult => {
      const aggregate = choiceParam(params?.aggregate, 'aggregate', AGGREGATES, 'mean');
      const fill = choiceParam(params?.fill, 'fill', FILLS, 'none');
      const zone = choiceParam(params?.timezone, 'timezone', ZONES, 'local');
      const periods = periodsOf(params?.interval, zone);
      return resample(toPoints(input, 'TIMESERIES_RESAMPLE'), periods, aggregate, zone, fill) as any;
    },
  }),

  createAlgorithm({
    name: 'TIMESERIES_TREND',
    description:
      'The slope of a timeseries: how much its value changes per hour, day (default) or week, from the line fitted ' +
      'through its points. Positive when it rises. Use a window long enough to see the drift, and resample it per day ' +
      '(TIMESERIES_RESAMPLE "1d") when the measure follows a daily cycle. Fewer than 2 points, or none apart in time, ' +
      'have no slope: the block fails unless defaultOnEmpty is set.',
    inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'The timeseries ({ date, value }[]) whose trend to measure.', required: true }],
    outputType: 'number',
    parameters: [UNIT_PARAM, METHOD_PARAM, DEFAULT_ON_EMPTY('the series has fewer than 2 points (e.g. 0: no trend)')],
    keywords: ['tendance', 'pente', 'slope', 'dérive', 'drift', 'régression linéaire', 'linear regression', 'dégradation', 'maintenance prédictive'],
    run: async (input, params): AlgorithmRunResult => {
      const { fit, unitMs } = fitOf(input, params, 'TIMESERIES_TREND');
      if (!fit) return onEmpty(params, 'TIMESERIES_TREND', 'fewer than 2 points to fit a trend');
      return fit.slope * unitMs;
    },
  }),

  createAlgorithm({
    name: 'TIMESERIES_FORECAST',
    description:
      'The value the trend of a timeseries reaches "horizon" hours, days (default) or weeks after the run\'s time — ' +
      'the line fitted through its points, extended. A straight-line forecast: right for a slow drift (fouling, wear, ' +
      'a counter), not for a measure with a daily cycle (resample it per day first). Fewer than 2 points: the block ' +
      'fails unless defaultOnEmpty is set.',
    inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'The timeseries ({ date, value }[]) to extend.', required: true }],
    outputType: 'number',
    parameters: [
      { name: 'horizon', type: 'number', description: 'How far after the run\'s time, in "unit" (0: the trend\'s value now).', required: true },
      UNIT_PARAM,
      METHOD_PARAM,
      DEFAULT_ON_EMPTY('the series has fewer than 2 points'),
    ],
    keywords: ['prévision', 'prédire', 'predict', 'extrapoler', 'extrapolate', 'futur', 'future', 'maintenance prédictive'],
    run: async (input, params, context): AlgorithmRunResult => {
      const { fit, unitMs } = fitOf(input, params, 'TIMESERIES_FORECAST');
      const horizon = numberParam(params?.horizon, 'horizon', NaN);
      if (Number.isNaN(horizon)) throw new Error('TIMESERIES_FORECAST: missing "horizon"');
      if (!fit) return onEmpty(params, 'TIMESERIES_FORECAST', 'fewer than 2 points to fit a trend');
      return valueOnLine(fit, referenceTimeOf(context) + horizon * unitMs);
    },
  }),

  createAlgorithm({
    name: 'TIMESERIES_TIME_TO_THRESHOLD',
    description:
      'Remaining useful life: how long, from the run\'s time, until the trend of a timeseries reaches a limit — e.g. ' +
      'the days before a filter\'s pressure drop reaches the clogging threshold, or before a counter reaches its ' +
      'service interval. The trend is the line fitted through the points (see TIMESERIES_TREND). "direction" says ' +
      'which way is wear: rising (default — the limit is a maximum) or falling (a minimum). 0 when the trend is at ' +
      'or past the limit; "maxHorizon" when it does not reach it within that time — flat, moving away, too slow, ' +
      'or a fit poorer than "minR2" — so that LESS_THAN on the result always gives an answer. Fewer than 2 points: ' +
      'the block fails unless defaultOnEmpty is set. The window must be long enough to see the drift: an endpoint ' +
      'keeps the days of history its « timeSeries maxDay » attribute says.',
    inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'The timeseries ({ date, value }[]) whose trend to extend.', required: true }],
    outputType: 'number',
    parameters: [
      { name: 'threshold', type: 'number', description: 'The limit, in the measure\'s unit.', required: true },
      { name: 'direction', type: 'string', description: '"rising" (default): wear makes the value rise toward the limit. "falling": it makes it fall toward it.', options: ['rising', 'falling'], default: 'rising', required: false },
      UNIT_PARAM,
      { name: 'maxHorizon', type: 'number', description: 'The longest time looked ahead, in "unit" (default 365): what the block gives when the trend does not reach the limit within it.', default: 365, required: false },
      { name: 'minR2', type: 'number', description: 'The trend is trusted only when the line explains at least this share of the variance (0 to 1; default 0: always). Below, the block gives maxHorizon.', default: 0, required: false },
      METHOD_PARAM,
      DEFAULT_ON_EMPTY('the series has fewer than 2 points'),
    ],
    keywords: ['RUL', 'durée de vie restante', 'remaining useful life', 'temps restant', 'échéance', 'colmatage', 'encrassement', 'clogging', 'filtre', 'filter', 'usure', 'wear', 'seuil', 'maintenance prédictive'],
    run: async (input, params, context): AlgorithmRunResult => {
      const name = 'TIMESERIES_TIME_TO_THRESHOLD';
      const threshold = numberParam(params?.threshold, 'threshold', NaN);
      if (Number.isNaN(threshold)) throw new Error(`${name}: missing "threshold"`);
      const rising = choiceParam(params?.direction, 'direction', ['rising', 'falling'], 'rising') === 'rising';
      const maxHorizon = numberParam(params?.maxHorizon, 'maxHorizon', 365);
      const minR2 = numberParam(params?.minR2, 'minR2', 0);
      const { fit, unitMs } = fitOf(input, params, name);
      if (!fit) return onEmpty(params, name, 'fewer than 2 points to fit a trend');

      const now = referenceTimeOf(context);
      const gap = rising ? threshold - valueOnLine(fit, now) : valueOnLine(fit, now) - threshold;
      if (gap <= 0) return 0;
      if (fit.r2 < minR2) return maxHorizon;
      const speed = (rising ? fit.slope : -fit.slope) * unitMs; // toward the limit, per unit
      if (!(speed > 0)) return maxHorizon;
      return Math.min(maxHorizon, gap / speed);
    },
  }),

  createAlgorithm({
    name: 'TIMESERIES_ANOMALY_SCORE',
    description:
      'How unusual the last readings of a timeseries are next to the rest of its window, with no model to learn: ' +
      '(recent − usual) / spread, in standard deviations — 0 is usual, beyond ±3 rare. "recent" is the end of the ' +
      'window scored (e.g. "1h": the mean of the last hour), the last point by default; the rest of the window is ' +
      'the usual. "robust" (default) takes the median and the median absolute deviation, which the anomalies ' +
      'themselves do not move. Signed: positive when higher than usual (ABS for both ways). For a measure with a ' +
      'daily or weekly rhythm, a learned baseline (LEARN_BASELINE, MODEL_ANOMALY_SCORE) compares each hour with the ' +
      'same hour. Fewer than 3 usual points: the block fails unless defaultOnEmpty is set.',
    inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'The window ({ date, value }[]): its usual part, then the recent part.', required: true }],
    outputType: 'number',
    parameters: [
      { name: 'recent', type: 'string', description: 'The end of the window that is scored: "15m", "1h"… Default: the last point only.', required: false },
      { name: 'method', type: 'string', description: '"robust" (median and median absolute deviation, default) or "zscore" (mean and standard deviation).', options: ['robust', 'zscore'], default: 'robust', required: false },
      { name: 'minStd', type: 'number', description: 'The smallest spread taken, in the measure\'s unit — e.g. the sensor\'s resolution, so that a very steady measure does not score huge on a tiny change.', required: false },
      DEFAULT_ON_EMPTY('the window has fewer than 3 points before the recent part'),
    ],
    keywords: ['anomalie', 'anomaly', 'aberrant', 'outlier', 'z-score', 'écart-type', 'inhabituel', 'unusual', 'détection', 'detection', 'maintenance prédictive'],
    run: async (input, params): AlgorithmRunResult => {
      const name = 'TIMESERIES_ANOMALY_SCORE';
      const points = toPoints(input, name);
      const robust = choiceParam(params?.method, 'method', ['robust', 'zscore'], 'robust') === 'robust';
      const minStd = numberParam(params?.minStd, 'minStd', 0);
      if (points.length === 0) return onEmpty(params, name, 'the series is empty');

      const recentMs = params?.recent !== undefined && String(params.recent).trim() !== '' ? parseDuration(params.recent, 'recent') : 0;
      const last = points[points.length - 1].date;
      const split = recentMs > 0 ? points.findIndex((p) => p.date > last - recentMs) : points.length - 1;
      const usual = points.slice(0, split).map((p) => p.value);
      const recent = points.slice(split).map((p) => p.value);
      if (usual.length < 3) return onEmpty(params, name, `${usual.length} point(s) before the recent part, at least 3 needed`);

      const { center, spread } = centerAndSpread(usual, robust);
      const recentValue = recent.reduce((a, b) => a + b, 0) / recent.length;
      return zScore(recentValue, center, spread, minStd);
    },
  }),

  createAlgorithm({
    name: 'LOAD_PREDICTIVE_MODEL',
    replay: 'present',
    description:
      'Reads a model kept in an attribute of a node (by SAVE_PREDICTIVE_MODEL) — or nothing (null) when the node has ' +
      'none yet, which the learning blocks take as « start from scratch ». Wire it to LEARN_BASELINE / ' +
      'LEARN_REGRESSION to go on learning, or to MODEL_ANOMALY_SCORE / MODEL_EXPECTED_VALUE to use it. It also reads ' +
      'an IPMVP baseline (IPMVP_LEARN_BASELINE) and a savings ledger (IPMVP_TRACK_SAVINGS). Fails when the ' +
      'attribute holds something else than a model: delete the attribute to start again.',
    inputs: [{ name: 'node', types: ['SpinalNode'], description: 'The node the model is kept on — usually the equipment.', required: true }],
    outputType: 'object',
    parameters: MODEL_STORE_PARAMS,
    keywords: ['modèle', 'model', 'charger', 'load', 'lire', 'apprentissage', 'machine learning', 'ML', 'IA', 'AI', 'maintenance prédictive', 'IPMVP', 'baseline', 'référence', 'registre', 'ledger', 'économies', 'savings'],
    run: async (input, params): AlgorithmRunResult => {
      const name = 'LOAD_PREDICTIVE_MODEL';
      if (!isSpinalNode(input)) throw new Error(`${name}: expected a node`);
      const { categoryName, label } = modelAttribute(params, name);
      let attribute: any = -1;
      try {
        attribute = await attributeService.findOneAttributeInCategory(input, categoryName, label);
      } catch {
        // no such category yet: no model
      }
      if (attribute === -1 || !attribute) return null as any;
      return (readModel(attribute.value?.get(), `${name} « ${label} »`) ?? null) as any;
    },
  }),

  createAlgorithm({
    name: 'SAVE_PREDICTIVE_MODEL',
    // What the learning blocks keep only grows (intervals not learned yet, ledger rows by interval):
    // a catch-up replay saves it run after run, and so learns from the building's history.
    replay: 'learn',
    description:
      'Keeps a model in an attribute of a node, as JSON (created when missing) — written only when it changed. ' +
      'Learning again and saving every run keeps the model up to date; a model is a few kB at most (a baseline per ' +
      'hour of the week is 168 values). It also keeps an IPMVP baseline and a savings ledger (about 13 kB a year of ' +
      'daily intervals). A simulation does not save it, nor does a replay preview; a catch-up (« Rejouer » → ' +
      '« Rattrapage ») saves it run after run, so a model learns from the history the building already has. Returns ' +
      'the model.',
    inputs: [
      { name: 'node', types: ['SpinalNode'], description: 'The node to keep the model on — usually the equipment.', required: true },
      { name: 'model', types: ['object', 'string'], description: 'The model, from LEARN_BASELINE, LEARN_REGRESSION or IPMVP_LEARN_BASELINE — or a ledger from IPMVP_TRACK_SAVINGS.', required: true },
    ],
    outputType: 'object',
    parameters: MODEL_STORE_PARAMS,
    keywords: ['modèle', 'model', 'enregistrer', 'save', 'sauvegarder', 'stocker', 'apprentissage', 'machine learning', 'ML', 'IA', 'AI', 'maintenance prédictive', 'IPMVP', 'baseline', 'référence', 'registre', 'ledger', 'économies', 'savings'],
    run: async (input, params): AlgorithmRunResult => {
      const name = 'SAVE_PREDICTIVE_MODEL';
      if (!Array.isArray(input) || input.length < 2) throw new Error(`${name} expects 2 inputs: [node, model]`);
      const [node, raw] = input as unknown[];
      if (!isSpinalNode(node)) throw new Error(`${name}: the first input must be a node`);
      const model = readModel(raw, name);
      if (!model) throw new Error(`${name}: no model to save`);
      const { categoryName, label } = modelAttribute(params, name);
      const text = JSON.stringify(model);
      await withKeyLock(`model|${node.getId().get()}|${categoryName}|${label}`, async () => {
        let current: any = -1;
        try {
          current = await attributeService.findOneAttributeInCategory(node, categoryName, label);
        } catch {
          // no such category yet
        }
        if (current !== -1 && current?.value?.get() === text) return;
        await (attributeService as any).createOrUpdateAttrsAndCategories(node, categoryName, { [label]: text });
      });
      return model as any;
    },
  }),

  createAlgorithm({
    name: 'LEARN_BASELINE',
    description:
      'Learns the normal behaviour of a measure: its usual value and spread for each hour of the week (default), ' +
      'of the day, or overall. The points are averaged per "interval" first; only the intervals over at the run\'s ' +
      'time and not learned yet are taken, so a run reading an overlapping window learns nothing twice. Old ' +
      'intervals weigh less and less ("halfLifeDays"), so the baseline follows the seasons; a value far from its ' +
      'hour\'s normal ("clampZ") is learned as if it were at that distance, so a fault does not become the norm. ' +
      'Wire the model from LOAD_PREDICTIVE_MODEL (nothing the first time), then save the output with ' +
      'SAVE_PREDICTIVE_MODEL. An hour of the week is known after about 10 intervals — two to three weeks of ' +
      'history at 15 min with "hourOfWeek"; a longer window at the first run learns from what the endpoint keeps. ' +
      'Changing the seasonality, interval or time zone starts a new model.',
    inputs: [
      { name: 'model', types: ['object', 'string'], description: 'The model learned so far (LOAD_PREDICTIVE_MODEL): nothing to start from scratch.', required: true },
      { name: 'series', types: ['SpinalDateValue[]'], description: 'The measure\'s points to learn ({ date, value }[]), e.g. GET_ENDPOINT_TIMESERIES over the last day.', required: true },
    ],
    outputType: 'object',
    parameters: [
      { name: 'seasonality', type: 'string', description: 'What "normal" depends on: "hourOfWeek" (default — weekdays and weekends apart), "hourOfDay", or "none" (one normal value).', options: [...SEASONALITIES], default: 'hourOfWeek', required: false },
      { name: 'interval', type: 'string', description: 'The points are averaged per interval before learning: "15m" (default), "1h"… The same interval is used to score.', default: '15m', required: false },
      { name: 'halfLifeDays', type: 'number', description: 'After this many days an interval weighs half as much (default 30); 0: it weighs as much forever.', default: 30, required: false },
      { name: 'clampZ', type: 'number', description: 'A value farther than this many standard deviations from its hour\'s normal is learned at that distance (default 4); 0: learned as is.', default: 4, required: false },
      TIMEZONE_PARAM,
    ],
    keywords: ['apprendre', 'apprentissage', 'learn', 'train', 'entraîner', 'entrainement', 'training', 'normal', 'référence', 'profil', 'profile', 'saisonnalité', 'machine learning', 'ML', 'IA', 'AI', 'maintenance prédictive'],
    run: async (input, params, context): AlgorithmRunResult => {
      const name = 'LEARN_BASELINE';
      if (!Array.isArray(input) || input.length < 2) throw new Error(`${name} expects 2 inputs: [model, series]`);
      const previous = readModel(input[0], `${name} model`);
      if (previous && previous.model !== 'baseline') throw new Error(`${name}: the model given is a ${previous.model}, not a baseline`);
      const interval = String(params?.interval ?? '').trim() || '15m';
      parseDuration(interval, 'interval');
      return learnBaseline(previous, toPoints(input[1], name), {
        seasonality: choiceParam(params?.seasonality, 'seasonality', SEASONALITIES, 'hourOfWeek'),
        timezone: choiceParam(params?.timezone, 'timezone', ZONES, 'local'),
        interval,
        halfLifeDays: Math.max(0, numberParam(params?.halfLifeDays, 'halfLifeDays', 30)),
        clampZ: Math.max(0, numberParam(params?.clampZ, 'clampZ', 4)),
      }, referenceTimeOf(context)) as any;
    },
  }),

  createAlgorithm({
    name: 'LEARN_REGRESSION',
    description:
      'Learns how a measure depends on others — an expected-behaviour model: e.g. a fan\'s power from its speed, a ' +
      'chiller\'s power from its load and the outdoor temperature. A linear regression: target ≈ a + b₁·measure₁ + ' +
      'b₂·measure₂…; what it does not explain is the residual, and its usual spread is learned too. When the ' +
      'equipment wears, the same conditions take more power: MODEL_ANOMALY_SCORE sees the residual grow. The series ' +
      'are averaged per "interval" and paired by interval; only the intervals over at the run\'s time and not ' +
      'learned yet are taken. Old intervals weigh less and less ("halfLifeDays"). Wire the model from ' +
      'LOAD_PREDICTIVE_MODEL (nothing the first time), the target series, then one series per measure; save the ' +
      'output with SAVE_PREDICTIVE_MODEL. Its coefficients are known once it has more intervals than measures + 1.',
    inputs: [
      { name: 'model', types: ['object', 'string'], description: 'The model learned so far (LOAD_PREDICTIVE_MODEL): nothing to start from scratch.', required: true },
      { name: 'target', types: ['SpinalDateValue[]'], description: 'The measure to explain ({ date, value }[]), e.g. the power.', required: true },
      { name: 'measures', types: ['SpinalDateValue[]'], description: 'The measures that explain it, one series per input.', required: true, variadic: true },
    ],
    outputType: 'object',
    parameters: [
      { name: 'interval', type: 'string', description: 'The series are averaged and paired per interval: "15m" (default), "1h", "1d"… or "month".', default: '15m', required: false },
      { name: 'halfLifeDays', type: 'number', description: 'After this many days an interval weighs half as much (default 30); 0: it weighs as much forever.', default: 30, required: false },
      TIMEZONE_PARAM,
    ],
    keywords: ['régression', 'regression', 'apprendre', 'apprentissage', 'learn', 'train', 'entraîner', 'training', 'modèle attendu', 'expected', 'capteur virtuel', 'virtual sensor', 'rendement', 'efficiency', 'machine learning', 'ML', 'IA', 'AI', 'maintenance prédictive'],
    run: async (input, params, context): AlgorithmRunResult => {
      const name = 'LEARN_REGRESSION';
      if (!Array.isArray(input) || input.length < 3) throw new Error(`${name} expects at least 3 inputs: [model, target, measure…]`);
      const [rawModel, target, ...measures] = input as unknown[];
      const previous = readModel(rawModel, `${name} model`);
      if (previous && previous.model !== 'regression') throw new Error(`${name}: the model given is a ${previous.model}, not a regression`);
      const interval = String(params?.interval ?? '').trim() || '15m';
      periodsOf(interval, 'local');
      return learnRegression(
        previous,
        toPoints(target, `${name} target`),
        measures.map((m, i) => toPoints(m, `${name} measure ${i + 1}`)),
        {
          timezone: choiceParam(params?.timezone, 'timezone', ZONES, 'local'),
          interval,
          halfLifeDays: Math.max(0, numberParam(params?.halfLifeDays, 'halfLifeDays', 30)),
        },
        referenceTimeOf(context)
      ) as any;
    },
  }),

  createAlgorithm({
    name: 'MODEL_ANOMALY_SCORE',
    description:
      'How far a measure is from what a learned model expects, in standard deviations: 0 is normal, beyond ±3 rare, ' +
      'signed (positive: higher than expected; ABS for both ways). With a baseline (LEARN_BASELINE): the actual value ' +
      'against the normal of its hour. With a regression (LEARN_REGRESSION): the actual value against the one ' +
      'expected from the measures, wired after it in the same order as when learning. The actual value is a number ' +
      '(scored at the run\'s time) or a series, averaged per the model\'s interval and scored interval by interval, ' +
      'then "reduce"d: the mean (default — a lasting drift, not one odd reading), the last, or the farthest from 0. ' +
      '0 while the model does not know yet (fewer than "minSamples" intervals for that hour, or in all).',
    inputs: [
      { name: 'model', types: ['object', 'string'], description: 'The learned model (LOAD_PREDICTIVE_MODEL, or a learning block).', required: true },
      { name: 'actual', types: ['SpinalDateValue[]', 'number', 'string'], description: 'The measure: a value, or its recent series.', required: true },
      { name: 'measures', types: ['SpinalDateValue[]', 'number', 'string'], description: 'Regression only: the measures that explain it, in the order learned — series with a series, values with a value.', required: false, variadic: true },
    ],
    outputType: 'number',
    parameters: [
      { name: 'reduce', type: 'string', description: 'For a series: "mean" of the interval scores (default), "last", or "maxAbs" (the farthest from 0).', options: [...REDUCES], default: 'mean', required: false },
      { name: 'minSamples', type: 'number', description: 'Intervals the model must have learned (for that hour, with a baseline) before it scores (default 10). Before: 0.', default: 10, required: false },
      { name: 'minStd', type: 'number', description: 'The smallest spread taken, in the measure\'s unit — e.g. the sensor\'s resolution, so that a very steady measure does not score huge on a tiny change.', required: false },
    ],
    keywords: ['anomalie', 'anomaly', 'détection', 'detection', 'écart', 'deviation', 'z-score', 'résidu', 'residual', 'inférence', 'inference', 'machine learning', 'ML', 'IA', 'AI', 'maintenance prédictive'],
    run: async (input, params, context): AlgorithmRunResult => {
      const name = 'MODEL_ANOMALY_SCORE';
      if (!Array.isArray(input) || input.length < 2) throw new Error(`${name} expects at least 2 inputs: [model, actual]`);
      const [rawModel, actual, ...measures] = input as unknown[];
      const model = readModel(rawModel, `${name} model`);
      if (!model) return 0; // nothing learned yet
      return scoreAgainstModel(model, actual, measures, params, referenceTimeOf(context));
    },
  }),

  createAlgorithm({
    name: 'MODEL_EXPECTED_VALUE',
    description:
      'The value a learned model expects: with a baseline, the normal value of the run\'s hour; with a regression, ' +
      'the value expected from the measures wired after the model (values, or series whose last point is taken), in ' +
      'the order learned. E.g. to record the expected power next to the actual one, for a chart. When the model ' +
      'does not know yet (that hour never learned, no coefficients yet): the block fails unless defaultOnEmpty is set.',
    inputs: [
      { name: 'model', types: ['object', 'string'], description: 'The learned model (LOAD_PREDICTIVE_MODEL, or a learning block).', required: true },
      { name: 'measures', types: ['SpinalDateValue[]', 'number', 'string'], description: 'Regression only: the measures, in the order learned.', required: false, variadic: true },
    ],
    outputType: 'number',
    parameters: [
      { name: 'minSamples', type: 'number', description: 'Baseline: intervals the hour must have learned to give its value (default 1).', default: 1, required: false },
      DEFAULT_ON_EMPTY('the model does not know yet'),
    ],
    keywords: ['attendu', 'expected', 'prédire', 'predict', 'prévision', 'normal', 'référence', 'capteur virtuel', 'virtual sensor', 'inférence', 'inference', 'machine learning', 'ML', 'IA', 'AI', 'maintenance prédictive'],
    run: async (input, params, context): AlgorithmRunResult => {
      const name = 'MODEL_EXPECTED_VALUE';
      // One input (the model, never a list) is passed as is; with measures, they all come as a list.
      const [rawModel, ...measures] = Array.isArray(input) ? (input as unknown[]) : [input];
      const model = readModel(rawModel, `${name} model`);
      if (!model) return onEmpty(params, name, 'no model yet');
      if (model.model === 'savings') throw new Error(`${name}: a savings ledger is not a model — IPMVP_SAVINGS reads it`);
      if (model.model === 'baseline') {
        if (measures.length > 0) throw new Error(`${name}: a baseline takes no measures — wire the model only`);
        const expected = baselineAt(model, referenceTimeOf(context), numberParam(params?.minSamples, 'minSamples', 1));
        return expected ? expected.mean : onEmpty(params, name, 'the model has not learned this hour yet');
      }
      const value = regressionAt(model, measures.map((m, i) => lastValue(m, `${name} measure ${i + 1}`)));
      return value !== undefined ? value : onEmpty(params, name, 'the regression has not learned enough intervals yet');
    },
  }),
];
