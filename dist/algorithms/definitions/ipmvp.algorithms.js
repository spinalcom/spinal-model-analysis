"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IPMVP_ALGORITHMS = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const core_1 = require("./core");
const learning_1 = require("./learning");
const energy_1 = require("./energy");
/**
 * Energy and the measurement and verification of savings (IPMVP).
 *
 * - From the building's measures, per interval: TIMESERIES_CONSUMPTION (the energy of each day from a
 *   meter's index or a power), TIMESERIES_DEGREE_DAYS (heating or cooling degree-days from the outdoor
 *   temperature), TIMESERIES_DAY_TYPE (1 on working days, 0 on the others: a calendar variable).
 * - The baseline (IPMVP options B and C): IPMVP_LEARN_BASELINE learns, over the baseline period, how the
 *   energy depends on these variables (energy ≈ a + b₁·variable₁ + …), one interval at a time, and stops
 *   at the end of the period; IPMVP_BASELINE_STATISTICS says whether it is good enough (R², CV(RMSE),
 *   NMBE, t-statistics: ASHRAE Guideline 14).
 * - The savings: IPMVP_ADJUSTED_BASELINE gives what the baseline expects for the reporting period's
 *   conditions next to what was measured; IPMVP_TRACK_SAVINGS keeps both, interval by interval, in a
 *   ledger (an attribute, like a model); IPMVP_SAVINGS totals it — avoided energy, %, uncertainty.
 * Models and ledgers are kept with LOAD_PREDICTIVE_MODEL / SAVE_PREDICTIVE_MODEL.
 */
