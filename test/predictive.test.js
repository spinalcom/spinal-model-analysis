'use strict';
/**
 * Predictive maintenance: the blocks on a window (resample, trend, forecast, time before a limit,
 * anomaly score), the learned models (baseline, regression) and where they are kept — and the
 * example analytics of the skill, run night after night on a building in memory.
 */
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const { Model } = require('spinal-core-connectorjs_type');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const { SpinalServiceTimeseries } = require('spinal-model-timeseries');

const MIN = 60_000;
const QUARTER = 15 * MIN;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const algo = (name) => H.mod.ALGORITHM_REGISTRY.get(name);
const run = (name, input, params = {}, referenceTime) =>
  algo(name).run(input, params, referenceTime === undefined ? undefined : { execution: { referenceTime } });

/** A deterministic noise in [-0.5, 0.5). */
const noise = (i) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
};
/** Points from `from` to `to` (excluded), every `step`, valued f(t, i). */
const series = (from, to, step, f) => {
  const out = [];
  for (let t = from, i = 0; t < to; t += step, i++) out.push({ date: t, value: f(t, i) });
  return out;
};
const localMidnight = (t) => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();
/** A Monday 00:00, local time, a few weeks ago: the timelines below start there. */
const MONDAY = (() => {
  const d = new Date(Date.now() - 40 * DAY);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
})();

/** A supply-air temperature: 18 °C on weekdays 8–18 h, 24 °C on weekday nights, 26 °C on weekends; ± 0.25 noise. */
const supplyAir = (t, i) => {
  const d = new Date(t);
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  const value = weekend ? 26 : d.getHours() >= 8 && d.getHours() < 18 ? 18 : 24;
  return value + noise(i) * 0.5;
};

describe('TIMESERIES_RESAMPLE', () => {
  const points = series(MONDAY + 10 * HOUR, MONDAY + 12 * HOUR, 5 * MIN, (t, i) => i);

  it('one point per interval, at its start: the mean by default, or another aggregate', async () => {
    const hourly = await run('TIMESERIES_RESAMPLE', points, { interval: '1h' });
    assert.deepEqual(hourly, [{ date: MONDAY + 10 * HOUR, value: 5.5 }, { date: MONDAY + 11 * HOUR, value: 17.5 }]);
    assert.deepEqual((await run('TIMESERIES_RESAMPLE', points, { interval: '1h', aggregate: 'max' })).map((p) => p.value), [11, 23]);
    assert.deepEqual((await run('TIMESERIES_RESAMPLE', points, { interval: '1h', aggregate: 'count' })).map((p) => p.value), [12, 12]);
    assert.deepEqual((await run('TIMESERIES_RESAMPLE', points, { interval: 30 })).length, 4, 'a number is minutes');
  });

  it('days start at midnight, weeks on a Monday', async () => {
    const days = series(MONDAY + 3 * HOUR, MONDAY + 9 * DAY, HOUR, () => 1);
    const daily = await run('TIMESERIES_RESAMPLE', days, { interval: '1d', aggregate: 'sum' });
    assert.equal(daily.length, 9);
    assert.ok(daily.every((p) => p.date === localMidnight(p.date)), 'each day at midnight');
    assert.equal(daily[0].value, 21);
    const weekly = await run('TIMESERIES_RESAMPLE', days, { interval: '1w', aggregate: 'count' });
    assert.deepEqual(weekly.map((p) => p.date), [MONDAY, localMidnight(MONDAY + 7 * DAY + 2 * HOUR)]);
  });

  it('fills the intervals without points when asked: the previous value, or zero', async () => {
    const gappy = [{ date: MONDAY, value: 1 }, { date: MONDAY + 3 * HOUR, value: 4 }];
    assert.equal((await run('TIMESERIES_RESAMPLE', gappy, { interval: '1h' })).length, 2);
    assert.deepEqual((await run('TIMESERIES_RESAMPLE', gappy, { interval: '1h', fill: 'previous' })).map((p) => p.value), [1, 1, 1, 4]);
    assert.deepEqual((await run('TIMESERIES_RESAMPLE', gappy, { interval: '1h', fill: 'zero' })).map((p) => p.value), [1, 0, 0, 4]);
    await assert.rejects(run('TIMESERIES_RESAMPLE', gappy, { interval: 'often' }), /invalid "interval"/);
  });
});

