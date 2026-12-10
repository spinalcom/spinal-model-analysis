'use strict';
/**
 * Energy and IPMVP: energy per interval from a meter, degree-days, the calendar, the baseline learned
 * over its period and its statistics (ASHRAE Guideline 14), the savings ledger and its uncertainty —
 * and the example analytics of the skill, run night after night on a building in memory.
 */
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const { Model } = require('spinal-core-connectorjs_type');
const { SpinalGraphService, SpinalContext, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const { SpinalServiceTimeseries } = require('spinal-model-timeseries');
const L = require('../dist/algorithms/definitions/learning');
const E = require('../dist/algorithms/definitions/energy');

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const algo = (name) => H.mod.ALGORITHM_REGISTRY.get(name);
const run = (name, input, params = {}, referenceTime) =>
  algo(name).run(input, params, referenceTime === undefined ? undefined : { execution: { referenceTime } });
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label ?? ''} ${actual} is not within ${tolerance} of ${expected}`);

/** A deterministic noise in [-0.5, 0.5). */
const noise = (i) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
};
const midnight = (year, month, day) => new Date(year, month - 1, day).getTime();
/** Monday 6 January 2025, local midnight: the timelines below start there. */
const START = midnight(2025, 1, 6);
const dayStart = (i) => new Date(2025, 0, 6 + i).getTime();
const series = (from, to, step, f) => {
  const out = [];
  for (let t = from, i = 0; t < to; t += step, i++) out.push({ date: t, value: f(t, i) });
  return out;
};

/** An outdoor temperature: a 20-day weather cycle and a daily one (coldest at 03:00). */
const outdoor = (t) => {
  const days = (t - START) / DAY;
  return 6 + 5 * Math.sin((2 * Math.PI * days) / 20) + 4 * Math.sin(2 * Math.PI * (days - 0.375));
};

// ─────────────────────────────────────────────────────────────────────────────
//  Calendar months
// ─────────────────────────────────────────────────────────────────────────────

describe('intervals of calendar months', () => {
  it('"month" starts on the first day at midnight; "3mo" on quarters; the others stay durations', () => {
    const months = L.periodsOf('month', 'local');
    assert.equal(months.start(midnight(2025, 2, 17) + 5 * HOUR), midnight(2025, 2, 1));
    assert.equal(months.next(midnight(2025, 2, 1)), midnight(2025, 3, 1));
    assert.equal(months.next(midnight(2025, 12, 1)), midnight(2026, 1, 1));
    const quarters = L.periodsOf('3mo', 'local');
    assert.equal(quarters.start(midnight(2025, 5, 20)), midnight(2025, 4, 1));
    assert.equal(quarters.next(midnight(2025, 10, 1)), midnight(2026, 1, 1));
    assert.equal(L.periodsOf('1d', 'local').next(START), START + DAY);
    assert.throws(() => L.periodsOf('fortnightly', 'local'), /invalid "interval".*"month"/);
  });

  it('TIMESERIES_RESAMPLE sums per month', async () => {
    const days = series(midnight(2025, 1, 1), midnight(2025, 4, 1), DAY, () => 2);
    const monthly = await run('TIMESERIES_RESAMPLE', days, { interval: 'month', aggregate: 'sum' });
    assert.deepEqual(monthly, [
      { date: midnight(2025, 1, 1), value: 62 },
      { date: midnight(2025, 2, 1), value: 56 },
      { date: midnight(2025, 3, 1), value: 62 },
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Energy per interval
// ─────────────────────────────────────────────────────────────────────────────

describe('TIMESERIES_CONSUMPTION', () => {
  it('from an index: whole days only, each step shared out over its time', async () => {
    // 10 kWh an hour from Monday 14:00 to Thursday 10:00: Tuesday and Wednesday are whole.
    const readings = series(START + 14 * HOUR, START + 3 * DAY + 11 * HOUR, HOUR, (t, i) => 1000 + 10 * i);
    const daily = await run('TIMESERIES_CONSUMPTION', readings);
    assert.deepEqual(daily, [{ date: START + DAY, value: 240 }, { date: START + 2 * DAY, value: 240 }]);
    const partial = await run('TIMESERIES_CONSUMPTION', readings, { partial: true });
    assert.deepEqual(partial.map((p) => p.value), [100, 240, 240, 100]);
  });

  it('a step across midnight is shared between the two days', async () => {
    const readings = [
      { date: START - 2 * HOUR, value: 0 },
      { date: START + 22 * HOUR, value: 240 },
      { date: START + DAY + 2 * HOUR, value: 280 }, // 40 kWh over 4 h, 2 h on each side of midnight
      { date: START + 2 * DAY, value: 500 },
    ];
    const daily = await run('TIMESERIES_CONSUMPTION', readings);
    assert.deepEqual(daily.map((p) => p.date), [START, START + DAY]);
    near(daily[0].value, 220 + 20, 1e-9, 'Monday');
    near(daily[1].value, 20 + 220, 1e-9, 'Tuesday');
  });

  it('a counter that restarts from 0 counts the new reading', async () => {
    const readings = [
      { date: START, value: 100 }, { date: START + 6 * HOUR, value: 110 },
      { date: START + 12 * HOUR, value: 5 }, { date: START + DAY, value: 15 },
    ];
    assert.deepEqual(await run('TIMESERIES_CONSUMPTION', readings), [{ date: START, value: 25 }]);
  });

  it('from a power: integrated over time, in value × hour; a gap leaves the day out', async () => {
    const power = series(START, START + 2 * DAY + 1, 15 * MIN, () => 2); // 2 kW
    assert.deepEqual(await run('TIMESERIES_CONSUMPTION', power, { source: 'power' }), [
      { date: START, value: 48 }, { date: START + DAY, value: 48 },
    ]);
    assert.deepEqual(await run('TIMESERIES_CONSUMPTION', power, { source: 'power', factor: 1000 }).then((d) => d[0].value), 48000);
    const gappy = power.filter((p) => p.date < START + 10 * HOUR || p.date > START + 13 * HOUR);
    assert.deepEqual((await run('TIMESERIES_CONSUMPTION', gappy, { source: 'power' })).map((p) => p.date), [START + DAY]);
    assert.equal((await run('TIMESERIES_CONSUMPTION', gappy, { source: 'power', maxGap: '0' })).length, 2);
  });

  it('per month, from a counter read once a day', async () => {
    const readings = Array.from({ length: 92 }, (_, i) => ({ date: midnight(2025, 1, 1 + i), value: 50 * i })); // each local midnight
    const monthly = await run('TIMESERIES_CONSUMPTION', readings, { interval: 'month' });
    assert.deepEqual(monthly.map((p) => p.value), [31 * 50, 28 * 50, 31 * 50]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Degree-days
// ─────────────────────────────────────────────────────────────────────────────

describe('TIMESERIES_DEGREE_DAYS', () => {
  it('heating below the base, cooling above it; whole days only', async () => {
    const cold = series(START + 6 * HOUR, START + 3 * DAY + HOUR, 30 * MIN, () => 10);
    assert.deepEqual(await run('TIMESERIES_DEGREE_DAYS', cold), [{ date: START + DAY, value: 8 }, { date: START + 2 * DAY, value: 8 }]);
    assert.deepEqual((await run('TIMESERIES_DEGREE_DAYS', cold, { kind: 'cooling' })).map((p) => p.value), [0, 0]);
    const hot = cold.map((p) => ({ ...p, value: 25 }));
    assert.deepEqual((await run('TIMESERIES_DEGREE_DAYS', hot, { kind: 'cooling' })).map((p) => p.value), [7, 7]);
    assert.deepEqual((await run('TIMESERIES_DEGREE_DAYS', cold, { base: 16 })).map((p) => p.value), [6, 6]);
  });

  it('mean, minmax and hourly: a cold morning and a warm afternoon', async () => {
    // 10 °C until noon, 26 °C after (readings every 15 min): the mean is 18, but the morning needed heating.
    const day = series(START - HOUR, START + DAY + HOUR + 1, 15 * MIN, (t) => (t < START + 12 * HOUR ? 10 : 26));
    const [mean] = await run('TIMESERIES_DEGREE_DAYS', day, { method: 'mean' });
    const [minmax] = await run('TIMESERIES_DEGREE_DAYS', day, { method: 'minmax' });
    const [hourly] = await run('TIMESERIES_DEGREE_DAYS', day, { method: 'hourly' });
    near(mean.value, 0, 0.2, 'mean');
    near(minmax.value, 0, 1e-9, 'minmax');
    near(hourly.value, (12 * 8) / 24, 0.2, 'hourly');
  });

  it('a day with a gap is left out; a week or a month only when all its days are whole', async () => {
    const readings = series(START, START + 14 * DAY + 1, HOUR, () => 8);
    const gappy = readings.filter((p) => p.date < START + 2 * DAY + 3 * HOUR || p.date > START + 2 * DAY + 8 * HOUR);
    assert.deepEqual((await run('TIMESERIES_DEGREE_DAYS', gappy)).map((p) => p.date).includes(START + 2 * DAY), false);
    assert.deepEqual(await run('TIMESERIES_DEGREE_DAYS', readings, { interval: '1w' }), [
      { date: START, value: 70 }, { date: START + 7 * DAY, value: 70 },
    ]);
    assert.deepEqual(await run('TIMESERIES_DEGREE_DAYS', gappy, { interval: '1w' }), [{ date: START + 7 * DAY, value: 70 }]);
    assert.deepEqual(await run('TIMESERIES_DEGREE_DAYS', readings, { interval: 'month' }), [], 'January is not whole');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  The calendar
// ─────────────────────────────────────────────────────────────────────────────

describe('TIMESERIES_DAY_TYPE', () => {
  const week = series(START + 9 * HOUR, START + 7 * DAY, DAY, () => 0); // Monday to Sunday, 09:00

  it('1 on working days, 0 on the others, at each point\'s date', async () => {
    const types = await run('TIMESERIES_DAY_TYPE', week);
    assert.deepEqual(types.map((p) => p.value), [1, 1, 1, 1, 1, 0, 0]);
    assert.deepEqual(types.map((p) => p.date), week.map((p) => p.date));
    assert.deepEqual((await run('TIMESERIES_DAY_TYPE', week, { days: 'lun-sam' })).map((p) => p.value), [1, 1, 1, 1, 1, 1, 0]);
    assert.deepEqual((await run('TIMESERIES_DAY_TYPE', week, { days: 'sat-mon' })).map((p) => p.value), [1, 0, 0, 0, 0, 1, 1]);
    assert.deepEqual((await run('TIMESERIES_DAY_TYPE', week, { days: '1,3,5' })).map((p) => p.value), [1, 0, 1, 0, 1, 0, 0]);
    await assert.rejects(run('TIMESERIES_DAY_TYPE', week, { days: 'mon-fry' }), /unknown day "fry"/);
  });

  it('public holidays — Easter Monday, Ascension and Whit Monday included — and other days off', async () => {
    assert.deepEqual(E.easterSunday(2025), [4, 20]);
    assert.deepEqual(E.easterSunday(2026), [4, 5]);
    const may = series(midnight(2026, 5, 11) + 9 * HOUR, midnight(2026, 5, 30), DAY, () => 0);
    const offs = (types) => types.filter((p) => p.value === 0).map((p) => new Date(p.date).getDate());
    assert.deepEqual(offs(await run('TIMESERIES_DAY_TYPE', may, { publicHolidays: 'france' })), [14, 16, 17, 23, 24, 25]);
    assert.deepEqual(offs(await run('TIMESERIES_DAY_TYPE', may, { publicHolidays: 'none', holidays: '2026-05-15, 18/05/2026' })), [15, 16, 17, 18, 23, 24]);
    assert.ok(E.publicHolidays(2026, 'france-alsace-moselle').includes('2026-04-03'), 'Good Friday');
  });

  it('with an interval, the working days of the interval holding each point', async () => {
    const months = [midnight(2026, 4, 1), midnight(2026, 5, 1)].map((date) => ({ date, value: 0 }));
    const counts = await run('TIMESERIES_DAY_TYPE', months, { interval: 'month', publicHolidays: 'france' });
    assert.deepEqual(counts.map((p) => p.value), [22 - 1, 21 - 4], 'April 2026: Easter Monday; May 2026: 1, 8, 14 and 25 May');
    assert.deepEqual((await run('TIMESERIES_DAY_TYPE', [{ date: START + 3 * DAY, value: 0 }], { interval: '1w' })).map((p) => p.value), [5]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  A building's year, in days: the data the baseline and the savings are learned from
// ─────────────────────────────────────────────────────────────────────────────

const BASELINE_DAYS = 70;
const REPORTING_DAYS = 35;
const BASELINE_END = dayStart(BASELINE_DAYS);
const truth = { constant: 300, dju: 25, workday: 400 };
/** Per day: degree-days, working day, the energy the baseline expects, and what was measured (15 % saved after the baseline). */
const days = Array.from({ length: BASELINE_DAYS + REPORTING_DAYS }, (_, i) => {
  const date = dayStart(i);
  const dju = Math.max(0, 18 - (6 + 5 * Math.sin((2 * Math.PI * (i + 0.5)) / 20)));
  const weekday = new Date(date).getDay();
  const workday = weekday >= 1 && weekday <= 5 ? 1 : 0;
  const expected = truth.constant + truth.dju * dju + truth.workday * workday + 30 * noise(i);
  return { date, dju, workday, expected, measured: i >= BASELINE_DAYS ? expected * 0.85 : expected };
});
const energy = days.map((d) => ({ date: d.date, value: d.measured }));
const djus = days.map((d) => ({ date: d.date, value: d.dju }));
const workdays = days.map((d) => ({ date: d.date, value: d.workday }));
const LEARN = { baselineStart: '2025-01-06', baselineEnd: new Date(BASELINE_END).toISOString(), variableNames: 'DJU, Jour ouvré' };
/** The energy and the degree-days of February and March, the whole months of the data, one point a month. */
const monthlySeries = () => [energy, djus].map((points) => [2, 3].map((month) => ({
  date: midnight(2025, month, 1),
  value: points.filter((p) => new Date(p.date).getMonth() === month - 1).reduce((acc, p) => acc + p.value, 0),
})));
const AFTER = dayStart(BASELINE_DAYS + REPORTING_DAYS) + 3 * HOUR;

/** Ordinary least squares, directly: β, residuals. */
function ols(rows) {
  const p = rows[0].x.length;
  const xtx = new Array(p * p).fill(0);
  const xty = new Array(p).fill(0);
  for (const { x, y } of rows) {
    for (let i = 0; i < p; i++) {
      xty[i] += x[i] * y;
      for (let j = 0; j < p; j++) xtx[i * p + j] += x[i] * x[j];
    }
  }
  const beta = L.solveLinear(xtx, xty, p);
  return { beta, residuals: rows.map(({ x, y }) => y - x.reduce((acc, v, i) => acc + v * beta[i], 0)), xtx };
}

describe('IPMVP_LEARN_BASELINE', () => {
  let model;
  before(async () => {
    model = await run('IPMVP_LEARN_BASELINE', [null, energy, djus, workdays], LEARN, AFTER);
  });

  it('learns energy ≈ a + b·DJU + c·working day over the baseline period only', () => {
    assert.equal(model.model, 'regression');
    assert.equal(model.samples, BASELINE_DAYS);
    assert.equal(model.lastDate, dayStart(BASELINE_DAYS - 1));
    assert.deepEqual(model.ipmvp, { from: START, to: BASELINE_END, variables: ['DJU', 'Jour ouvré'] });
    near(model.coefficients[0], truth.constant, 15, 'constant');
    near(model.coefficients[1], truth.dju, 1.5, 'DJU');
    near(model.coefficients[2], truth.workday, 10, 'working day');
  });

  it('night after night gives the model learned at once, and after the period it no longer changes', async () => {
    let nightly = null;
    for (let i = 1; i <= BASELINE_DAYS + 3; i++) {
      const night = dayStart(i) + 2 * HOUR + 30 * MIN;
      const from = night - 2 * DAY;
      const window = (points) => points.filter((p) => p.date >= from && p.date < night);
      nightly = await run('IPMVP_LEARN_BASELINE', [nightly, window(energy), window(djus), window(workdays)], LEARN, night);
    }
    assert.deepEqual(nightly.coefficients, model.coefficients);
    assert.equal(nightly.samples, model.samples);
    assert.equal(nightly.lag.pairs, model.lag.pairs);
    for (const key of ['xtx', 'xty']) nightly[key].forEach((v, i) => near(v, model[key][i], 1e-9 * Math.abs(model[key][i]) + 1e-9, key));
    near(nightly.yty, model.yty, 1e-9 * model.yty, 'yty');
    const later = await run('IPMVP_LEARN_BASELINE', [nightly, energy, djus, workdays], LEARN, AFTER + 30 * DAY);
    assert.deepEqual(later, nightly, 'the same model, its date included: saving it writes nothing');
  });

  it('with no variable, the mean energy; per month, from the days summed', async () => {
    const mean = await run('IPMVP_LEARN_BASELINE', [null, energy], LEARN, AFTER);
    const baseline = days.slice(0, BASELINE_DAYS);
    near(mean.coefficients[0], baseline.reduce((acc, d) => acc + d.measured, 0) / BASELINE_DAYS, 1e-3, 'mean');
    const monthly = await run('IPMVP_LEARN_BASELINE', [null, ...monthlySeries()], { ...LEARN, baselineStart: '2025-01-01', baselineEnd: '2025-04-01', interval: 'month' }, AFTER);
    assert.equal(monthly.samples, 2, 'February and March');
    await assert.rejects(
      run('IPMVP_LEARN_BASELINE', [null, energy, djus], { ...LEARN, interval: 'month' }, AFTER),
      /the energy has several points in the interval of 2025-01-01: give one point per interval/
    );
  });

  it('refuses another model, a period that ends before it starts, and changing what it learns starts again', async () => {
    const baseline = { model: 'baseline', version: 1, seasonality: 'none', timezone: 'local', interval: '15m', halfLifeDays: 30, clampZ: 4, lastDate: 1, updatedAt: 2, samples: 1, buckets: [[1, 20, 0, 1]] };
    await assert.rejects(run('IPMVP_LEARN_BASELINE', [baseline, energy], LEARN, AFTER), /not an IPMVP baseline/);
    await assert.rejects(run('IPMVP_LEARN_BASELINE', [null, energy], { ...LEARN, baselineEnd: '2024-12-31' }, AFTER), /must come after/);
    await assert.rejects(run('IPMVP_LEARN_BASELINE', [null, energy], { baselineEnd: '2026-01-01' }, AFTER), /invalid "baselineStart"/);
    const fewer = await run('IPMVP_LEARN_BASELINE', [model, energy, djus], LEARN, AFTER);
    assert.equal(fewer.features, 1);
    assert.equal(fewer.samples, BASELINE_DAYS, 'learned again from scratch');
  });

  it('is a regression MODEL_EXPECTED_VALUE reads', async () => {
    const expected = await run('MODEL_EXPECTED_VALUE', [model, 10, 1]);
    near(expected, model.coefficients[0] + 10 * model.coefficients[1] + model.coefficients[2], 1e-9);
  });
});

describe('IPMVP_BASELINE_STATISTICS', () => {
  let model;
  let stats;
  let direct;
  before(async () => {
    model = await run('IPMVP_LEARN_BASELINE', [null, energy, djus, workdays], LEARN, AFTER);
    stats = await run('IPMVP_BASELINE_STATISTICS', model, {}, AFTER);
    direct = ols(days.slice(0, BASELINE_DAYS).map((d) => ({ x: [1, d.dju, d.workday], y: d.measured })));
  });

  it('R², CV(RMSE) and NMBE as computed from the residuals themselves', () => {
    const y = days.slice(0, BASELINE_DAYS).map((d) => d.measured);
    const n = y.length;
    const p = 3;
    const mean = y.reduce((a, b) => a + b, 0) / n;
    const rss = direct.residuals.reduce((acc, e) => acc + e * e, 0);
    const sst = y.reduce((acc, v) => acc + (v - mean) ** 2, 0);
    near(stats.r2, 1 - rss / sst, 1e-6, 'R²');
    near(stats.rmse, Math.sqrt(rss / (n - p)), 1e-4, 'RMSE');
    near(stats.cvrmse, (Math.sqrt(rss / (n - p)) / mean) * 100, 1e-5, 'CV(RMSE)');
    near(stats.nmbe, 0, 1e-6, 'an OLS fit has no bias on its own data');
    near(stats.meanEnergy, mean, 1e-4, 'mean');
    assert.equal(stats.samples, n);
    assert.equal(stats.parameters, p);
  });

  it('standard errors and t-statistics; the autocorrelation of consecutive residuals', () => {
    const n = BASELINE_DAYS;
    const sigma2 = direct.residuals.reduce((acc, e) => acc + e * e, 0) / (n - 3);
    const inverse = [0, 1, 2].map((j) => L.solveLinear(direct.xtx, [0, 1, 2].map((i) => (i === j ? 1 : 0)), 3)[j]);
    stats.coefficients.forEach((c, j) => {
      near(c.standardError, Math.sqrt(sigma2 * inverse[j]), 1e-3 * Math.sqrt(sigma2 * inverse[j]), `se ${c.name}`);
      near(c.tStat, direct.beta[j] / Math.sqrt(sigma2 * inverse[j]), 1e-3 * Math.abs(c.tStat), `t ${c.name}`);
    });
    assert.deepEqual(stats.coefficients.map((c) => c.name), ['constant', 'DJU', 'Jour ouvré']);
    let lagged = 0;
    for (let t = 1; t < n; t++) lagged += direct.residuals[t] * direct.residuals[t - 1];
    const rho = Math.max(0, lagged / (n - 1) / (direct.residuals.reduce((acc, e) => acc + e * e, 0) / n));
    near(stats.autocorrelation, rho, 1e-6, 'ρ');
    near(stats.effectiveSamples, (n * (1 - rho)) / (1 + rho), 1e-4, "n'");
  });

  it('checks against Guideline 14: valid once the period is over', async () => {
    assert.deepEqual(stats.checks, { cvrmse: true, nmbe: true, r2: true, tStats: true });
    assert.equal(stats.complete, true);
    assert.equal(stats.valid, true);
    assert.deepEqual(stats.thresholds, { maxCvrmse: 30, maxNmbe: 10, minR2: 0.75, minTStat: 2 }, 'daily data: the hourly limits');
    const during = await run('IPMVP_BASELINE_STATISTICS', model, {}, BASELINE_END - DAY);
    assert.equal(during.complete, false);
    assert.equal(during.valid, false);
    const strict = await run('IPMVP_BASELINE_STATISTICS', model, { maxCvrmse: 0.5 }, AFTER);
    assert.equal(strict.checks.cvrmse, false);
    const monthly = await run('IPMVP_LEARN_BASELINE', [null, ...monthlySeries()], { ...LEARN, baselineStart: '2025-01-01', baselineEnd: '2025-04-01', interval: 'month' }, AFTER);
    const monthlyStats = await run('IPMVP_BASELINE_STATISTICS', monthly, {}, AFTER);
    assert.equal(monthlyStats.thresholds.maxCvrmse, 15);
    assert.equal(monthlyStats.r2, null, 'two months for two parameters: nothing to tell yet');
    assert.equal(monthlyStats.valid, false);
  });

  it('a variable that explains nothing fails the t-test', async () => {
    const random = days.map((d, i) => ({ date: d.date, value: noise(i * 7 + 3) }));
    const noisy = await run('IPMVP_LEARN_BASELINE', [null, energy, djus, workdays, random], LEARN, AFTER);
    const result = await run('IPMVP_BASELINE_STATISTICS', noisy, {}, AFTER);
    assert.ok(Math.abs(result.coefficients[3].tStat) < 2, String(result.coefficients[3].tStat));
    assert.equal(result.checks.tStats, false);
  });
});

describe('the adjusted baseline and the savings', () => {
  let model;
  let ledger;
  before(async () => {
    model = await run('IPMVP_LEARN_BASELINE', [null, energy, djus, workdays], LEARN, AFTER);
    ledger = await run('IPMVP_TRACK_SAVINGS', [null, model, energy, djus, workdays], {}, AFTER);
  });

  it('IPMVP_ADJUSTED_BASELINE: what the baseline expects, the measure, or the savings, per interval', async () => {
    const reporting = (points) => points.slice(BASELINE_DAYS);
    const adjusted = await run('IPMVP_ADJUSTED_BASELINE', [model, reporting(energy), reporting(djus), reporting(workdays)]);
    assert.equal(adjusted.length, REPORTING_DAYS);
    const savings = await run('IPMVP_ADJUSTED_BASELINE', [model, reporting(energy), reporting(djus), reporting(workdays)], { result: 'savings' });
    const total = (points) => points.reduce((acc, p) => acc + p.value, 0);
    near(total(savings) / total(adjusted), 0.15, 0.01, 'about 15 % saved');
    const moved = await run('IPMVP_ADJUSTED_BASELINE', [model, reporting(energy), reporting(djus), reporting(workdays)], { nonRoutineAdjustment: 50 });
    near(total(moved) - total(adjusted), 50 * REPORTING_DAYS, 1e-6);
    await assert.rejects(run('IPMVP_ADJUSTED_BASELINE', [model, energy, djus]), /learned with 2 variable\(s\), 1 wired/);
  });

  it('IPMVP_TRACK_SAVINGS: the reporting days, from the end of the baseline period', () => {
    assert.equal(ledger.model, 'savings');
    assert.equal(ledger.from, BASELINE_END);
    assert.equal(ledger.rows.length, REPORTING_DAYS);
    assert.equal(ledger.rows[0][0], BASELINE_END);
    const day = days[BASELINE_DAYS];
    near(ledger.rows[0][2], day.measured, 1e-3, 'measured');
    near(ledger.rows[0][1], model.coefficients[0] + model.coefficients[1] * day.dju + model.coefficients[2] * day.workday, 1e-3, 'adjusted');
    assert.equal(ledger.baseline.n, BASELINE_DAYS);
    assert.equal(ledger.baseline.p, 3);
  });

  it('tracking again changes nothing; night after night gives the ledger tracked at once', async () => {
    assert.equal(await run('IPMVP_TRACK_SAVINGS', [ledger, model, energy, djus, workdays], {}, AFTER + DAY), ledger, 'the same ledger: saving it writes nothing');
    let nightly = null;
    for (let i = BASELINE_DAYS - 2; i <= BASELINE_DAYS + REPORTING_DAYS; i++) {
      const night = dayStart(i) + 2 * HOUR + 30 * MIN;
      const window = (points) => points.filter((p) => p.date >= night - 2 * DAY && p.date < night);
      nightly = await run('IPMVP_TRACK_SAVINGS', [nightly, model, window(energy), window(djus), window(workdays)], {}, night);
    }
    assert.deepEqual(nightly.rows, ledger.rows);
  });

  it('before the reporting period the ledger stays empty, and a baseline still learning is no error', async () => {
    const early = await run('IPMVP_LEARN_BASELINE', [null, energy.slice(0, 2), djus.slice(0, 2), workdays.slice(0, 2)], LEARN, dayStart(2));
    assert.equal(early.coefficients, null);
    const empty = await run('IPMVP_TRACK_SAVINGS', [null, early, energy.slice(0, 2), djus.slice(0, 2), workdays.slice(0, 2)], {}, dayStart(2));
    assert.deepEqual(empty.rows, []);
    await assert.rejects(run('IPMVP_TRACK_SAVINGS', [null, early, energy, djus, workdays], {}, AFTER), /no coefficients yet/);
    const utc = await run('IPMVP_LEARN_BASELINE', [null, energy, djus, workdays], { ...LEARN, timezone: 'utc' }, AFTER);
    await assert.rejects(run('IPMVP_TRACK_SAVINGS', [ledger, utc, energy, djus, workdays], {}, AFTER), /kept per "1d" \(local\), the baseline is per "1d" \(utc\)/);
    await assert.rejects(run('IPMVP_TRACK_SAVINGS', [model, model, energy, djus, workdays], {}, AFTER), /first input must be the savings ledger/);
  });

  it('IPMVP_SAVINGS: avoided energy, %, adjusted baseline and measure — all, or a calendar month', async () => {
    const rows = days.slice(BASELINE_DAYS);
    const adjusted = ledger.rows.reduce((acc, row) => acc + row[1], 0);
    const measured = rows.reduce((acc, d) => acc + d.measured, 0);
    near(await run('IPMVP_SAVINGS', ledger, { result: 'measured' }, AFTER), measured, 1e-2);
    near(await run('IPMVP_SAVINGS', ledger, {}, AFTER), adjusted - measured, 1e-2);
    near(await run('IPMVP_SAVINGS', ledger, { result: 'percent' }, AFTER), 15, 1);
    assert.equal(await run('IPMVP_SAVINGS', ledger, { result: 'intervals' }, AFTER), REPORTING_DAYS);
    assert.equal(await run('IPMVP_SAVINGS', ledger, { result: 'intervals', range: 'last' }, AFTER), 1);
    // The reporting period runs from 17 March to 20 April 2025; the run is on 21 April.
    assert.equal(await run('IPMVP_SAVINGS', ledger, { result: 'intervals', range: 'previousMonth' }, AFTER), 15, 'March 17–31');
    assert.equal(await run('IPMVP_SAVINGS', ledger, { result: 'intervals', range: 'currentMonth' }, AFTER), 20, 'April 1–20');
    assert.equal(await run('IPMVP_SAVINGS', ledger, { result: 'intervals', from: '2025-04-01', to: '2025-04-08' }, AFTER), 7);
    await assert.rejects(run('IPMVP_SAVINGS', ledger, { range: 'previousYear' }, AFTER), /no interval tracked in the range "previousYear"/);
    assert.equal(await run('IPMVP_SAVINGS', ledger, { range: 'previousYear', defaultOnEmpty: 0 }, AFTER), 0);
    assert.equal(await run('IPMVP_SAVINGS', null, { result: 'intervals' }, AFTER), 0, 'no ledger yet: nothing tracked');
    await assert.rejects(run('IPMVP_SAVINGS', model, {}, AFTER), /expected the ledger/);
  });

  it('the uncertainty of Guideline 14: t × 1.26 × CV × √((n/n′)(1 + 2/n′)/m) × adjusted baseline', async () => {
    const stats = await run('IPMVP_BASELINE_STATISTICS', model, {}, AFTER);
    const n = BASELINE_DAYS;
    const rho = stats.autocorrelation;
    const nPrime = (n * (1 - rho)) / (1 + rho);
    const adjusted = ledger.rows.reduce((acc, row) => acc + row[1], 0);
    const savings = await run('IPMVP_SAVINGS', ledger, {}, AFTER);
    for (const confidence of [0.68, 0.9]) {
      const t = E.studentT(confidence, n - 3);
      const expected = t * 1.26 * (stats.cvrmse / 100) * Math.sqrt(((n / nPrime) * (1 + 2 / nPrime)) / REPORTING_DAYS) * adjusted;
      near(await run('IPMVP_SAVINGS', ledger, { result: 'uncertainty', confidence }, AFTER), expected, 1e-4 * expected, `at ${confidence}`);
      near(await run('IPMVP_SAVINGS', ledger, { result: 'uncertaintyPercent', confidence }, AFTER), (expected / savings) * 100, 1e-3, `% at ${confidence}`);
    }
    near(E.studentT(0.95, 10), 2.228, 1e-3, 't 95 % 10');
    near(E.studentT(0.9, 10), 1.812, 1e-3, 't 90 % 10');
    near(E.studentT(0.68, 1e6), 0.9945, 1e-3, 't 68 % ∞');
    await assert.rejects(run('IPMVP_SAVINGS', ledger, { confidence: 90 }, AFTER), /invalid "confidence"/);
  });

  it('kept with SAVE_PREDICTIVE_MODEL and read back with LOAD_PREDICTIVE_MODEL; a ledger is not a model to score', async () => {
    const node = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name: 'Compteur', type: 'BIMObject' }, undefined));
    const store = { categoryName: 'IPMVP', label: 'Registre' };
    await run('SAVE_PREDICTIVE_MODEL', [node, ledger], store);
    assert.deepEqual(await run('LOAD_PREDICTIVE_MODEL', node, store), ledger);
    await assert.rejects(run('MODEL_ANOMALY_SCORE', [ledger, 3]), /savings ledger is not a model/);
    await assert.rejects(run('MODEL_EXPECTED_VALUE', ledger), /savings ledger is not a model/);
  });
});

describe('catalog: the energy and IPMVP category', () => {
  it('lists the blocks after predictive maintenance, in English and French', () => {
    const en = H.mod.getAlgorithmCatalog('en');
    const ids = en.categories.map((c) => c.id);
    assert.equal(ids.indexOf('ENERGY'), ids.indexOf('PREDICTIVE') + 1);
    assert.deepEqual(en.algorithms.ENERGY.map((a) => a.name), [
      'TIMESERIES_CONSUMPTION', 'TIMESERIES_DEGREE_DAYS', 'TIMESERIES_DAY_TYPE', 'IPMVP_LEARN_BASELINE',
      'IPMVP_BASELINE_STATISTICS', 'IPMVP_ADJUSTED_BASELINE', 'IPMVP_TRACK_SAVINGS', 'IPMVP_SAVINGS',
    ]);
    const fr = H.mod.getAlgorithmCatalog('fr');
    assert.equal(fr.categories.find((c) => c.id === 'ENERGY').label, 'Énergie et économies (IPMVP)');
    for (const block of fr.algorithms.ENERGY) {
      const english = en.algorithms.ENERGY.find((a) => a.name === block.name);
      assert.notEqual(block.label, english.label, `${block.name}'s label is translated`);
      assert.notEqual(block.description, english.description, `${block.name} is translated`);
      for (const input of block.inputs) {
        assert.notEqual(input.description, english.inputs.find((i) => i.name === input.name).description, `${block.name}.${input.name} is translated`);
      }
      for (const parameter of block.parameters) {
        const source = english.parameters.find((p) => p.name === parameter.name);
        assert.notEqual(parameter.description, source.description, `${block.name}.${parameter.name} is translated`);
      }
    }
  });

  it('a search for IPMVP finds the blocks, and those that keep the models', () => {
    const blocks = Object.values(H.mod.getAlgorithmCatalog('fr').algorithms).flat();
    const found = blocks.filter((b) => b.keywords?.includes('IPMVP')).map((b) => b.name);
    for (const name of ['IPMVP_LEARN_BASELINE', 'IPMVP_SAVINGS', 'TIMESERIES_DEGREE_DAYS', 'LOAD_PREDICTIVE_MODEL', 'SAVE_PREDICTIVE_MODEL']) {
      assert.ok(found.includes(name), name);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  The skill's examples, on a building in memory
// ─────────────────────────────────────────────────────────────────────────────

const SKILL_EXAMPLES = path.join(__dirname, '..', '.claude', 'skills', 'spinal-analysis-workflow', 'reference', 'examples');
const example = (name) => JSON.parse(fs.readFileSync(path.join(SKILL_EXAMPLES, `${name}.json`), 'utf8'));
const timeseries = new SpinalServiceTimeseries();
const graph = new H.SpinalGraph('ipmvp');
const makeNode = (name, type, element) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, element));
const attribute = async (node, label) => {
  const found = await attributeService.findOneAttributeInCategory(node, 'IPMVP', label);
  return found === -1 ? undefined : found.value.get();
};

/** An equipment's BmsDevice endpoint keeping all its history, with these points. */
async function addEndpoint(equipment, name, points) {
  const device = makeNode(`${equipment.getName().get()} device`, 'BmsDevice');
  await equipment.addChild(device, 'hasBmsDevice', PTR_LST);
  const element = new Model();
  element.add_attr({ currentValue: points.length ? points[points.length - 1].value : 0, unit: '' });
  const endpoint = makeNode(name, 'BmsEndpoint', element);
  await attributeService.addAttributeByCategoryName(endpoint, 'default', 'timeSeries maxDay', '-1');
  await device.addChild(endpoint, 'hasBmsEndpoint', PTR_LST);
  for (const point of points) await timeseries.insertFromEndpoint(endpoint.getId().get(), point.value, point.date);
  return endpoint;
}

describe('skill examples: IPMVP on a building', () => {
  const meters = makeNode('Compteurs energie', 'BIMObjectGroup');
  const units = {};
  const NIGHTS = BASELINE_DAYS + REPORTING_DAYS;
  const DATES = { baselineStart: '2025-01-06', baselineEnd: new Date(BASELINE_END).toISOString().slice(0, 10) };
  const withDates = (config) => {
    const blocks = config.executionWorkflow.blocks.map((block) =>
      block.algorithmName === 'IPMVP_LEARN_BASELINE' ? { ...block, parameters: { ...block.parameters, ...DATES, baselineEnd: new Date(BASELINE_END).toISOString() } } : block);
    return { ...config, executionWorkflow: { blocks } };
  };
  const execute = async (name, edit = (config) => config) => {
    const config = edit({ ...example(name), anchorNodeId: meters.getId().get() });
    assert.deepEqual(H.factory.validateConfig(config), [], `${name} is valid`);
    const analysis = await H.factory.createFromJSON(config, graph);
    const service = new H.AnalysisExecutionService(H.manager, H.mod.ALGORITHM_REGISTRY);
    return { analysis, service, run: (time, options = {}) => service.executeAnalysis(analysis, { referenceTime: time, ...options }) };
  };
  const failuresOf = (result) => result.results.filter((w) => !w.success).map((w) => `${w.workNodeName}: ${w.error}`);

  before(async () => {
    const context = new SpinalContext('Gestion des équipements', 'BIMObjectGroupContext');
    await graph.addContext(context);
    await SpinalGraphService.setGraph(graph);
    const category = makeNode('Typologie', 'groupingCategory');
    await context.addChildInContext(category, 'hasCategory', PTR_LST, context);
    const stations = makeNode('Station météo', 'BIMObjectGroup');
    await category.addChildInContext(stations, 'hasGroup', PTR_LST, context);
    const station = makeNode('Station', 'BIMObject');
    await stations.addChildInContext(station, 'groupHasBIMObject', PTR_LST, context);
    const end = dayStart(NIGHTS) + 3 * HOUR;
    await addEndpoint(station, 'Température extérieure', series(START, end, HOUR, outdoor));

    // The degree-days the readings give, then two main meters: one saves 15 % after the baseline, one saves nothing.
    const readings = series(START, end, HOUR, outdoor);
    const dju = new Map((await run('TIMESERIES_DEGREE_DAYS', readings)).map((p) => [p.date, p.value]));
    const index = (saving) => {
      let total = 1e5;
      return series(START, end, HOUR, (t) => {
        const value = total;
        const day = Math.floor((t - START) / DAY + 1e-9);
        const date = dayStart(day);
        const weekday = new Date(date).getDay();
        const expected = truth.constant + truth.dju * (dju.get(date) ?? 0) + truth.workday * (weekday >= 1 && weekday <= 5 ? 1 : 0) + 30 * noise(day);
        total += (expected * (day >= BASELINE_DAYS ? 1 - saving : 1)) / 24;
        return value;
      });
    };
    for (const [name, saving] of [['Compteur général', 0.15], ['Compteur témoin', 0]]) {
      units[name] = makeNode(name, 'BIMObject');
      await meters.addChild(units[name], 'groupHasBIMObject', PTR_LST);
      await addEndpoint(units[name], 'Energy_Consumption', index(saving));
    }
    const other = makeNode('Sans index', 'BIMObject');
    await meters.addChild(other, 'groupHasBIMObject', PTR_LST);
  });

  it('ipmvp-baseline-and-savings-track: night after night, the baseline over its period, then the ledger', async () => {
    const track = await execute('ipmvp-baseline-and-savings-track', withDates);
    for (let night = 1; night <= NIGHTS; night++) {
      const result = await track.run(dayStart(night) + 2 * HOUR + 30 * MIN);
      assert.deepEqual(failuresOf(result), [], `night ${night}`);
      assert.deepEqual(result.results.map((w) => w.workNodeName).sort(), ['Compteur général', 'Compteur témoin'], 'the meters with an index');
    }
    const model = JSON.parse(await attribute(units['Compteur général'], 'Référence IPMVP'));
    assert.equal(model.samples, BASELINE_DAYS, 'every day of the baseline period, once');
    near(model.coefficients[1], truth.dju, 1.5, 'DJU');
    near(model.coefficients[2], truth.workday, 15, 'working day');
    assert.equal(await attribute(units['Compteur général'], 'Référence conforme (ASHRAE 14)'), 'true');
    const ledger = JSON.parse(await attribute(units['Compteur général'], 'Registre des économies'));
    assert.equal(ledger.rows.length, REPORTING_DAYS, 'every reporting day, once');
  });

  it('ipmvp-savings-report: the savings since the end of the baseline, last month\'s, and their uncertainty', async () => {
    const report = await execute('ipmvp-savings-report');
    const result = await report.run(dayStart(NIGHTS) + 3 * HOUR);
    assert.deepEqual(failuresOf(result), []);
    near(Number(await attribute(units['Compteur général'], 'Économies cumulées (%)')), 15, 1.5, 'main meter');
    near(Number(await attribute(units['Compteur témoin'], 'Économies cumulées (%)')), 0, 1.5, 'control meter');
    const kwh = Number(await attribute(units['Compteur général'], 'Économies cumulées (kWh)'));
    assert.ok(kwh > 0.12 * 1000 * (REPORTING_DAYS - 1) * 0.5, String(kwh));
    const uncertainty = Number(await attribute(units['Compteur général'], 'Incertitude des économies à 90 % (%)'));
    assert.ok(uncertainty > 0 && uncertainty < 50, String(uncertainty));
    assert.ok(Number(await attribute(units['Compteur général'], 'Économies du mois précédent (kWh)')) > 0, 'March');
    assert.ok(Number(await attribute(units['Compteur général'], 'R² de la référence')) > 0.9);
    assert.ok(Number(await attribute(units['Compteur général'], 'CV(RMSE) de la référence (%)')) < 10);
  });

  it('the report writes nothing before the reporting period; a simulation of the tracking saves nothing', async () => {
    const fresh = makeNode('Compteur neuf', 'BIMObject');
    await meters.addChild(fresh, 'groupHasBIMObject', PTR_LST);
    await addEndpoint(fresh, 'Energy_Consumption', series(START, START + 3 * DAY, HOUR, (t, i) => 10 * i));
    const report = await execute('ipmvp-savings-report', (config) => ({ ...config, analysisName: 'Rapport, avant le suivi' }));
    assert.deepEqual(failuresOf(await report.run(START + 3 * DAY)), []);
    assert.equal(await attribute(fresh, 'Économies cumulées (kWh)'), undefined);
    const track = await execute('ipmvp-baseline-and-savings-track', (config) => ({ ...withDates(config), analysisName: 'Simulation du suivi' }));
    const result = await track.service.executeAnalysis(track.analysis, { referenceTime: START + 2 * DAY + 2 * HOUR, dryRun: true });
    assert.deepEqual(failuresOf(result), []);
    assert.equal(await attribute(fresh, 'Référence IPMVP'), undefined);
  });
});
