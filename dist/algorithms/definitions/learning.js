"use strict";
/**
 * The arithmetic behind the predictive-maintenance blocks (predictive.algorithms.ts): regular
 * buckets, line fits, and the two models that learn an equipment's normal behaviour.
 *
 * Plain TypeScript, no dependency: a run costs what it reads. A model is a small JSON object kept
 * in an attribute of the equipment (SAVE_PREDICTIVE_MODEL); learning it again only takes the
 * points it has not seen yet (`lastDate`), so a run repeated over the same window changes nothing.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.regressionAt = exports.learnRegression = exports.solveLinear = exports.alignRows = exports.baselineAt = exports.learnBaseline = exports.BASELINE_WARM_SAMPLES = exports.seasonBucket = exports.SEASONALITIES = exports.readModel = exports.decay = exports.MODEL_VERSION = exports.reduceScores = exports.REDUCES = exports.zScore = exports.centerAndSpread = exports.fitLine = exports.valueOnLine = exports.FIT_METHODS = exports.resample = exports.MAX_BUCKETS = exports.FILLS = exports.AGGREGATES = exports.bucketStartOf = exports.toValue = exports.isSeries = exports.toPoints = exports.choiceParam = exports.numberParam = exports.parseDuration = exports.WEEK_MS = exports.DAY_MS = exports.HOUR_MS = exports.MINUTE_MS = void 0;
exports.MINUTE_MS = 60000;
exports.HOUR_MS = 60 * exports.MINUTE_MS;
exports.DAY_MS = 24 * exports.HOUR_MS;
exports.WEEK_MS = 7 * exports.DAY_MS;
const UNIT_MS = {
    ms: 1,
    s: 1000,
    sec: 1000,
    m: exports.MINUTE_MS,
    min: exports.MINUTE_MS,
    h: exports.HOUR_MS,
    hr: exports.HOUR_MS,
    d: exports.DAY_MS,
    j: exports.DAY_MS,
    w: exports.WEEK_MS,
};
/** A duration: "15m", "1h", "30s", "1d", "1w", "500ms" — or a number, of minutes. */
function parseDuration(value, label) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0)
        return value * exports.MINUTE_MS;
    if (typeof value === 'string') {
        const match = value.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|m|min|h|hr|d|j|w)?$/);
        if (match) {
            const ms = parseFloat(match[1]) * UNIT_MS[match[2] || 'm'];
            if (ms > 0)
                return ms;
        }
    }
    throw new Error(`invalid "${label}": expected a duration such as "15m", "1h", "1d" or "1w", got ${JSON.stringify(value)}`);
}
exports.parseDuration = parseDuration;
/** A parameter read as a number, or the fallback when it is left empty. */
function numberParam(value, label, fallback) {
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === ''))
        return fallback;
    const n = Number(value);
    if (!Number.isFinite(n))
        throw new Error(`invalid "${label}": expected a number, got ${JSON.stringify(value)}`);
    return n;
}
exports.numberParam = numberParam;
/** A choice parameter, case ignored; the fallback when left empty. */
function choiceParam(value, label, choices, fallback) {
    if (value === undefined || value === null || String(value).trim() === '')
        return fallback;
    const wanted = String(value).trim().toLowerCase();
    const found = choices.find((choice) => choice.toLowerCase() === wanted);
    if (!found)
        throw new Error(`invalid "${label}": expected one of ${choices.join(', ')}, got ${JSON.stringify(value)}`);
    return found;
}
exports.choiceParam = choiceParam;
/**
 * A timeseries as the blocks receive it ({ date, value }[]), checked, sorted by date, a boolean
 * read as 1 / 0. A point whose value is not a number is left out.
 */