const ZONES = ['local', 'utc'];
const referenceTimeOf = (context) => { var _a, _b; return (_b = (_a = context === null || context === void 0 ? void 0 : context.execution) === null || _a === void 0 ? void 0 : _a.referenceTime) !== null && _b !== void 0 ? _b : Date.now(); };
const zoneOf = (params) => (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.timezone, 'timezone', ZONES, 'local');
const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';
const TIMEZONE_PARAM = {
    name: 'timezone',
    type: 'string',
    description: 'The clock the days and months follow: "local" (the server\'s, default) or "utc".',
    options: [...ZONES],
    default: 'local',
    required: false,
};
const INTERVAL_PARAM = (what, fallback = '1d') => ({
    name: 'interval',
    type: 'string',
    description: `${what}: "1d" (default), "1h", "1w", or calendar months: "month".`,
    default: fallback,
    required: false,
});
const DEFAULT_ON_EMPTY = (what) => ({
    name: 'defaultOnEmpty',
    type: 'number',
    description: `Value to return when ${what}. If omitted, the block fails.`,
    required: false,
});
function onEmpty(params, name, what) {
    if (isBlank(params === null || params === void 0 ? void 0 : params.defaultOnEmpty))
        throw new Error(`${name}: ${what} — set "defaultOnEmpty" to return a value instead`);
    return (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.defaultOnEmpty, 'defaultOnEmpty', 0);
}
const optionalDate = (value, label, zone) => isBlank(value) ? null : (0, energy_1.parseDate)(value, label, zone);
/** The inputs [model, energy, variable…] of the blocks that take a baseline. */
function baselineInputs(input, name, minimum, shape) {
    if (!Array.isArray(input) || input.length < minimum)
        throw new Error(`${name} expects ${shape}`);
    return input;
}
const MODEL_INPUT = {
    name: 'model',
    types: ['object', 'string'],
    description: 'The baseline, from IPMVP_LEARN_BASELINE or LOAD_PREDICTIVE_MODEL.',
    required: true,
};
const ENERGY_INPUT = {
    name: 'energy',
    types: ['SpinalDateValue[]'],
    description: 'The energy measured per interval ({ date, value }[]), e.g. TIMESERIES_CONSUMPTION per day.',
    required: true,
};
const VARIABLES_INPUT = {
    name: 'variables',
    types: ['SpinalDateValue[]'],
    description: 'The variables the energy depends on, one series per input, in the order the baseline learned them (e.g. degree-days, then the day type).',
    required: false,
    variadic: true,
};
const IPMVP_KEYWORDS = [
    'IPMVP', 'M&V', 'mesure et vérification', 'measurement and verification', 'économies', 'économie d\'énergie',
    'savings', 'energy savings', 'CPE', 'contrat de performance énergétique', 'performance énergétique', 'EVO',
    'ASHRAE', 'Guideline 14',
];
exports.IPMVP_ALGORITHMS = [
    (0, core_1.createAlgorithm)({
        name: 'TIMESERIES_CONSUMPTION',
        description: 'The energy of each day (or hour, week, month) from a meter, dated at the interval\'s start. "source": ' +
            '"index" (default) for a counter that only grows (kWh, m³): each step between two readings is shared out over ' +
            'its time, so a day gets its part of a step across midnight; a reading lower than the one before is a counter ' +
            'that restarted from 0 (a meter replaced, a rollover) and counts as the new reading — remove momentary dropouts ' +
            'first with TIMESERIES_DESPIKE. "power" for an instantaneous power, integrated over time: kW gives kWh; readings ' +
            'more than "maxGap" apart are not integrated across. An interval is given only when the readings cover it — ' +
            'one at or before its start, one at or after its end — so the partial days at the edges of a window are left ' +
            'out, and the next run gives them whole: read the window with GET_ENDPOINT_TIMESERIES "includeValueAtBegin".',
        inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'The meter\'s readings ({ date, value }[]): an index, or a power.', required: true }],
        outputType: 'SpinalDateValue[]',
        parameters: [
            { name: 'source', type: 'string', description: '"index" (default): a counter that only grows. "power": an instantaneous power, integrated over time.', options: [...energy_1.METER_SOURCES], default: 'index', required: false },
            INTERVAL_PARAM('The length of an interval'),
            { name: 'factor', type: 'number', description: 'Multiplies the result (default 1): a pulse weight, 0.001 for a power in W to get kWh…', default: 1, required: false },
            { name: 'maxGap', type: 'string', description: 'Power only: readings further apart than this are not integrated across, and the intervals they span are left out (default "1h"; "0": always integrated).', default: '1h', required: false },
            { name: 'partial', type: 'boolean', description: 'Also give the intervals the readings only partly cover, with what they cover (default false).', default: false, required: false },
            TIMEZONE_PARAM,
        ],
        keywords: [
            'consommation', 'consumption', 'énergie', 'energy', 'index', 'compteur', 'meter', 'kWh', 'm3', 'm³', 'relevé',
            'puissance', 'power', 'intégrer', 'integrate', 'journalière', 'daily', 'mensuelle', 'monthly', 'delta',
            ...IPMVP_KEYWORDS,
        ],
        run: (input, params) => __awaiter(void 0, void 0, void 0, function* () {
            var _a;
            const name = 'TIMESERIES_CONSUMPTION';
            const zone = zoneOf(params);
            const periods = (0, learning_1.periodsOf)(isBlank(params === null || params === void 0 ? void 0 : params.interval) ? '1d' : params === null || params === void 0 ? void 0 : params.interval, zone);
            const maxGap = String((_a = params === null || params === void 0 ? void 0 : params.maxGap) !== null && _a !== void 0 ? _a : '').trim();
            return (0, energy_1.consumptionPerInterval)((0, learning_1.toPoints)(input, name), periods, {
                source: (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.source, 'source', energy_1.METER_SOURCES, 'index'),
                maxGapMs: maxGap === '' ? (0, learning_1.parseDuration)('1h', 'maxGap') : maxGap === '0' ? 0 : (0, learning_1.parseDuration)(maxGap, 'maxGap'),
                factor: (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.factor, 'factor', 1),
                partial: (params === null || params === void 0 ? void 0 : params.partial) === true || (params === null || params === void 0 ? void 0 : params.partial) === 'true',
            });
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'TIMESERIES_DEGREE_DAYS',
        description: 'Degree-days (DJU) from the outdoor temperature: for each day, how far it was below the base (heating, ' +
            'default) or above it (cooling), summed over each interval — the weather variable of an energy baseline. ' +
            '"method": "mean" (default) takes the day\'s mean temperature, time-weighted; "minmax" (min + max) / 2 of the ' +
            'day\'s readings, the Météo-France convention; "hourly" counts each hour on its own (/ 24), so a mild day ' +
            'with cold hours still counts. A day is given only when the readings cover it, with no gap longer than ' +
            '"maxGap"; an interval of several days only when all its days are covered — the partial days at the edges ' +
            'of a window are left out, the next run gives them whole. Dated at the interval\'s start.',
        inputs: [{ name: 'temperature', types: ['SpinalDateValue[]'], description: 'The outdoor temperature ({ date, value }[]), in °C.', required: true }],
        outputType: 'SpinalDateValue[]',
        parameters: [
            { name: 'kind', type: 'string', description: '"heating" (default): degrees below the base. "cooling": degrees above it.', options: [...energy_1.DEGREE_DAY_KINDS], default: 'heating', required: false },
            { name: 'base', type: 'number', description: 'The base temperature, °C (default 18, the usual base of French DJU). The temperature above which the building no longer needs heating (below which, for cooling).', default: 18, required: false },
            { name: 'method', type: 'string', description: '"mean" (default): from the day\'s time-weighted mean. "minmax": from (min + max) / 2. "hourly": each hour on its own, / 24.', options: [...energy_1.DEGREE_DAY_METHODS], default: 'mean', required: false },
            INTERVAL_PARAM('Degree-days are summed per interval'),
            { name: 'maxGap', type: 'string', description: 'A day with readings further apart than this is left out (default "3h"; "0": no limit).', default: '3h', required: false },
            TIMEZONE_PARAM,
        ],
        keywords: [
            'DJU', 'degrés-jours', 'degrés jours', 'degree days', 'HDD', 'CDD', 'chauffage', 'heating', 'climatisation',
            'cooling', 'rafraîchissement', 'météo', 'weather', 'température extérieure', 'outdoor temperature', 'COSTIC',
            'signature énergétique', 'energy signature', ...IPMVP_KEYWORDS,
        ],
        run: (input, params) => __awaiter(void 0, void 0, void 0, function* () {
            var _b;
            const name = 'TIMESERIES_DEGREE_DAYS';
            const zone = zoneOf(params);
            const maxGap = String((_b = params === null || params === void 0 ? void 0 : params.maxGap) !== null && _b !== void 0 ? _b : '').trim();
            return (0, energy_1.degreeDaysPerInterval)((0, learning_1.toPoints)(input, name), (0, learning_1.periodsOf)(isBlank(params === null || params === void 0 ? void 0 : params.interval) ? '1d' : params === null || params === void 0 ? void 0 : params.interval, zone), {
                kind: (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.kind, 'kind', energy_1.DEGREE_DAY_KINDS, 'heating'),
                base: (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.base, 'base', 18),
                method: (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.method, 'method', energy_1.DEGREE_DAY_METHODS, 'mean'),
                maxGapMs: maxGap === '' ? (0, learning_1.parseDuration)('3h', 'maxGap') : maxGap === '0' ? 0 : (0, learning_1.parseDuration)(maxGap, 'maxGap'),
                timezone: zone,
            });
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'TIMESERIES_DAY_TYPE',
        description: 'A calendar variable: for each point of a series, 1 when its day is a working day — one of "days" (Monday to ' +
            'Friday by default), not a holiday — else 0, at the point\'s date. Wire the daily energy series: you get 1 or ' +
            '0 per day, next to it, the variable a baseline needs for an occupied building. With an "interval" ("1w", ' +
            '"month"), the number of working days of the interval that starts at each point instead — for a weekly or ' +
            'monthly baseline. "publicHolidays" adds the French public holidays (Easter Monday, Ascension, Whit Monday ' +
            'included), "holidays" any other days off.',
        inputs: [{ name: 'series', types: ['SpinalDateValue[]'], description: 'A series whose dates to classify ({ date, value }[]): usually the energy per day.', required: true }],
        outputType: 'SpinalDateValue[]',
        parameters: [
            { name: 'days', type: 'string', description: 'The working days: "mon-fri" (default), "mon-sat", "lun,mar,jeu", "1-5" (1 is Monday)…', default: 'mon-fri', required: false },
            { name: 'publicHolidays', type: 'string', description: 'Public holidays that are not working days: "none" (default), "france", or "france-alsace-moselle" (with Good Friday and 26 December).', options: [...energy_1.PUBLIC_HOLIDAYS], default: 'none', required: false },
            { name: 'holidays', type: 'string', description: 'Other days off, separated by commas: "2025-12-24, 2025-12-31" or "24/12/2025, 31/12/2025".', multiline: true, required: false },
            { name: 'interval', type: 'string', description: 'Empty (default): 1 or 0 for each point\'s day. "1w", "month"…: the number of working days of the interval holding each point.', required: false },
            TIMEZONE_PARAM,
        ],
        keywords: [
            'jour ouvré', 'jours ouvrés', 'working day', 'business day', 'calendrier', 'calendar', 'week-end', 'weekend',
            'férié', 'jours fériés', 'public holiday', 'vacances', 'occupation', 'occupancy', ...IPMVP_KEYWORDS,
        ],
        run: (input, params) => __awaiter(void 0, void 0, void 0, function* () {
            const zone = zoneOf(params);
            return (0, energy_1.dayTypes)((0, learning_1.toPoints)(input, 'TIMESERIES_DAY_TYPE'), {
                days: (0, energy_1.parseWeekdays)(isBlank(params === null || params === void 0 ? void 0 : params.days) ? 'mon-fri' : params === null || params === void 0 ? void 0 : params.days, 'days'),
                holidays: (0, energy_1.parseHolidays)(params === null || params === void 0 ? void 0 : params.holidays, 'holidays', zone),
                publicHolidays: (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.publicHolidays, 'publicHolidays', energy_1.PUBLIC_HOLIDAYS, 'none'),
                timezone: zone,
                periods: isBlank(params === null || params === void 0 ? void 0 : params.interval) ? undefined : (0, learning_1.periodsOf)(params === null || params === void 0 ? void 0 : params.interval, zone),
            });
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'IPMVP_LEARN_BASELINE',
        description: 'Learns the baseline of an IPMVP measurement and verification (options B and C): how the energy measured ' +
            'during the baseline period depends on its variables — degree-days, working days, a production… — by linear ' +
            'regression, energy ≈ a + b₁·variable₁ + b₂·variable₂…; with no variable, the mean energy. The energy and the ' +
            'variables come one point per "interval" (a day by default) and are paired by interval: compute them with the ' +
            'same interval (TIMESERIES_CONSUMPTION, TIMESERIES_DEGREE_DAYS, TIMESERIES_DAY_TYPE) — a series with several ' +
            'points in an interval is refused. Only the intervals wholly within the baseline period ("baselineStart" to "baselineEnd", a year ' +
            'covering every season as a rule), over at the run\'s time and not learned yet are taken: learning every night ' +
            'from the last two days gives the model learned from the whole period at once, and after "baselineEnd" the ' +
            'model no longer changes. A monthly baseline needs whole months in the window: on the 1st, read the last 35 ' +
            'days of endpoints that keep them (their « timeSeries maxDay »). Wire the model from LOAD_PREDICTIVE_MODEL (nothing the first time), the energy, then ' +
            'the variables, and save the output with SAVE_PREDICTIVE_MODEL. Check it with IPMVP_BASELINE_STATISTICS; it is ' +
            'also a regression, which MODEL_EXPECTED_VALUE and MODEL_ANOMALY_SCORE read. Changing the interval, the time ' +
            'zone or the number of variables starts a new model; changing the period does not unlearn what was learned.',
        inputs: [
            { name: 'model', types: ['object', 'string'], description: 'The baseline learned so far (LOAD_PREDICTIVE_MODEL): nothing to start from scratch.', required: true },
            Object.assign(Object.assign({}, ENERGY_INPUT), { description: 'The energy measured ({ date, value }[]), one point per interval: TIMESERIES_CONSUMPTION with the same interval.' }),
            VARIABLES_INPUT,
        ],
        outputType: 'object',
        parameters: [
            { name: 'baselineStart', type: 'string', description: 'The first day of the baseline period: "2025-01-01" (midnight, in the time zone), "01/01/2025", or epoch ms.', required: true },
            { name: 'baselineEnd', type: 'string', description: 'The day after the baseline period ends: "2026-01-01" for the year 2025. Intervals ending after it are not learned.', required: true },
            INTERVAL_PARAM('The interval of the energy and the variables, one point each, paired by interval'),
            { name: 'variableNames', type: 'string', description: 'The variables\' names, in the order wired, separated by commas — e.g. « DJU, Jours ouvrés » — shown by IPMVP_BASELINE_STATISTICS.', required: false },
            TIMEZONE_PARAM,
        ],
        keywords: [
            'baseline', 'situation de référence', 'période de référence', 'consommation de référence', 'référence', 'modèle',
            'régression', 'regression', 'apprendre', 'learn', 'train', 'option B', 'option C', 'DJU', ...IPMVP_KEYWORDS,
        ],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _c;
            const name = 'IPMVP_LEARN_BASELINE';
            const [rawModel, energy, ...variables] = baselineInputs(input, name, 2, '[model, energy, variable…]');
            const previous = (0, learning_1.readModel)(rawModel, `${name} model`);
            if (previous && (previous.model !== 'regression' || !previous.ipmvp)) {
                throw new Error(`${name}: the model given is not an IPMVP baseline — load the attribute IPMVP_LEARN_BASELINE saved, or nothing`);
            }
            const zone = zoneOf(params);
            const interval = isBlank(params === null || params === void 0 ? void 0 : params.interval) ? '1d' : String(params === null || params === void 0 ? void 0 : params.interval).trim();
            (0, learning_1.periodsOf)(interval, zone);
            const from = (0, energy_1.parseDate)(params === null || params === void 0 ? void 0 : params.baselineStart, 'baselineStart', zone);
            const to = (0, energy_1.parseDate)(params === null || params === void 0 ? void 0 : params.baselineEnd, 'baselineEnd', zone);
            if (to <= from)
                throw new Error(`${name}: "baselineEnd" must come after "baselineStart"`);
            const given = String((_c = params === null || params === void 0 ? void 0 : params.variableNames) !== null && _c !== void 0 ? _c : '').split(',').map((n) => n.trim());
            const names = variables.map((_, i) => given[i] || `variable ${i + 1}`);
            return (0, learning_1.learnRegression)(previous, (0, learning_1.toPoints)(energy, `${name} energy`), variables.map((v, i) => (0, learning_1.toPoints)(v, `${name} variable ${i + 1}`)), {
                timezone: zone,
                interval,
                halfLifeDays: 0,
                aggregate: 'sum',
                measuresAggregate: 'sum',
                lag: true,
                onePerInterval: [`${name}: the energy`, ...names.map((n) => `${name}: the variable « ${n} »`)],
                ipmvp: { from, to, variables: names },
            }, referenceTimeOf(context));
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'IPMVP_BASELINE_STATISTICS',
        description: 'How good a baseline is, by the statistics of ASHRAE Guideline 14 and IPMVP — an object: "r2" (share of the ' +
            'energy\'s variation the variables explain), "cvrmse" and "nmbe" (%, the spread and the bias of what they ' +
            'do not explain, next to the mean energy), "coefficients" (each variable\'s value, standard error and ' +
            't-statistic), "samples", "autocorrelation" of the residuals, "complete" (the baseline period is over), the ' +
            '"checks" against the limits, and "valid" when the period is over and all pass. Default limits: CV(RMSE) ≤ ' +
            '15 % and |NMBE| ≤ 5 % for monthly data, 30 % and 10 % for shorter intervals (Guideline 14\'s hourly ' +
            'limits); R² ≥ 0.75 and |t| ≥ 2 for each variable (common practice). Read one figure with GET_PROPERTY ' +
            '(key "cvrmse", "r2", "valid"…).',
        inputs: [MODEL_INPUT],
        outputType: 'object',
        parameters: [
            { name: 'maxCvrmse', type: 'number', description: 'The largest CV(RMSE) accepted, % (default 15 for monthly intervals, 30 otherwise).', required: false },
            { name: 'maxNmbe', type: 'number', description: 'The largest |NMBE| accepted, % (default 5 for monthly intervals, 10 otherwise).', required: false },
            { name: 'minR2', type: 'number', description: 'The smallest R² accepted (default 0.75).', default: 0.75, required: false },
            { name: 'minTStat', type: 'number', description: 'The smallest |t| accepted for each variable\'s coefficient (default 2: significant at about 95 %).', default: 2, required: false },
        ],
        keywords: ['statistiques', 'statistics', 'R²', 'R2', 'CV(RMSE)', 'CVRMSE', 'NMBE', 'biais', 'bias', 't-stat', 'qualité', 'quality', 'validité', 'calage', ...IPMVP_KEYWORDS],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            const name = 'IPMVP_BASELINE_STATISTICS';
            const model = (0, learning_1.readModel)(input, `${name} model`);
            if (!model)
                throw new Error(`${name}: no baseline yet — nothing learned`);
            if (model.model !== 'regression')
                throw new Error(`${name}: expected a baseline learned by IPMVP_LEARN_BASELINE (or a regression), got a ${model.model}`);
            const optional = (key) => (isBlank(params === null || params === void 0 ? void 0 : params[key]) ? undefined : (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params[key], key, 0));
            return (0, energy_1.baselineStatistics)(model, referenceTimeOf(context), {
                maxCvrmse: optional('maxCvrmse'),
                maxNmbe: optional('maxNmbe'),
                minR2: optional('minR2'),
                minTStat: optional('minTStat'),
            });
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'IPMVP_ADJUSTED_BASELINE',
        description: 'The adjusted baseline: for each interval of the energy series, the energy the baseline expects under that ' +
            'interval\'s conditions (its variables) — what the building would have used without the improvement. ' +
            '"result" gives it (default), the energy measured, or the savings (adjusted baseline − measured: the avoided ' +
            'energy), one point per interval the energy and the variables share, dated at its start. The variables are ' +
            'wired in the order the baseline learned them, and combined per interval the same way. For a chart (INSERT_TIMESERIES ' +
            'into an endpoint of its own) or a total over a window (TIMESERIES_SUM); IPMVP_TRACK_SAVINGS keeps the ' +
            'intervals run after run. "nonRoutineAdjustment" adds a fixed energy to each interval, for a change the ' +
            'variables do not account for (a floor added, a new use).',
        inputs: [MODEL_INPUT, ENERGY_INPUT, VARIABLES_INPUT],
        outputType: 'SpinalDateValue[]',
        parameters: [
            { name: 'result', type: 'string', description: '"adjustedBaseline" (default), "measured", or "savings" (adjusted baseline − measured).', options: ['adjustedBaseline', 'measured', 'savings'], default: 'adjustedBaseline', required: false },
            { name: 'nonRoutineAdjustment', type: 'number', description: 'Energy added to the adjusted baseline of each interval (default 0; negative to remove).', default: 0, required: false },
        ],
        keywords: ['référence ajustée', 'consommation de référence ajustée', 'adjusted baseline', 'ajustement', 'adjustment', 'énergie évitée', 'avoided energy', 'courbe', 'chart', ...IPMVP_KEYWORDS],
        run: (input, params) => __awaiter(void 0, void 0, void 0, function* () {
            const name = 'IPMVP_ADJUSTED_BASELINE';
            const [rawModel, energy, ...variables] = baselineInputs(input, name, 2, '[model, energy, variable…]');
            const model = (0, energy_1.asIpmvpBaseline)((0, learning_1.readModel)(rawModel, `${name} model`), name);
            const result = (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.result, 'result', ['adjustedBaseline', 'measured', 'savings'], 'adjustedBaseline');
            const rows = (0, energy_1.adjustedRows)(model, (0, learning_1.toPoints)(energy, `${name} energy`), variables.map((v, i) => (0, learning_1.toPoints)(v, `${name} variable ${i + 1}`)), undefined, (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.nonRoutineAdjustment, 'nonRoutineAdjustment', 0));
            if (result !== 'measured' && rows.some((row) => row.adjusted === undefined)) {
                throw new Error(`${name}: the baseline has no coefficients yet — it has not learned enough intervals`);
            }
            return rows.map((row) => ({
                date: row.date,
                value: result === 'measured' ? row.measured : result === 'savings' ? row.adjusted - row.measured : row.adjusted,
            }));
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'IPMVP_TRACK_SAVINGS',
        description: 'Keeps the savings of the reporting period, interval by interval, in a ledger: for each interval over at the ' +
            'run\'s time, within the reporting period ("reportingStart", the end of the baseline period by default, to ' +
            '"reportingEnd"), the adjusted baseline (what the baseline expects for its variables) and the energy measured. ' +
            'An interval tracked again is replaced, not added: a run reading the last two days every night keeps each day ' +
            'once, and the cumulative savings stay right however often it runs. Wire the ledger from LOAD_PREDICTIVE_MODEL ' +
            '(nothing the first time), the baseline, the energy and the variables in the order learned; save the output ' +
            'with SAVE_PREDICTIVE_MODEL in its own attribute, and read it with IPMVP_SAVINGS. Before the reporting period ' +
            'it stays empty. The ledger also keeps the baseline\'s statistics, for the uncertainty. About 13 kB a year of ' +
            'daily intervals.',
        inputs: [
            { name: 'ledger', types: ['object', 'string'], description: 'The ledger kept so far (LOAD_PREDICTIVE_MODEL): nothing to start.', required: true },
            MODEL_INPUT,
            ENERGY_INPUT,
            VARIABLES_INPUT,
        ],
        outputType: 'object',
        parameters: [
            { name: 'reportingStart', type: 'string', description: 'The first day of the reporting period: "2026-01-01"… Default: the end of the baseline period.', required: false },
            { name: 'reportingEnd', type: 'string', description: 'The day after the reporting period ends. Default: none, it goes on.', required: false },
            { name: 'nonRoutineAdjustment', type: 'number', description: 'Energy added to the adjusted baseline of each interval tracked (default 0; negative to remove): a change the variables do not account for.', default: 0, required: false },
            TIMEZONE_PARAM,
        ],
        keywords: ['registre', 'ledger', 'suivi', 'tracking', 'économies cumulées', 'cumulative savings', 'énergie évitée', 'avoided energy', 'période de suivi', 'reporting period', ...IPMVP_KEYWORDS],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            const name = 'IPMVP_TRACK_SAVINGS';
            const [rawLedger, rawModel, energy, ...variables] = baselineInputs(input, name, 3, '[ledger, model, energy, variable…]');
            const previous = (0, learning_1.readModel)(rawLedger, `${name} ledger`);
            if (previous && previous.model !== 'savings')
                throw new Error(`${name}: the first input must be the savings ledger (or nothing), got a ${previous.model} model`);
            const model = (0, energy_1.asIpmvpBaseline)((0, learning_1.readModel)(rawModel, `${name} model`), name);
            const zone = zoneOf(params);
            return (0, energy_1.trackSavings)(previous, model, (0, learning_1.toPoints)(energy, `${name} energy`), variables.map((v, i) => (0, learning_1.toPoints)(v, `${name} variable ${i + 1}`)), {
                from: optionalDate(params === null || params === void 0 ? void 0 : params.reportingStart, 'reportingStart', zone),
                to: optionalDate(params === null || params === void 0 ? void 0 : params.reportingEnd, 'reportingEnd', zone),
                adjustment: (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.nonRoutineAdjustment, 'nonRoutineAdjustment', 0),
            }, referenceTimeOf(context));
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'IPMVP_SAVINGS',
        description: 'Totals a savings ledger (IPMVP_TRACK_SAVINGS) over a range of the reporting period. "result": "savings" ' +
            '(default: avoided energy, adjusted baseline − measured; positive when energy was saved), "percent" (of the ' +
            'adjusted baseline), "adjustedBaseline", "measured", "uncertainty" (of the savings, in energy, at ' +
            '"confidence"), "uncertaintyPercent" (that uncertainty as a % of the savings: Guideline 14 asks for less than ' +
            '50 % at 68 % confidence) or "intervals" (how many were tracked). "range": "all" (default: cumulative since ' +
            'the start of the reporting period), "last" (the last interval), "currentMonth", "previousMonth", ' +
            '"currentYear", "previousYear" (calendar, at the run\'s time). The uncertainty follows Guideline 14 (Annex B): ' +
            't × 1.26 × CV(RMSE) × √((n/n′)·(1 + 2/n′)/m) × adjusted baseline, n′ correcting for the autocorrelation of ' +
            'daily or hourly residuals. No interval in the range: the block fails unless defaultOnEmpty is set.',
        inputs: [{ name: 'ledger', types: ['object', 'string'], description: 'The ledger, from IPMVP_TRACK_SAVINGS or LOAD_PREDICTIVE_MODEL.', required: true }],
        outputType: 'number',
        parameters: [
            { name: 'result', type: 'string', description: 'What to give: "savings" (default), "percent", "adjustedBaseline", "measured", "uncertainty", "uncertaintyPercent" or "intervals".', options: ['savings', 'percent', 'adjustedBaseline', 'measured', 'uncertainty', 'uncertaintyPercent', 'intervals'], default: 'savings', required: false },
            { name: 'range', type: 'string', description: 'Which intervals: "all" (default, since the start of the reporting period), "last", "currentMonth", "previousMonth", "currentYear" or "previousYear".', options: [...energy_1.LEDGER_RANGES], default: 'all', required: false },
            { name: 'from', type: 'string', description: 'Only the intervals from this day: "2026-03-01"… (within the range).', required: false },
            { name: 'to', type: 'string', description: 'Only the intervals before this day (within the range).', required: false },
            { name: 'confidence', type: 'number', description: 'The confidence of the uncertainty, 0 to 1 (default 0.68, Guideline 14\'s; 0.9 is common in IPMVP reports).', default: 0.68, required: false },
            DEFAULT_ON_EMPTY('the range has no interval (or the result cannot be told: a percentage of 0)'),
        ],
        keywords: ['économies', 'savings', 'énergie évitée', 'avoided energy', 'gain', 'cumul', 'cumulative', 'incertitude', 'uncertainty', 'précision', 'pourcentage', 'rapport', 'report', ...IPMVP_KEYWORDS],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            const name = 'IPMVP_SAVINGS';
            const ledger = (0, learning_1.readModel)(input, `${name} ledger`);
            const result = (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.result, 'result', ['savings', 'percent', 'adjustedBaseline', 'measured', 'uncertainty', 'uncertaintyPercent', 'intervals'], 'savings');
            if (!ledger) {
                if (result === 'intervals')
                    return 0;
                return onEmpty(params, name, 'no ledger yet');
            }
            if (ledger.model !== 'savings')
                throw new Error(`${name}: expected the ledger of IPMVP_TRACK_SAVINGS, got a ${ledger.model} model`);
            const range = (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.range, 'range', energy_1.LEDGER_RANGES, 'all');
            const from = optionalDate(params === null || params === void 0 ? void 0 : params.from, 'from', ledger.timezone);
            const to = optionalDate(params === null || params === void 0 ? void 0 : params.to, 'to', ledger.timezone);
            const confidence = (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.confidence, 'confidence', 0.68);
            if (!(confidence > 0 && confidence < 1))
                throw new Error(`invalid "confidence": expected a number between 0 and 1, got ${JSON.stringify(params === null || params === void 0 ? void 0 : params.confidence)}`);
            const rows = (0, energy_1.ledgerRows)(ledger, range, referenceTimeOf(context), from !== null && from !== void 0 ? from : undefined, to !== null && to !== void 0 ? to : undefined);
            if (result === 'intervals')
                return rows.length;
            if (rows.length === 0)
                return onEmpty(params, name, `no interval tracked in the range "${range}"`);
            const summary = (0, energy_1.savingsSummary)(rows, ledger.baseline, confidence);
            const value = summary[result];
            if (value === null) {
                const why = result === 'uncertaintyPercent' && summary.savings === 0 ? 'no savings to compare the uncertainty with'
                    : result === 'percent' ? 'the adjusted baseline is 0'
                        : 'the baseline\'s statistics are not known (too few intervals learned)';
                return onEmpty(params, name, why);
            }
            return value;
        }),
    }),
];
//# sourceMappingURL=ipmvp.algorithms.js.map