'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const { Model } = require('spinal-core-connectorjs_type');
const { SpinalGraphService, SpinalContext, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const { SpinalServiceTimeseries } = require('spinal-model-timeseries');

/**
 * Validation on history: the predictive-maintenance and IPMVP analytics of the skill, unchanged,
 * on a building whose endpoints have months of realistic history (seasons, occupancy, weekends,
 * public holidays, weather and sensor noise) whose truth is known — the analytic created today,
 * the history learned with « Rejouer » → « Rattrapage », the detection replayed over the past.
 *
 * What a BOS without history (BOS-DEMO) cannot show: how close the results are to the truth.
 * VALIDATION_REPORT=1 prints the figures.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const QUARTER = 15 * MIN;
const report = (...lines) => { if (process.env.VALIDATION_REPORT) console.log(...lines); };

/** A seeded generator: the same history at every run. */
function random(seed) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, gaussian };
}

const SKILL_EXAMPLES = path.join(__dirname, '..', '.claude', 'skills', 'spinal-analysis-workflow', 'reference', 'examples');
const example = (name) => JSON.parse(fs.readFileSync(path.join(SKILL_EXAMPLES, `${name}.json`), 'utf8'));
const timeseries = new SpinalServiceTimeseries();
const replays = new H.mod.AnalysisReplayService(H.manager, H.mod.ALGORITHM_REGISTRY);
const executions = new H.AnalysisExecutionService(H.manager, H.mod.ALGORITHM_REGISTRY);
const makeNode = (name, type, element) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, element));
const attribute = async (node, category, label) => {
  const found = await attributeService.findOneAttributeInCategory(node, category, label).catch(() => -1);
  return found === -1 ? undefined : found.value.get();
};

/** An endpoint keeping all its history (timeSeries maxDay -1), under `parent`, with these points. */
async function addEndpoint(parent, relation, name, points) {
  const element = new Model();
  element.add_attr({ currentValue: points.length ? points[points.length - 1].value : 0, unit: '' });
  const endpoint = makeNode(name, 'BmsEndpoint', element);
  await attributeService.addAttributeByCategoryName(endpoint, 'default', 'timeSeries maxDay', '-1');
  await parent.addChild(endpoint, relation, PTR_LST);
  for (const point of points) await timeseries.insertFromEndpoint(endpoint.getId().get(), point.value, point.date);
  return endpoint;
}

async function createAnalysis(config, graph) {
  assert.deepEqual(H.factory.validateConfig(config), [], `${config.analysisName} is valid`);
  return H.factory.createFromJSON(config, graph);
}

const failedRuns = (result) => result.runs.filter((run) => run.errors.length || run.failedWorkNodes > 0 || run.blockErrors > 0)
  .map((run) => `${new Date(run.time).toISOString()}: ${run.failedWorkNodes} failed, ${run.blockErrors} block errors: ${run.errors.join('; ')}`);

const localTime = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();

// ─────────────────────────────────────────────────────────────────────────────
//  Air handling units: supply air and filter, March to June 2026
// ─────────────────────────────────────────────────────────────────────────────