function toPoints(input, label) {
    if (!Array.isArray(input))
        throw new Error(`${label}: expected a timeseries ({ date, value }[])`);
    const points = [];
    for (const item of input) {
        if (!item || typeof item !== 'object')
            throw new Error(`${label}: expected a timeseries ({ date, value }[])`);
        const date = Number(item.date);
        const raw = item.value;
        if (!Number.isFinite(date))
            throw new Error(`${label}: a point has no date`);
        const value = typeof raw === 'boolean' ? (raw ? 1 : 0) : Number(raw);
        if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value))
            continue;
        points.push({ date, value });
    }
    return points.sort((a, b) => a.date - b.date);
}
exports.toPoints = toPoints;
/** Whether a value is a timeseries ({ date, value }[]), rather than one value. */
function isSeries(value) {
    return Array.isArray(value) && value.every((item) => item !== null && typeof item === 'object' && 'date' in item && 'value' in item);
}
exports.isSeries = isSeries;
/** A number, or a numeric text (an attribute). */
function toValue(value, label) {
    if (typeof value === 'boolean')
        return value ? 1 : 0;
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
        return Number(value);
    throw new Error(`${label}: expected a number, got ${JSON.stringify(value)}`);
}
exports.toValue = toValue;
/** Keeps 8 significant digits: what a model stores. */
const compact = (n) => (Number.isFinite(n) ? Number(n.toPrecision(8)) : n);
/** Keeps 12: the sums a regression is solved from, few, and which a run adds to again and again. */
const compactSum = (n) => (Number.isFinite(n) ? Number(n.toPrecision(12)) : n);
function median(sorted) {
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
// ─────────────────────────────────────────────────────────────────────────────
//  Regular buckets
// ─────────────────────────────────────────────────────────────────────────────
function startOfDay(t, zone) {
    const d = new Date(t);
    if (zone === 'utc')
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
/** The calendar day of `t` as a number of days since 1970-01-01, in the zone. */
function dayNumber(t, zone) {
    const d = new Date(t);
    return zone === 'utc'
        ? Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / exports.DAY_MS)
        : Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / exports.DAY_MS);
}
/** Midnight, in the zone, of a day numbered as dayNumber() does. */
function dayStart(day, zone) {
    const d = new Date(day * exports.DAY_MS);
    return zone === 'utc'
        ? d.getTime()
        : new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
}
/** 1970-01-05 was a Monday: buckets of whole weeks start on Mondays. */
const FIRST_MONDAY = 4;
/**
 * The start of the bucket holding `t`, for buckets of `intervalMs`:
 * - an interval that divides a day ("15m", "1h", "6h") starts at midnight, in the zone;
 * - whole days ("1d", "7d") start at midnight — whole weeks on a Monday;
 * - any other interval is counted from 1970-01-01 UTC.
 */