describe('TIMESERIES_FILTER_RANGE', () => {
  const points = [{ date: 3, value: 2 }, { date: 1, value: 140 }, { date: 4, value: 260 }, { date: 5, value: 20 }];
  it('keeps the points within [min, max], or outside; sorted by date', async () => {
    assert.deepEqual(await run('TIMESERIES_FILTER_RANGE', points, { min: 20 }), [{ date: 1, value: 140 }, { date: 4, value: 260 }, { date: 5, value: 20 }]);
    assert.deepEqual(await run('TIMESERIES_FILTER_RANGE', points, { min: 20, max: 200 }), [{ date: 1, value: 140 }, { date: 5, value: 20 }]);
    assert.deepEqual(await run('TIMESERIES_FILTER_RANGE', points, { max: 200, keep: 'outside' }), [{ date: 4, value: 260 }]);
    await assert.rejects(() => run('TIMESERIES_FILTER_RANGE', points, {}), /give "min", "max" or both/);
    await assert.rejects(() => run('TIMESERIES_FILTER_RANGE', points, { min: 5, max: 1 }), /is above "max"/);
  });
});

describe('trend, forecast and time before a limit', () => {
  // A filter's pressure drop: 100 Pa, +5 Pa a day, a reading an hour for 20 days.
  const start = MONDAY;
  const now = start + 20 * DAY;
  const clogging = series(start, now + 1, HOUR, (t, i) => 100 + (5 * (t - start)) / DAY + noise(i));

  it('TIMESERIES_TREND: the slope per day, hour or week; theil-sen ignores an aberrant reading', async () => {
    assert.ok(Math.abs((await run('TIMESERIES_TREND', clogging)) - 5) < 0.01);
    assert.ok(Math.abs((await run('TIMESERIES_TREND', clogging, { unit: 'hour' })) - 5 / 24) < 0.001);
    const spiked = clogging.map((p, i) => (i > clogging.length - 30 ? { ...p, value: 0 } : p));
    assert.ok(Math.abs((await run('TIMESERIES_TREND', spiked)) - 5) < 0.2, 'theil-sen');
    assert.ok(Math.abs((await run('TIMESERIES_TREND', spiked, { method: 'least-squares' })) - 5) > 1, 'least squares is pulled down');
    await assert.rejects(run('TIMESERIES_TREND', clogging.slice(0, 1)), /fewer than 2 points.*defaultOnEmpty/);
    assert.equal(await run('TIMESERIES_TREND', [], { defaultOnEmpty: 0 }), 0);
  });

  it('TIMESERIES_FORECAST: the trend, `horizon` after the run\'s time', async () => {
    const value = await run('TIMESERIES_FORECAST', clogging, { horizon: 10 }, now);
    assert.ok(Math.abs(value - 250) < 0.5, String(value));
    assert.ok(Math.abs((await run('TIMESERIES_FORECAST', clogging, { horizon: 0 }, now)) - 200) < 0.5);
  });

  it('TIMESERIES_TIME_TO_THRESHOLD: the time left before the limit, 0 past it, maxHorizon when it is not reached', async () => {
    assert.ok(Math.abs((await run('TIMESERIES_TIME_TO_THRESHOLD', clogging, { threshold: 250 }, now)) - 10) < 0.1);
    assert.ok(Math.abs((await run('TIMESERIES_TIME_TO_THRESHOLD', clogging, { threshold: 250, unit: 'hour' }, now)) - 240) < 2);
    assert.equal(await run('TIMESERIES_TIME_TO_THRESHOLD', clogging, { threshold: 150 }, now), 0, 'already past');
    assert.equal(await run('TIMESERIES_TIME_TO_THRESHOLD', clogging, { threshold: 5000 }, now), 365, 'later than maxHorizon');
    assert.equal(await run('TIMESERIES_TIME_TO_THRESHOLD', clogging, { threshold: 5000, maxHorizon: 30 }, now), 30);

    const flat = series(start, now, HOUR, (t, i) => 120 + noise(i) * 4);
    assert.equal(await run('TIMESERIES_TIME_TO_THRESHOLD', flat, { threshold: 250 }, now), 365, 'no drift');
    assert.equal(await run('TIMESERIES_TIME_TO_THRESHOLD', clogging, { threshold: 50, direction: 'falling' }, now), 365, 'moving away');

    // A falling efficiency: 0.9, −0.01 a day: 0.7 is 0.9 − 0.2 at day 20 → 0 left; 0.6 → 10 days.
    const efficiency = series(start, now + 1, HOUR, (t) => 0.9 - (0.01 * (t - start)) / DAY);
    assert.ok(Math.abs((await run('TIMESERIES_TIME_TO_THRESHOLD', efficiency, { threshold: 0.6, direction: 'falling' }, now)) - 10) < 0.01);

    // A noisy series with a slight rise: below minR2 it is not trusted.
    const noisy = series(start, now, HOUR, (t, i) => 100 + (0.5 * (t - start)) / DAY + noise(i) * 60);
    assert.ok((await run('TIMESERIES_TIME_TO_THRESHOLD', noisy, { threshold: 150 }, now)) < 365);
    assert.equal(await run('TIMESERIES_TIME_TO_THRESHOLD', noisy, { threshold: 150, minR2: 0.8 }, now), 365);
    await assert.rejects(run('TIMESERIES_TIME_TO_THRESHOLD', clogging, {}, now), /missing "threshold"/);
  });
});