describe('predictive maintenance on 4 months of history, replayed', () => {
  const graph = new H.SpinalGraph('history-predictive');
  const group = makeNode('CTA bâtiment A', 'BIMObjectGroup');
  const units = {};
  const endpoints = {};
  const START = localTime(2026, 3, 2); // a Monday
  const HOLIDAYS = new Set(['2026-04-06', '2026-05-01', '2026-05-08', '2026-05-14', '2026-05-25']);
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const occupied = (t) => {
    const d = new Date(t);
    const working = d.getDay() >= 1 && d.getDay() <= 5 && !HOLIDAYS.has(dayKey(t));
    return working && d.getHours() >= 7 && d.getHours() < 19;
  };

  // CTA 2 blows warm on Tuesday 21 April 2026, 10:00 to 16:00 (a heating valve stuck open).
  const FAULT_FROM = localTime(2026, 4, 21, 10);
  const FAULT_TO = localTime(2026, 4, 21, 16);
  // CTA 1's filter clogs from 95 Pa, 1.2 Pa a day while the fan runs: 250 Pa on day 129.
  const CLOG_START = 95;
  const CLOG_RATE = 1.2;
  const TRUE_CROSSING = START + ((250 - CLOG_START) / CLOG_RATE) * DAY;

  before(async () => {
    for (const name of ['CTA 1', 'CTA 2']) {
      units[name] = makeNode(name, 'BIMObject');
      await group.addChild(units[name], 'groupHasBIMObject', PTR_LST);
    }
    const supplyEnd = localTime(2026, 4, 24);
    for (const name of ['CTA 1', 'CTA 2']) {
      const rng = random(name === 'CTA 1' ? 11 : 12);
      let drift = 0;
      const points = [];
      for (let t = START; t < supplyEnd; t += QUARTER) {
        // 19 °C when occupied, 15 °C setback otherwise, a slow drift (AR(1)) and sensor noise.
        drift = 0.98 * drift + 0.05 * rng.gaussian();
        const fault = name === 'CTA 2' && t >= FAULT_FROM && t < FAULT_TO ? 6 : 0;
        points.push({ date: t, value: (occupied(t) ? 19 : 15) + drift + 0.3 * rng.gaussian() + fault });
      }
      endpoints[`supply ${name}`] = await addEndpoint(units[name], 'hasBmsEndpoint', 'Température de soufflage', points);
    }
    // Filters, hourly, until the end of June: measured only while the fan runs (occupied hours);
    // a fan stopped reads about 2 Pa. CTA 2's filter was just changed and stays near 90 Pa.
    const filterEnd = localTime(2026, 7, 1);
    for (const name of ['CTA 1', 'CTA 2']) {
      const rng = random(name === 'CTA 1' ? 21 : 22);
      const points = [];
      for (let t = START; t < filterEnd; t += HOUR) {
        const clean = name === 'CTA 1' ? CLOG_START + (CLOG_RATE * (t - START)) / DAY : 90;
        points.push({ date: t, value: occupied(t) ? clean + 4 * rng.gaussian() : 2 + rng.uniform() });
      }
      endpoints[`filter ${name}`] = await addEndpoint(units[name], 'hasBmsEndpoint', 'Perte de charge filtre', points);
    }
  });

  it('endpoint-normal-behaviour-learn, created today, learns 7 weeks of history in one catch-up', async () => {
    const config = { ...example('endpoint-normal-behaviour-learn'), anchorNodeId: group.getId().get() };
    const analysis = await createAnalysis(config, graph);
    const from = START + DAY + 2 * HOUR;
    const to = localTime(2026, 4, 20, 3); // the night before the fault
    const plan = await replays.planReplay(analysis, { from, to });
    assert.deepEqual(plan.problems, []);
    assert.ok(plan.blocks.some((note) => note.algorithm === 'SAVE_PREDICTIVE_MODEL' && note.behaviour === 'learn'));

    // A preview learns nothing: it writes nothing.
    const preview = await replays.replay(analysis, { mode: 'preview', from, to });
    assert.deepEqual(failedRuns(preview), []);
    assert.equal(await attribute(endpoints['supply CTA 1'], 'Maintenance prédictive', 'Comportement normal'), undefined);

    const caughtUp = await replays.replay(analysis, { mode: 'write', from, to });
    assert.deepEqual(failedRuns(caughtUp), []);
    assert.equal(caughtUp.runs.length, 49);
    for (const name of ['CTA 1', 'CTA 2']) {
      const model = JSON.parse(await attribute(endpoints[`supply ${name}`], 'Maintenance prédictive', 'Comportement normal'));
      // Every quarter from the first point to the last run (02:30), once — the summer-time night has 92.
      const lastRun = caughtUp.runs[caughtUp.runs.length - 1].time;
      assert.equal(model.samples, (lastRun - START) / QUARTER, `${name}: every quarter, once`);
      // The normal of a working Wednesday at 11:00 and of a Sunday at 11:00, against the truth (19 and 15 °C).
      const bucket = (weekday, hour) => model.buckets[((weekday + 6) % 7) * 24 + hour];
      const meanOf = (b) => b[1];
      report(`  ${name} learned: Wed 11h ${meanOf(bucket(3, 11)).toFixed(2)} °C, Sun 11h ${meanOf(bucket(0, 11)).toFixed(2)} °C`);
      assert.ok(Math.abs(meanOf(bucket(3, 11)) - 19) < 0.6, `${name} weekday`);
      assert.ok(Math.abs(meanOf(bucket(0, 11)) - 15) < 0.6, `${name} Sunday`);
    }
  });

  it('endpoint-anomaly-detect, replayed hour by hour over the fault: finds it, and little else', async () => {
    const base = example('endpoint-anomaly-detect');
    // The same analytic, hourly, with its score also written to a timeseries so a preview lists it.
    const config = {
      ...base,
      analysisName: `${base.analysisName} (validation)`,
      anchorNodeId: group.getId().get(),
      triggers: [{ id: 'hourly', type: 'CRON', cronExpression: '0 * * * *' }],
      executionWorkflow: { blocks: [
        ...base.executionWorkflow.blocks,
        { ref: 'Score listé', algorithmName: 'PUSH_ENDPOINT_VALUE', inputs: ['$node', 'Score'] },
      ] },
    };
    const analysis = await createAnalysis(config, graph);
    const from = localTime(2026, 4, 20, 1);
    const to = localTime(2026, 4, 23, 23);
    const preview = await replays.replay(analysis, { mode: 'preview', from, to });
    assert.deepEqual(failedRuns(preview), []);

    const scores = { 'CTA 1': [], 'CTA 2': [] };
    for (const write of preview.writes) {
      const unit = write.workNode && scores[write.workNode] ? write.workNode : null;
      assert.equal(write.written, false, 'a preview writes nothing');
      // The work node is the endpoint; its unit is told by which endpoint it is.
      const name = write.targetId === endpoints['supply CTA 1'].getId().get() ? 'CTA 1' : 'CTA 2';
      scores[unit ?? name].push({ time: write.runTime, score: Number(write.value) });
    }
    // The last hour of a run at t is [t - 1h, t): it holds the fault when it overlaps it.
    const inFault = (time) => time > FAULT_FROM && time - HOUR < FAULT_TO;
    const flagged = (list, test) => list.filter((s) => test(s.time) && Math.abs(s.score) > 4).length;
    const total = (list, test) => list.filter((s) => test(s.time)).length;
    const faultHours = total(scores['CTA 2'], inFault);
    const detected = flagged(scores['CTA 2'], inFault);
    const falseAlarms = flagged(scores['CTA 2'], (t) => !inFault(t)) + flagged(scores['CTA 1'], () => true);
    const normalHours = total(scores['CTA 2'], (t) => !inFault(t)) + scores['CTA 1'].length;
    report(`  anomaly: ${detected}/${faultHours} fault hours flagged, ${falseAlarms}/${normalHours} normal hours flagged (|score| > 4)`);
    assert.ok(faultHours >= 6);
    assert.ok(detected >= faultHours - 1, `recall: ${detected}/${faultHours}`);
    assert.ok(falseAlarms / normalHours <= 0.02, `false alarms: ${falseAlarms}/${normalHours}`);
  });

  it('filter-clogging-forecast, replayed every morning: the days before 250 Pa against the truth', async () => {
    const base = example('filter-clogging-forecast');
    const config = {
      ...base,
      analysisName: `${base.analysisName} (validation)`,
      anchorNodeId: group.getId().get(),
      executionWorkflow: { blocks: [
        ...base.executionWorkflow.blocks,
        { ref: 'Jours listés', algorithmName: 'PUSH_ENDPOINT_VALUE', inputs: ['$node', 'Jours restants'] },
      ] },
    };
    const analysis = await createAnalysis(config, graph);
    const preview = await replays.replay(analysis, { mode: 'preview', from: START + 31 * DAY, to: localTime(2026, 6, 30, 7) });
    assert.deepEqual(failedRuns(preview), []);

    const clogging = preview.writes.filter((write) => write.targetId === endpoints['filter CTA 1'].getId().get());
    const clean = preview.writes.filter((write) => write.targetId === endpoints['filter CTA 2'].getId().get());
    const errors = clogging.map((write) => ({
      time: write.runTime,
      predicted: Number(write.value),
      truth: (TRUE_CROSSING - write.runTime) / DAY,
    }));
    const lastMonth = errors.filter((e) => e.truth <= 60 && e.truth >= 0);
    const worst = Math.max(...lastMonth.map((e) => Math.abs(e.predicted - e.truth)));
    const mean = lastMonth.reduce((sum, e) => sum + Math.abs(e.predicted - e.truth), 0) / lastMonth.length;
    report(`  filter: ${clogging.length} mornings; over the last 60 days before 250 Pa, error mean ${mean.toFixed(1)} d, worst ${worst.toFixed(1)} d`);
    for (const sample of [60, 30, 14, 7]) {
      const e = errors.reduce((best, x) => (Math.abs(x.truth - sample) < Math.abs(best.truth - sample) ? x : best));
      report(`    ${e.truth.toFixed(1)} days before: predicted ${e.predicted}`);
    }
    assert.ok(mean <= 6, `mean error ${mean}`);
    assert.ok(clean.every((write) => Number(write.value) === 365), 'a clean filter is never forecast to clog');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  IPMVP: 2025 as the baseline year, savings from January 2026
// ─────────────────────────────────────────────────────────────────────────────

describe('IPMVP on 14 months of history, learned with a catch-up', () => {
  const graph = new H.SpinalGraph('history-ipmvp');
  const meters = makeNode('Compteurs energie', 'BIMObjectGroup');
  const units = {};
  const START = localTime(2025, 1, 1);
  const BASELINE_END = localTime(2026, 1, 1);
  const END = localTime(2026, 3, 1);
  const SAVING = 0.15;
  const truth = { constant: 180, dju: 11, workday: 95 };
  const HOLIDAYS = new Set(['2025-01-01', '2025-04-21', '2025-05-01', '2025-05-08', '2025-05-29', '2025-06-09', '2025-07-14',
    '2025-08-15', '2025-11-01', '2025-11-11', '2025-12-25', '2026-01-01']);
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const isWorkday = (t) => { const d = new Date(t); return d.getDay() >= 1 && d.getDay() <= 5 && !HOLIDAYS.has(dayKey(t)); };
  /** Kept per day by the generator: the energy each meter would have used without savings. */
  const dailyTruth = new Map();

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
    const device = makeNode('Station device', 'BmsDevice');
    await station.addChild(device, 'hasBmsDevice', PTR_LST);

    // Outdoor temperature, hourly: seasons (5 °C in January, 21 °C in July), a day/night swing, weather spells (AR(1)).
    const rng = random(7);
    let spell = 0;
    const outdoor = [];
    const dailyMean = new Map();
    for (let t = START; t < END + DAY; t += HOUR) {
      if (new Date(t).getHours() === 0) spell = 0.85 * spell + 1.6 * rng.gaussian();
      const doy = (t - START) / DAY;
      const value = 13 - 8 * Math.cos((2 * Math.PI * (doy - 15)) / 365) + 4 * Math.sin((2 * Math.PI * (new Date(t).getHours() - 9)) / 24) + spell + 0.4 * rng.gaussian();
      outdoor.push({ date: t, value });
      const key = dayKey(t);
      dailyMean.set(key, [...(dailyMean.get(key) ?? []), value]);
    }
    await addEndpoint(device, 'hasBmsEndpoint', 'Température extérieure', outdoor);

    // Two meters, hourly index: the main one saves 15 % from 2026, the control one nothing.
    for (const [name, saving, seed] of [['Compteur général', SAVING, 31], ['Compteur témoin', 0, 32]]) {
      const meterRng = random(seed);
      units[name] = makeNode(name, 'BIMObject');
      await meters.addChild(units[name], 'groupHasBIMObject', PTR_LST);
      const meterDevice = makeNode(`${name} device`, 'BmsDevice');
      await units[name].addChild(meterDevice, 'hasBmsDevice', PTR_LST);
      let index = 250_000;
      const points = [];
      for (let day = START; day < END; day = new Date(new Date(day).setDate(new Date(day).getDate() + 1)).getTime()) {
        const temps = dailyMean.get(dayKey(day));
        const dju = Math.max(0, 18 - temps.reduce((a, b) => a + b, 0) / temps.length);
        const baseline = truth.constant + truth.dju * dju + truth.workday * (isWorkday(day) ? 1 : 0) + 12 * meterRng.gaussian();
        const energy = baseline * (day >= BASELINE_END ? 1 - saving : 1);
        if (name === 'Compteur général') dailyTruth.set(dayKey(day), { baseline, energy });
        // Spread over the day's hours: more while occupied.
        const next = new Date(new Date(day).setDate(new Date(day).getDate() + 1)).getTime();
        const hours = Math.round((next - day) / HOUR);
        const weights = Array.from({ length: hours }, (_, h) => (h >= 7 && h < 19 ? 3 : 1));
        const sum = weights.reduce((a, b) => a + b, 0);
        for (let h = 0; h < hours; h++) {
          points.push({ date: day + h * HOUR, value: index });
          index += (energy * weights[h]) / sum;
        }
      }
      points.push({ date: END, value: index });
      await addEndpoint(meterDevice, 'hasBmsEndpoint', 'Energy_Consumption', points);
    }
  });

  it('ipmvp-baseline-and-savings-track, created today: a catch-up over 14 months learns the baseline and the ledger', async () => {
    const base = example('ipmvp-baseline-and-savings-track');
    const config = {
      ...base,
      anchorNodeId: meters.getId().get(),
      executionWorkflow: { blocks: base.executionWorkflow.blocks.map((block) => (block.algorithmName === 'IPMVP_LEARN_BASELINE'
        ? { ...block, parameters: { ...block.parameters, baselineStart: '2025-01-01', baselineEnd: '2026-01-01' } }
        : block)) },
    };
    const analysis = await createAnalysis(config, graph);
    const caughtUp = await replays.replay(analysis, { mode: 'write', from: localTime(2025, 1, 2, 2), to: localTime(2026, 3, 1, 3) });
    assert.deepEqual(failedRuns(caughtUp), []);
    assert.equal(caughtUp.runs.length, 424);

    // What a catch-up does not write (attributes: the present, held in a replay) the next nightly run writes.
    assert.equal(await attribute(units['Compteur général'], 'IPMVP', 'Référence conforme (ASHRAE 14)'), undefined);
    const nightly = await executions.executeAnalysis(analysis, { referenceTime: localTime(2026, 3, 2, 2, 30) });
    assert.deepEqual(nightly.results.filter((w) => !w.success).map((w) => w.error), []);

    const model = JSON.parse(await attribute(units['Compteur général'], 'IPMVP', 'Référence IPMVP'));
    const [a, b, c] = model.coefficients;
    report(`  baseline: ${model.samples} days, E = ${a.toFixed(1)} + ${b.toFixed(2)}·DJU + ${c.toFixed(1)}·jour ouvré (truth ${truth.constant} + ${truth.dju}·DJU + ${truth.workday})`);
    assert.ok(model.samples >= 360, `days learned: ${model.samples}`);
    assert.ok(Math.abs(b - truth.dju) < 1, `DJU: ${b}`);
    assert.ok(Math.abs(c - truth.workday) < 8, `working day: ${c}`);
    assert.equal(await attribute(units['Compteur général'], 'IPMVP', 'Référence conforme (ASHRAE 14)'), 'true');
    const ledger = JSON.parse(await attribute(units['Compteur général'], 'IPMVP', 'Registre des économies'));
    assert.ok(ledger.rows.length >= 58, `reporting days tracked: ${ledger.rows.length}`);
  });

  it('ipmvp-savings-report: 15 % found on the main meter, 0 on the control, the truth inside the 90 % band', async () => {
    const config = { ...example('ipmvp-savings-report'), anchorNodeId: meters.getId().get() };
    const analysis = await createAnalysis(config, graph);
    const result = await executions.executeAnalysis(analysis, { referenceTime: localTime(2026, 3, 1, 3) });
    assert.deepEqual(result.results.filter((w) => !w.success).map((w) => w.error), []);

    const read = async (unit, label) => Number(await attribute(units[unit], 'IPMVP', label));
    const percent = await read('Compteur général', 'Économies cumulées (%)');
    const kwh = await read('Compteur général', 'Économies cumulées (kWh)');
    const uncertainty = await read('Compteur général', 'Incertitude des économies à 90 % (%)');
    const control = await read('Compteur témoin', 'Économies cumulées (%)');
    let trueKwh = 0;
    for (const [key, day] of dailyTruth) if (key >= '2026-01-01' && key < '2026-03-01') trueKwh += day.baseline - day.energy;
    report(`  savings: ${percent.toFixed(1)} % (${kwh.toFixed(0)} kWh) ± ${uncertainty.toFixed(1)} %, truth 15 % (${trueKwh.toFixed(0)} kWh); control meter ${control.toFixed(1)} %`);
    report(`  baseline R² ${await read('Compteur général', 'R² de la référence')}, CV(RMSE) ${await read('Compteur général', 'CV(RMSE) de la référence (%)')} %`);
    assert.ok(Math.abs(percent - 15) <= 2, `main meter: ${percent} %`);
    assert.ok(Math.abs(control) <= 2, `control meter: ${control} %`);
    assert.ok(Math.abs(kwh - trueKwh) <= (uncertainty / 100) * kwh, `the truth (${trueKwh} kWh) inside ${kwh} ± ${uncertainty} %`);
  });
});