function bucketStartOf(intervalMs, zone) {
    if (intervalMs <= exports.DAY_MS && exports.DAY_MS % intervalMs === 0) {
        return (t) => {
            const midnight = startOfDay(t, zone);
            return midnight + Math.floor((t - midnight) / intervalMs) * intervalMs;
        };
    }
    if (intervalMs % exports.DAY_MS === 0) {
        const days = intervalMs / exports.DAY_MS;
        return (t) => {
            const day = dayNumber(t, zone);
            return dayStart(Math.floor((day - FIRST_MONDAY) / days) * days + FIRST_MONDAY, zone);
        };
    }
    return (t) => Math.floor(t / intervalMs) * intervalMs;
}
exports.bucketStartOf = bucketStartOf;
exports.AGGREGATES = ['mean', 'min', 'max', 'sum', 'first', 'last', 'count'];
exports.FILLS = ['none', 'previous', 'zero'];
/** Buckets a resample may fill at most: past this the interval is surely too small for the window. */
exports.MAX_BUCKETS = 100000;
/** The points grouped into regular buckets, one point per bucket (dated at its start). */
function resample(points, intervalMs, aggregate = 'mean', zone = 'local', fill = 'none') {
    if (points.length === 0)
        return [];
    const bucketOf = bucketStartOf(intervalMs, zone);
    const groups = new Map();
    for (const point of points) {
        const start = bucketOf(point.date);
        let values = groups.get(start);
        if (!values)
            groups.set(start, (values = []));
        values.push(point.value);
    }
    const reduce = (values) => {
        switch (aggregate) {
            case 'min': return Math.min(...values);
            case 'max': return Math.max(...values);
            case 'sum': return values.reduce((a, b) => a + b, 0);
            case 'first': return values[0];
            case 'last': return values[values.length - 1];
            case 'count': return values.length;
            default: return values.reduce((a, b) => a + b, 0) / values.length;
        }
    };
    const starts = [...groups.keys()].sort((a, b) => a - b);
    if (fill === 'none')
        return starts.map((date) => ({ date, value: reduce(groups.get(date)) }));
    const out = [];
    const last = starts[starts.length - 1];
    let previous;
    for (let start = starts[0]; start <= last;) {
        const values = groups.get(start);
        if (values)
            previous = reduce(values);
        const value = values ? previous : fill === 'zero' || aggregate === 'sum' || aggregate === 'count' ? 0 : previous;
        out.push({ date: start, value });
        if (out.length > exports.MAX_BUCKETS) {
            throw new Error(`more than ${exports.MAX_BUCKETS} buckets to fill: choose a longer interval, or "fill": "none"`);
        }
        let next = bucketOf(start + intervalMs);
        if (next <= start)
            next = bucketOf(start + intervalMs + exports.HOUR_MS); // a day made longer by a clock change
        start = next;
    }
    return out;
}
exports.resample = resample;
exports.FIT_METHODS = ['least-squares', 'theil-sen'];
const valueOnLine = (fit, t) => fit.intercept + fit.slope * (t - fit.t0);
exports.valueOnLine = valueOnLine;
/** Theil–Sen compares every pair of points: past this many points, consecutive points are averaged first. */
const THEIL_SEN_MAX_POINTS = 200;
/** The series in at most `max` points, each the mean of consecutive points (dates and values). */
function thin(points, max) {
    if (points.length <= max)
        return points;
    const out = [];
    for (let g = 0; g < max; g++) {
        const from = Math.floor((g * points.length) / max);
        const to = Math.floor(((g + 1) * points.length) / max);
        let date = 0;
        let value = 0;
        for (let i = from; i < to; i++) {
            date += points[i].date;
            value += points[i].value;
        }
        out.push({ date: date / (to - from), value: value / (to - from) });
    }
    return out;
}
/** The line through the points, or undefined with fewer than 2 points or no time between them. */
function fitLine(points, method = 'least-squares') {
    const n = points.length;
    if (n < 2)
        return undefined;
    const t0 = points.reduce((acc, p) => acc + p.date, 0) / n;
    const meanY = points.reduce((acc, p) => acc + p.value, 0) / n;
    let sxx = 0;
    let sxy = 0;
    for (const p of points) {
        sxx += Math.pow((p.date - t0), 2);
        sxy += (p.date - t0) * (p.value - meanY);
    }
    if (sxx === 0)
        return undefined;
    let slope;
    let intercept;
    if (method === 'theil-sen') {
        const sample = thin(points, THEIL_SEN_MAX_POINTS);
        const slopes = [];
        for (let i = 0; i < sample.length; i++) {
            for (let j = i + 1; j < sample.length; j++) {
                const dt = sample[j].date - sample[i].date;
                if (dt !== 0)
                    slopes.push((sample[j].value - sample[i].value) / dt);
            }
        }
        if (slopes.length === 0)
            return undefined;
        slope = median(slopes.sort((a, b) => a - b));
        intercept = median(points.map((p) => p.value - slope * (p.date - t0)).sort((a, b) => a - b));
    }
    else {
        slope = sxy / sxx;
        intercept = meanY;
    }
    let ssRes = 0;
    let ssTot = 0;
    for (const p of points) {
        ssRes += Math.pow((p.value - (intercept + slope * (p.date - t0))), 2);
        ssTot += Math.pow((p.value - meanY), 2);
    }
    const r2 = ssTot === 0 ? (ssRes === 0 ? 1 : 0) : Math.max(0, 1 - ssRes / ssTot);
    return { slope, intercept, t0, r2, n };
}
exports.fitLine = fitLine;
// ─────────────────────────────────────────────────────────────────────────────
//  Scores against a window
// ─────────────────────────────────────────────────────────────────────────────
/** A spread (std or scaled MAD) this small, next to the values, counts as none. */
const tinySpread = (center) => 1e-9 * Math.max(1, Math.abs(center));
/** Center and spread of a sample: median and MAD × 1.4826 (robust), else mean and standard deviation. */
function centerAndSpread(values, robust) {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const std = Math.sqrt(values.reduce((acc, v) => acc + Math.pow((v - mean), 2), 0) / values.length);
    if (!robust)
        return { center: mean, spread: std };
    const sorted = [...values].sort((a, b) => a - b);
    const center = median(sorted);
    const mad = median(values.map((v) => Math.abs(v - center)).sort((a, b) => a - b)) * 1.4826;
    // Over half the values equal: the MAD is 0 though the rest vary — the standard deviation tells.
    return { center, spread: mad > tinySpread(center) ? mad : std };
}
exports.centerAndSpread = centerAndSpread;
/** (value − center) / spread, the spread no smaller than minStd (when given). */
function zScore(value, center, spread, minStd = 0) {
    const scale = Math.max(spread, minStd, tinySpread(center));
    return (value - center) / scale;
}
exports.zScore = zScore;
exports.REDUCES = ['mean', 'last', 'maxAbs'];
/** One score out of several, in time order: their mean, the last one, or the farthest from 0. */
function reduceScores(scores, reduce) {
    if (scores.length === 0)
        return 0;
    if (reduce === 'last')
        return scores[scores.length - 1];
    if (reduce === 'maxAbs')
        return scores.reduce((best, s) => (Math.abs(s) > Math.abs(best) ? s : best), 0);
    return scores.reduce((a, b) => a + b, 0) / scores.length;
}
exports.reduceScores = reduceScores;
// ─────────────────────────────────────────────────────────────────────────────
//  Learned models: shared
// ─────────────────────────────────────────────────────────────────────────────
exports.MODEL_VERSION = 1;
/** The factor a weight learned `elapsedMs` ago keeps, for a half-life in days (0: it keeps it all). */
function decay(elapsedMs, halfLifeDays) {
    if (!(halfLifeDays > 0) || !(elapsedMs > 0))
        return 1;
    return Math.pow(0.5, elapsedMs / (halfLifeDays * exports.DAY_MS));
}
exports.decay = decay;
/**
 * A model as a block receives it: the object a block gave, or its JSON (an attribute read with
 * GET_ATTRIBUTE). Nothing (null, blank) is no model yet: learning starts from scratch.
 */