describe('TIMESERIES_ANOMALY_SCORE', () => {
  const window = series(MONDAY, MONDAY + DAY, 5 * MIN, (t, i) => 20 + noise(i));

  it('scores the recent part against the rest of the window, signed, in standard deviations', async () => {
    const usual = await run('TIMESERIES_ANOMALY_SCORE', window, { recent: '1h' });
    assert.ok(Math.abs(usual) < 1, String(usual));
    const hot = window.map((p) => (p.date > MONDAY + 23 * HOUR ? { ...p, value: p.value + 4 } : p));
    assert.ok((await run('TIMESERIES_ANOMALY_SCORE', hot, { recent: '1h' })) > 8);
    const cold = window.map((p, i) => (i === window.length - 1 ? { ...p, value: 10 } : p));
    assert.ok((await run('TIMESERIES_ANOMALY_SCORE', cold)) < -20, 'the last point by default');
    assert.ok(Math.abs(await run('TIMESERIES_ANOMALY_SCORE', cold, { method: 'zscore' })) > 20);
  });

  it('a steady measure: minStd keeps a tiny change from scoring huge; too few usual points fail', async () => {
    const steady = [...series(MONDAY, MONDAY + HOUR, MIN, () => 21), { date: MONDAY + HOUR, value: 21.1 }];
    assert.ok((await run('TIMESERIES_ANOMALY_SCORE', steady)) > 1e6);
    assert.ok(Math.abs((await run('TIMESERIES_ANOMALY_SCORE', steady, { minStd: 0.2 })) - 0.5) < 1e-9);
    await assert.rejects(run('TIMESERIES_ANOMALY_SCORE', window.slice(0, 3)), /2 point\(s\) before the recent part/);
    assert.equal(await run('TIMESERIES_ANOMALY_SCORE', [], { defaultOnEmpty: 0 }), 0);
  });
});