function readModel(input, label) {
    if (input === null || input === undefined)
        return undefined;
    let model = input;
    if (typeof input === 'string') {
        if (input.trim() === '' || input.trim() === 'null')
            return undefined;
        try {
            model = JSON.parse(input);
        }
        catch (_a) {
            throw new Error(`${label}: the model is not valid JSON`);
        }
    }
    if (Array.isArray(model)) {
        // A single model wired with other inputs arrives alone; a list here is a wiring mistake.
        throw new Error(`${label}: expected one model, got a list`);
    }
    const kind = model === null || model === void 0 ? void 0 : model.model;
    if (!model || typeof model !== 'object' || (kind !== 'baseline' && kind !== 'regression')) {
        throw new Error(`${label}: expected a model learned by LEARN_BASELINE or LEARN_REGRESSION, got ${JSON.stringify(input).slice(0, 80)}`);
    }
    if (model.version !== exports.MODEL_VERSION) {
        throw new Error(`${label}: model version ${model.version} is not supported (expected ${exports.MODEL_VERSION})`);
    }
    return model;
}
exports.readModel = readModel;
exports.SEASONALITIES = ['none', 'hourOfDay', 'hourOfWeek'];
const BUCKET_COUNT = { none: 1, hourOfDay: 24, hourOfWeek: 168 };
/** The bucket of a time: its hour of the day, or of the week from Monday 00:00, in the zone. */
function seasonBucket(seasonality, zone, t) {
    if (seasonality === 'none')
        return 0;
    const d = new Date(t);
    const hour = zone === 'utc' ? d.getUTCHours() : d.getHours();
    if (seasonality === 'hourOfDay')
        return hour;
    const weekday = ((zone === 'utc' ? d.getUTCDay() : d.getDay()) + 6) % 7;
    return weekday * 24 + hour;
}
exports.seasonBucket = seasonBucket;
/** Learning only counts a bucket as known — and stops clamping — from this many samples. */
exports.BASELINE_WARM_SAMPLES = 10;
/**
 * The baseline after learning the points: averaged per interval, the intervals that ended by
 * `until` (the run's time) and that start after the last one learned. A model learned with
 * another seasonality, time zone or interval cannot go on: learning starts again.
 */
function learnBaseline(previous, points, options, until) {
    var _a;
    const intervalMs = parseDuration(options.interval, 'interval');
    const compatible = previous &&
        previous.seasonality === options.seasonality &&
        previous.timezone === options.timezone &&
        previous.interval === options.interval &&
        previous.buckets.length === BUCKET_COUNT[options.seasonality];
    const buckets = compatible
        ? previous.buckets.map((b) => (b ? [...b] : null))
        : new Array(BUCKET_COUNT[options.seasonality]).fill(null);
    let lastDate = compatible ? previous.lastDate : null;
    let samples = compatible ? previous.samples : 0;
    for (const interval of resample(points, intervalMs, 'mean', options.timezone)) {
        if (interval.date + intervalMs > until)
            continue; // not over yet: learned at a later run
        if (lastDate !== null && interval.date <= lastDate)
            continue; // learned already
        const index = seasonBucket(options.seasonality, options.timezone, interval.date);
        const bucket = (_a = buckets[index]) !== null && _a !== void 0 ? _a : [0, 0, 0, interval.date];
        const kept = decay(interval.date - bucket[3], options.halfLifeDays);
        let [weight, mean, m2] = [bucket[0] * kept, bucket[1], bucket[2] * kept];
        let value = interval.value;
        if (options.clampZ > 0 && weight >= exports.BASELINE_WARM_SAMPLES) {
            const std = Math.sqrt(m2 / weight);
            if (std > tinySpread(mean))
                value = Math.min(mean + options.clampZ * std, Math.max(mean - options.clampZ * std, value));
        }
        weight += 1;
        const delta = value - mean;
        mean += delta / weight;
        m2 += delta * (value - mean);
        buckets[index] = [compact(weight), compact(mean), compact(Math.max(0, m2)), interval.date];
        lastDate = interval.date;
        samples++;
    }
    return {
        model: 'baseline',
        version: exports.MODEL_VERSION,
        seasonality: options.seasonality,
        timezone: options.timezone,
        interval: options.interval,
        halfLifeDays: options.halfLifeDays,
        clampZ: options.clampZ,
        lastDate,
        updatedAt: until,
        samples,
        buckets,
    };
}
exports.learnBaseline = learnBaseline;
/** What the baseline expects at a time — undefined while its bucket has fewer than `minSamples`. */
function baselineAt(model, t, minSamples = 1) {
    const bucket = model.buckets[seasonBucket(model.seasonality, model.timezone, t)];
    if (!bucket || bucket[0] < Math.max(minSamples, 1e-9))
        return undefined;
    return { mean: bucket[1], std: Math.sqrt(bucket[2] / bucket[0]), weight: bucket[0] };
}
exports.baselineAt = baselineAt;
/**
 * The rows the target and the measures share: each series averaged per interval, kept where all
 * of them have a value; with `until`, only the intervals over by then.
 */