describe('LEARN_BASELINE, MODEL_ANOMALY_SCORE, MODEL_EXPECTED_VALUE', () => {
  const end = MONDAY + 28 * DAY; // four weeks, Monday to Monday
  const history = series(MONDAY, end, 5 * MIN, supplyAir);
  const at = (day, hour) => MONDAY + day * DAY + hour * HOUR;
  let model;

  before(async () => {
    model = await run('LEARN_BASELINE', [null, history], {}, end);
  });

  it('learns the normal of each hour of the week, from 15-minute means', async () => {
    assert.equal(model.model, 'baseline');
    assert.equal(model.buckets.length, 168);
    assert.equal(model.samples, 28 * 96);
    assert.equal(model.lastDate, end - QUARTER);
    assert.ok(model.buckets.every((bucket) => bucket && bucket[0] > 12), 'every hour known (4 weeks × 4 quarters, older ones weighing less)');
    const expected = async (t) => run('MODEL_EXPECTED_VALUE', model, {}, t);
    assert.ok(Math.abs((await expected(at(1, 10))) - 18) < 0.1, 'a Tuesday at 10:00');
    assert.ok(Math.abs((await expected(at(2, 22))) - 24) < 0.1, 'a Wednesday at 22:00');
    assert.ok(Math.abs((await expected(at(5, 10))) - 26) < 0.1, 'a Saturday');
    assert.ok(JSON.stringify(model).length < 12_000, `a few kB: ${JSON.stringify(model).length}`);
  });

  it('scores against the hour\'s normal: a weekend temperature on a weekday morning is an anomaly', async () => {
    const tuesday = series(at(29, 9), at(29, 10), 5 * MIN, (t, i) => 18 + noise(i) * 0.5);
    const score = await run('MODEL_ANOMALY_SCORE', [model, tuesday], {}, at(29, 10));
    assert.ok(Math.abs(score) < 2, `normal: ${score}`);
    const hot = tuesday.map((p) => ({ ...p, value: 26 }));
    assert.ok((await run('MODEL_ANOMALY_SCORE', [model, hot], {}, at(29, 10))) > 10);
    assert.ok((await run('MODEL_ANOMALY_SCORE', [model, hot], { reduce: 'maxAbs' }, at(29, 10))) > 10);
    assert.ok((await run('MODEL_ANOMALY_SCORE', [model, 26], {}, at(29, 9))) > 10, 'one value: at the run\'s time');
    assert.ok(Math.abs(await run('MODEL_ANOMALY_SCORE', [model, '26'], {}, at(33, 9))) < 2, 'a Saturday, from an attribute\'s text');
    assert.ok((await run('MODEL_ANOMALY_SCORE', [JSON.stringify(model), hot], {}, at(29, 10))) > 10, 'a model read as JSON');
  });

  it('scores 0 until the hour is known: no model, or fewer than minSamples', async () => {
    assert.equal(await run('MODEL_ANOMALY_SCORE', [null, 40], {}, at(29, 9)), 0);
    const young = await run('LEARN_BASELINE', [null, history.filter((p) => p.date < MONDAY + 7 * DAY)], {}, end);
    assert.equal(await run('MODEL_ANOMALY_SCORE', [young, 40], {}, at(29, 9)), 0, '4 samples a bucket');
    assert.ok((await run('MODEL_ANOMALY_SCORE', [young, 40], { minSamples: 3 }, at(29, 9))) > 10);
    await assert.rejects(run('MODEL_EXPECTED_VALUE', null), /no model yet/);
    assert.equal(await run('MODEL_EXPECTED_VALUE', null, { defaultOnEmpty: -1 }), -1);
  });

  it('learns nothing twice, and learning night after night gives the model learned at once', async () => {
    assert.deepEqual(await run('LEARN_BASELINE', [model, history], {}, end), model, 'the same window again');
    let nightly = null;
    for (let night = 1; night <= 28; night++) {
      const until = MONDAY + night * DAY + 2 * HOUR + 30 * MIN; // 02:30
      const window = history.filter((p) => p.date > until - 2 * DAY && p.date <= until);
      nightly = await run('LEARN_BASELINE', [nightly, window], {}, until);
    }
    const once = await run('LEARN_BASELINE', [null, history.filter((p) => p.date <= nightly.lastDate + QUARTER)], {}, nightly.updatedAt);
    assert.deepEqual(nightly.buckets, once.buckets);
    assert.equal(nightly.samples, once.samples);
  });

  it('an interval not over at the run\'s time waits for the next run', async () => {
    const until = end - 5 * MIN;
    const partial = await run('LEARN_BASELINE', [null, history], {}, until);
    assert.equal(partial.lastDate, end - 2 * QUARTER);
  });

  it('a lasting fault moves the normal little: values far from it are learned at clampZ', async () => {
    const fault = series(end, end + 3 * DAY, 5 * MIN, () => 40);
    const clamped = await run('LEARN_BASELINE', [model, fault], {}, end + 3 * DAY);
    const unclamped = await run('LEARN_BASELINE', [model, fault], { clampZ: 0 }, end + 3 * DAY);
    const mean = (m) => m.buckets[24 + 10][1]; // Tuesday 10:00
    assert.ok(mean(clamped) < 19, `clamped: ${mean(clamped)}`);
    assert.ok(mean(unclamped) > 21, `unclamped: ${mean(unclamped)}`);
  });

  it('another seasonality starts again; the wrong kind of model is refused', async () => {
    const daily = await run('LEARN_BASELINE', [model, history], { seasonality: 'hourOfDay' }, end);
    assert.equal(daily.buckets.length, 24);
    assert.equal(daily.samples, 28 * 96);
    await assert.rejects(run('LEARN_BASELINE', [{ model: 'something' }, history], {}, end), /expected a model learned by LEARN_BASELINE/);
    await assert.rejects(run('LEARN_BASELINE', ['{not json', history], {}, end), /not valid JSON/);
    const regression = await run('LEARN_REGRESSION', [null, history, history], {}, end);
    await assert.rejects(run('LEARN_BASELINE', [regression, history], {}, end), /is a regression, not a baseline/);
  });
});

describe('LEARN_REGRESSION: the value expected from other measures', () => {
  const end = MONDAY + 3 * DAY;
  // A fan: its speed (%) varies; its power (kW) is 1 + 0.05 × speed, ± 0.05.
  const speedAt = (t) => 60 + 35 * Math.sin(t / (5 * HOUR)) + 5 * Math.sin(t / (37 * MIN));
  const speed = series(MONDAY, end, 5 * MIN, (t) => speedAt(t));
  const power = series(MONDAY, end, 5 * MIN, (t, i) => 1 + 0.05 * speedAt(t) + noise(i) * 0.1);
  let model;

  before(async () => {
    model = await run('LEARN_REGRESSION', [null, power, speed], {}, end);
  });

  it('learns the coefficients and the usual residual', () => {
    assert.equal(model.model, 'regression');
    assert.equal(model.features, 1);
    assert.equal(model.samples, 3 * 96);
    assert.ok(Math.abs(model.coefficients[0] - 1) < 0.05, `intercept ${model.coefficients[0]}`);
    assert.ok(Math.abs(model.coefficients[1] - 0.05) < 0.001, `slope ${model.coefficients[1]}`);
    assert.ok(model.residualStd > 0 && model.residualStd < 0.05, `residual ${model.residualStd}`);
  });

  it('expects the power for a speed, and sees the power grow for the same speed', async () => {
    assert.ok(Math.abs((await run('MODEL_EXPECTED_VALUE', [model, 80])) - 5) < 0.05);
    assert.ok(Math.abs((await run('MODEL_EXPECTED_VALUE', [model, speed])) - (1 + 0.05 * speed[speed.length - 1].value)) < 0.05, 'a series: its last point');
    const lastHour = (s) => s.filter((p) => p.date >= end - HOUR);
    const normal = await run('MODEL_ANOMALY_SCORE', [model, lastHour(power), lastHour(speed)]);
    assert.ok(Math.abs(normal) < 2, `normal: ${normal}`);
    const worn = lastHour(power).map((p) => ({ ...p, value: p.value * 1.2 }));
    assert.ok((await run('MODEL_ANOMALY_SCORE', [model, worn, lastHour(speed)])) > 10);
    assert.ok((await run('MODEL_ANOMALY_SCORE', [model, 6, 80])) > 10, 'values');
    await assert.rejects(run('MODEL_ANOMALY_SCORE', [model, worn]), /learned from 1 measure\(s\), 0 wired/);
    await assert.rejects(run('MODEL_ANOMALY_SCORE', [model, worn, 80]), /the measures must be series too/);
  });

  it('learns nothing twice; hour by hour gives the model learned at once', async () => {
    assert.deepEqual(await run('LEARN_REGRESSION', [model, power, speed], {}, end), model);
    let hourly = null;
    for (let until = MONDAY + HOUR; until <= end; until += HOUR) {
      const cut = (s) => s.filter((p) => p.date > until - 2 * DAY && p.date < until);
      hourly = await run('LEARN_REGRESSION', [hourly, cut(power), cut(speed)], {}, until);
    }
    assert.equal(hourly.samples, model.samples);
    hourly.coefficients.forEach((c, i) => assert.ok(Math.abs(c / model.coefficients[i] - 1) < 1e-6, `${c} vs ${model.coefficients[i]}`));
  });

  it('no coefficients before it has enough intervals', async () => {
    const early = await run('LEARN_REGRESSION', [null, power.slice(0, 6), speed.slice(0, 6)], {}, end);
    assert.equal(early.coefficients, null);
    assert.equal(await run('MODEL_ANOMALY_SCORE', [early, 10, 50]), 0);
    await assert.rejects(run('MODEL_EXPECTED_VALUE', [early, 50]), /not learned enough intervals/);
  });
});