function alignRows(series, intervalMs, zone, until) {
    const tables = series.map((points) => new Map(resample(points, intervalMs, 'mean', zone).map((p) => [p.date, p.value])));
    const rows = [];
    for (const [date] of tables[0]) {
        if (until !== undefined && date + intervalMs > until)
            continue;
        const values = tables.map((table) => table.get(date));
        if (values.every((v) => v !== undefined))
            rows.push({ date, values: values });
    }
    return rows.sort((a, b) => a.date - b.date);
}
exports.alignRows = alignRows;
/** x solving A·x = b (n×n, row by row), by elimination with partial pivoting; undefined when singular. */
function solveLinear(a, b, n) {
    const m = a.slice();
    const v = b.slice();
    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let row = col + 1; row < n; row++)
            if (Math.abs(m[row * n + col]) > Math.abs(m[pivot * n + col]))
                pivot = row;
        if (Math.abs(m[pivot * n + col]) < 1e-12)
            return undefined;
        if (pivot !== col) {
            for (let k = 0; k < n; k++)
                [m[col * n + k], m[pivot * n + k]] = [m[pivot * n + k], m[col * n + k]];
            [v[col], v[pivot]] = [v[pivot], v[col]];
        }
        for (let row = col + 1; row < n; row++) {
            const f = m[row * n + col] / m[col * n + col];
            if (f === 0)
                continue;
            for (let k = col; k < n; k++)
                m[row * n + k] -= f * m[col * n + k];
            v[row] -= f * v[col];
        }
    }
    const x = new Array(n).fill(0);
    for (let row = n - 1; row >= 0; row--) {
        let sum = v[row];
        for (let k = row + 1; k < n; k++)
            sum -= m[row * n + k] * x[k];
        x[row] = sum / m[row * n + row];
    }
    return x.every(Number.isFinite) ? x : undefined;
}
exports.solveLinear = solveLinear;
/** The coefficients and residual spread from the sums, or nulls while they cannot be told. */
function solveRegression(xtx, xty, yty, weight, size) {
    if (weight < size + 1)
        return { coefficients: null, residualStd: null };
    // A touch of ridge, scaled to the data, keeps two measures that move together solvable.
    let trace = 0;
    for (let i = 1; i < size; i++)
        trace += xtx[i * size + i];
    const ridge = 1e-9 * (trace / Math.max(1, size - 1) || 1);
    const a = xtx.slice();
    for (let i = 1; i < size; i++)
        a[i * size + i] += ridge;
    const beta = solveLinear(a, xty, size);
    if (!beta)
        return { coefficients: null, residualStd: null };
    // Residual sum of squares from the sums: yᵀy − 2βᵀXᵀy + βᵀXᵀXβ.
    let bXy = 0;
    let bXXb = 0;
    for (let i = 0; i < size; i++) {
        bXy += beta[i] * xty[i];
        for (let j = 0; j < size; j++)
            bXXb += beta[i] * xtx[i * size + j] * beta[j];
    }
    const rss = Math.max(0, yty - 2 * bXy + bXXb);
    const dof = Math.max(1, weight - size);
    return { coefficients: beta.map(compact), residualStd: compact(Math.sqrt(rss / dof)) };
}
/** The regression after learning the intervals of target and measures not learned yet (see alignRows). */
function learnRegression(previous, target, features, options, until) {
    const intervalMs = parseDuration(options.interval, 'interval');
    const k = features.length;
    const size = k + 1;
    const compatible = previous && previous.features === k && previous.interval === options.interval && previous.timezone === options.timezone;
    let xtx = compatible ? previous.xtx.slice() : new Array(size * size).fill(0);
    let xty = compatible ? previous.xty.slice() : new Array(size).fill(0);
    let yty = compatible ? previous.yty : 0;
    let weight = compatible ? previous.weight : 0;
    let lastDate = compatible ? previous.lastDate : null;
    let samples = compatible ? previous.samples : 0;
    for (const row of alignRows([target, ...features], intervalMs, options.timezone, until)) {
        if (lastDate !== null && row.date <= lastDate)
            continue;
        const kept = lastDate === null ? 1 : decay(row.date - lastDate, options.halfLifeDays);
        if (kept !== 1) {
            xtx = xtx.map((v) => v * kept);
            xty = xty.map((v) => v * kept);
            yty *= kept;
            weight *= kept;
        }
        const [y, ...measures] = row.values;
        const x = [1, ...measures];
        for (let i = 0; i < size; i++) {
            xty[i] += x[i] * y;
            for (let j = 0; j < size; j++)
                xtx[i * size + j] += x[i] * x[j];
        }
        yty += y * y;
        weight += 1;
        lastDate = row.date;
        samples++;
    }
    // Solved from the sums as stored, so that a model learned again with nothing new is the same.
    const stored = { weight: compactSum(weight), xtx: xtx.map(compactSum), xty: xty.map(compactSum), yty: compactSum(yty) };
    return Object.assign(Object.assign({ model: 'regression', version: exports.MODEL_VERSION, features: k, timezone: options.timezone, interval: options.interval, halfLifeDays: options.halfLifeDays, lastDate, updatedAt: until, samples }, stored), solveRegression(stored.xtx, stored.xty, stored.yty, stored.weight, size));
}
exports.learnRegression = learnRegression;
/** The target the regression expects for these measures — undefined while it has no coefficients. */
function regressionAt(model, measures) {
    if (!model.coefficients)
        return undefined;
    if (measures.length !== model.features) {
        throw new Error(`the model was learned from ${model.features} measure(s), ${measures.length} given`);
    }
    return model.coefficients.reduce((acc, c, i) => acc + c * (i === 0 ? 1 : measures[i - 1]), 0);
}
exports.regressionAt = regressionAt;
//# sourceMappingURL=learning.js.map