describe('LOAD_PREDICTIVE_MODEL and SAVE_PREDICTIVE_MODEL: the model in an attribute', () => {
  const store = { label: 'Modèle' };
  const node = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name: 'CTA 1', type: 'BIMObject' }, undefined));
  const model = { model: 'baseline', version: 1, seasonality: 'none', timezone: 'local', interval: '15m', halfLifeDays: 30, clampZ: 4, lastDate: 1, updatedAt: 2, samples: 1, buckets: [[1, 20, 0, 1]] };

  it('nothing before the first save; the model after it, in category « Maintenance prédictive »', async () => {
    assert.equal(await run('LOAD_PREDICTIVE_MODEL', node, store), null);
    assert.deepEqual(await run('SAVE_PREDICTIVE_MODEL', [node, model], store), model);
    assert.deepEqual(await run('LOAD_PREDICTIVE_MODEL', node, store), model);
    const attribute = await attributeService.findOneAttributeInCategory(node, 'Maintenance prédictive', 'Modèle');
    assert.equal(attribute.value.get(), JSON.stringify(model));
  });

  it('writes only a model that changed', async () => {
    const original = attributeService.createOrUpdateAttrsAndCategories;
    let writes = 0;
    attributeService.createOrUpdateAttrsAndCategories = (...args) => { writes++; return original.apply(attributeService, args); };
    try {
      await run('SAVE_PREDICTIVE_MODEL', [node, model], store);
      assert.equal(writes, 0);
      await run('SAVE_PREDICTIVE_MODEL', [node, { ...model, samples: 2 }], store);
      assert.equal(writes, 1);
    } finally {
      attributeService.createOrUpdateAttrsAndCategories = original;
    }
  });

  it('refuses what is not a model', async () => {
    await assert.rejects(run('SAVE_PREDICTIVE_MODEL', [node, { score: 3 }], store), /expected a model/);
    await assert.rejects(run('SAVE_PREDICTIVE_MODEL', [node, null], store), /no model to save/);
    await attributeService.createOrUpdateAttrsAndCategories(node, 'Maintenance prédictive', { Abîmé: 'pas un modèle' });
    await assert.rejects(run('LOAD_PREDICTIVE_MODEL', node, { label: 'Abîmé' }), /not valid JSON/);
  });

  it('a simulation and a replay preview do not save; a catch-up does, run after run; a replay reads today\'s model', () => {
    const catalog = H.mod.getAlgorithmCatalog('en').algorithms.PREDICTIVE;
    const entry = (name) => catalog.find((a) => a.name === name);
    assert.equal(entry('SAVE_PREDICTIVE_MODEL').dryRun, 'held');
    assert.equal(entry('SAVE_PREDICTIVE_MODEL').replay, 'learn');
    assert.equal(H.core.isHeldBackInReplay('learn', 'preview'), true);
    assert.equal(H.core.isHeldBackInReplay('learn', 'write'), false);
    assert.equal(entry('LOAD_PREDICTIVE_MODEL').replay, 'present');
    assert.equal(entry('LEARN_BASELINE').dryRun, undefined, 'learning only computes');
  });
});

describe('catalog: the predictive maintenance category', () => {
  it('lists the blocks after the timeseries, in English and French', () => {
    const en = H.mod.getAlgorithmCatalog('en');
    const ids = en.categories.map((c) => c.id);
    assert.equal(ids.indexOf('PREDICTIVE'), ids.indexOf('TIMESERIES') + 1);
    assert.deepEqual(en.algorithms.PREDICTIVE.map((a) => a.name), [
      'TIMESERIES_TREND', 'TIMESERIES_FORECAST', 'TIMESERIES_TIME_TO_THRESHOLD', 'TIMESERIES_ANOMALY_SCORE',
      'LOAD_PREDICTIVE_MODEL', 'SAVE_PREDICTIVE_MODEL', 'LEARN_BASELINE', 'LEARN_REGRESSION',
      'MODEL_ANOMALY_SCORE', 'MODEL_EXPECTED_VALUE',
    ]);
    assert.ok(en.algorithms.TIMESERIES.some((a) => a.name === 'TIMESERIES_RESAMPLE'));
    const fr = H.mod.getAlgorithmCatalog('fr');
    assert.equal(fr.categories.find((c) => c.id === 'PREDICTIVE').label, 'Maintenance prédictive');
    for (const block of [...fr.algorithms.PREDICTIVE, fr.algorithms.TIMESERIES.find((a) => a.name === 'TIMESERIES_RESAMPLE')]) {
      const english = [...en.algorithms.PREDICTIVE, ...en.algorithms.TIMESERIES].find((a) => a.name === block.name);
      assert.notEqual(block.description, english.description, `${block.name} is translated`);
      for (const parameter of block.parameters) {
        const source = english.parameters.find((p) => p.name === parameter.name);
        assert.notEqual(parameter.description, source.description, `${block.name}.${parameter.name} is translated`);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  The skill's examples, on a building in memory
// ─────────────────────────────────────────────────────────────────────────────

const SKILL_EXAMPLES = path.join(__dirname, '..', '.claude', 'skills', 'spinal-analysis-workflow', 'reference', 'examples');
const example = (name) => JSON.parse(fs.readFileSync(path.join(SKILL_EXAMPLES, `${name}.json`), 'utf8'));
const timeseries = new SpinalServiceTimeseries();
const graph = new H.SpinalGraph('predictive');
const makeNode = (name, type, element) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, element));
const attribute = async (node, label) => {
  const found = await attributeService.findOneAttributeInCategory(node, 'Maintenance prédictive', label);
  return found === -1 ? undefined : found.value.get();
};

/** An endpoint keeping all its history, under `equipment`, with these points. */
async function addEndpoint(equipment, name, points) {
  const element = new Model();
  element.add_attr({ currentValue: points.length ? points[points.length - 1].value : 0, unit: '' });
  const endpoint = makeNode(name, 'BmsEndpoint', element);
  await attributeService.addAttributeByCategoryName(endpoint, 'default', 'timeSeries maxDay', '-1');
  await equipment.addChild(endpoint, 'hasBmsEndpoint', PTR_LST);
  for (const point of points) await timeseries.insertFromEndpoint(endpoint.getId().get(), point.value, point.date);
  return endpoint;
}

describe('skill examples: predictive maintenance on a building', () => {
  const group = makeNode('CTA', 'BIMObjectGroup');
  const units = {};
  const endpoints = {};
  const WEEKS = 4;
  const DAY_N = MONDAY + WEEKS * 7 * DAY; // a Monday, after 4 weeks of history
  const LAST_NIGHT = DAY_N + 2 * HOUR + 30 * MIN; // its night, 02:30
  const execute = async (name, referenceTime, edit = (config) => config) => {
    const config = edit({ ...example(name), anchorNodeId: group.getId().get() });
    assert.deepEqual(H.factory.validateConfig(config), [], `${name} is valid`);
    const analysis = await H.factory.createFromJSON(config, graph);
    const service = new H.AnalysisExecutionService(H.manager, H.mod.ALGORITHM_REGISTRY);
    return { analysis, service, run: async (time) => service.executeAnalysis(analysis, { referenceTime: time }) };
  };
  const failuresOf = (result) => result.results.filter((w) => !w.success).map((w) => `${w.workNodeName}: ${w.error}`);

  before(async () => {
    for (const name of ['CTA 1', 'CTA 2', 'CTA 3']) {
      units[name] = makeNode(name, 'BIMObject');
      await group.addChild(units[name], 'groupHasBIMObject', PTR_LST);
    }
    // Supply air: 4 weeks and a morning, every 15 min; CTA 2 blows 8 °C too warm from 09:00 that morning.
    const supply = (fault) => series(MONDAY, DAY_N + 10 * HOUR, QUARTER, (t, i) => supplyAir(t, i) + (fault && t >= DAY_N + 9 * HOUR ? 8 : 0));
    endpoints.supply1 = await addEndpoint(units['CTA 1'], 'Température de soufflage', supply(false));
    endpoints.supply2 = await addEndpoint(units['CTA 2'], 'Température de soufflage', supply(true));
    // Filters: CTA 1 clogs, +3 Pa a day, from 130 Pa; CTA 2 stays near 120 Pa.
    const filterFrom = DAY_N + 10 * HOUR - 30 * DAY;
    endpoints.filter1 = await addEndpoint(units['CTA 1'], 'Perte de charge filtre', series(filterFrom, DAY_N + 6 * HOUR, HOUR, (t, i) => 130 + (3 * (t - filterFrom)) / DAY + noise(i) * 6));
    endpoints.filter2 = await addEndpoint(units['CTA 2'], 'Perte de charge filtre', series(filterFrom, DAY_N + 6 * HOUR, HOUR, (t, i) => 120 + noise(i) * 6));
    // CTA 3's fan: 2 days of power and speed, then an hour drawing 25 % more for the same speed.
    const fanFrom = DAY_N + 10 * HOUR - 2 * DAY;
    const speedAt = (t) => 60 + 35 * Math.sin(t / (5 * HOUR));
    const worn = (t) => (t >= DAY_N + 10 * HOUR ? 1.25 : 1);
    endpoints.speed = await addEndpoint(units['CTA 3'], 'Vitesse ventilateur', series(fanFrom, DAY_N + 11 * HOUR, 5 * MIN, (t) => speedAt(t)));
    endpoints.power = await addEndpoint(units['CTA 3'], 'Puissance ventilateur', series(fanFrom, DAY_N + 11 * HOUR, 5 * MIN, (t, i) => (1 + 0.05 * speedAt(t) + noise(i) * 0.1) * worn(t)));
  });

  it('endpoint-normal-behaviour-learn: night after night, a model on each supply-air endpoint', async () => {
    const learn = await execute('endpoint-normal-behaviour-learn');
    for (let night = 1; night <= WEEKS * 7 + 1; night++) {
      const result = await learn.run(MONDAY + (night - 1) * DAY + 2 * HOUR + 30 * MIN);
      assert.deepEqual(failuresOf(result), [], `night ${night}`);
      assert.deepEqual(result.results.map((w) => w.workNodeName).sort(), ['Température de soufflage', 'Température de soufflage']);
    }
    const model = JSON.parse(await attribute(endpoints.supply1, 'Comportement normal'));
    assert.equal(model.model, 'baseline');
    assert.equal(model.lastDate, LAST_NIGHT - QUARTER, 'up to the last quarter over');
    assert.equal(model.samples, WEEKS * 7 * 96 + 10, 'every quarter once');
  });

  it('endpoint-anomaly-detect: the unit blowing warm is an anomaly, the other is normal', async () => {
    const detect = await execute('endpoint-anomaly-detect');
    const result = await detect.run(DAY_N + 10 * HOUR);
    assert.deepEqual(failuresOf(result), []);
    assert.equal(await attribute(endpoints.supply1, 'État'), 'Normal');
    assert.equal(await attribute(endpoints.supply2, 'État'), 'Anomalie');
    assert.ok(Number(await attribute(endpoints.supply2, 'Score d\'anomalie')) > 10);
    assert.ok(Math.abs(Number(await attribute(endpoints.supply1, 'Score d\'anomalie'))) < 3);
  });

  it('filter-clogging-forecast: the days before 250 Pa, and the filter to replace', async () => {
    const forecast = await execute('filter-clogging-forecast');
    const result = await forecast.run(DAY_N + 6 * HOUR);
    assert.deepEqual(failuresOf(result), []);
    // CTA 1: about 130 + 3 × 29.8 = 219 Pa today, 3 Pa a day → about 10 days.
    const days = Number(await attribute(endpoints.filter1, 'Jours avant colmatage'));
    assert.ok(days >= 9 && days <= 12, String(days));
    assert.equal(await attribute(endpoints.filter1, 'État filtre'), 'À remplacer sous 14 jours');
    assert.equal(await attribute(endpoints.filter2, 'Jours avant colmatage'), '365');
    assert.equal(await attribute(endpoints.filter2, 'État filtre'), 'OK');
  });

  it('fan-expected-power: learns the power for the speed, then sees the worn fan draw more', async () => {
    const fan = await execute('fan-expected-power');
    let result = await fan.run(DAY_N + 10 * HOUR + 5 * MIN);
    assert.deepEqual(failuresOf(result), []);
    assert.deepEqual(result.results.map((w) => w.workNodeName), ['CTA 3'], 'only the unit with both measures');
    assert.equal(await attribute(units['CTA 3'], 'Écart de puissance'), '0', 'no model before the first run');
    const learned = JSON.parse(await attribute(units['CTA 3'], 'Modèle puissance'));
    assert.ok(Math.abs(learned.coefficients[1] - 0.05) < 0.002);

    result = await fan.run(DAY_N + 11 * HOUR + 5 * MIN);
    assert.deepEqual(failuresOf(result), []);
    assert.ok(Number(await attribute(units['CTA 3'], 'Écart de puissance')) > 10);
  });

  it('a simulation of the learning writes no model', async () => {
    const learn = await execute('endpoint-normal-behaviour-learn', undefined, (config) => ({ ...config, analysisName: 'Simulation apprentissage' }));
    const fresh = makeNode('CTA 4', 'BIMObject');
    await group.addChild(fresh, 'groupHasBIMObject', PTR_LST);
    const endpoint = await addEndpoint(fresh, 'Température de soufflage', series(MONDAY, MONDAY + DAY, QUARTER, supplyAir));
    const result = await learn.service.executeAnalysis(learn.analysis, { referenceTime: MONDAY + DAY, dryRun: true });
    assert.deepEqual(failuresOf(result), []);
    assert.equal(await attribute(endpoint, 'Comportement normal'), undefined);
  });
});
