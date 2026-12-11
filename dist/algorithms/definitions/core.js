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
exports.AlgorithmRegistry = exports.createAlgorithm = exports.toNumber = exports.dryRunBehaviourOf = exports.isHeldBackInReplay = exports.replayBehaviourOf = exports.DEFAULT_TRACE_MAX_RUNS = exports.createRunCache = exports.countRunEffects = exports.createRunEffects = void 0;
const keywords_1 = require("./keywords");
/** A new, empty RunEffects. */
const createRunEffects = () => ({ history: 0, state: 0, external: 0, learn: 0 });
exports.createRunEffects = createRunEffects;
/** How many times the blocks that write ran, all kinds together. */
const countRunEffects = (effects) => effects ? effects.history + effects.state + effects.external + effects.learn : 0;
exports.countRunEffects = countRunEffects;
/** A new, empty RunCache. */
function createRunCache() {
    const values = new Map();
    return {
        get(key, compute) {
            let value = values.get(key);
            if (!value) {
                value = compute();
                values.set(key, value);
                value.catch(() => {
                    if (values.get(key) === value)
                        values.delete(key);
                });
            }
            return value;
        },
    };
}
exports.createRunCache = createRunCache;
/** Runs of a FOREACH / FILTER kept in a trace (see ExecutionMetadata.trace), when not given. */
exports.DEFAULT_TRACE_MAX_RUNS = 50;
/** The block's replay behaviour for these parameters (and input, when known). */
const replayBehaviourOf = (algorithm, params = {}, input) => typeof algorithm.replay === 'function' ? algorithm.replay(params, input) : algorithm.replay;
exports.replayBehaviourOf = replayBehaviourOf;
/**
 * A block that changes the present or acts outside never runs in a replay; one that keeps what the
 * runs learned runs in a catch-up only.
 */
const isHeldBackInReplay = (behaviour, mode) => behaviour === 'state' || behaviour === 'external' || (behaviour === 'learn' && mode !== 'write');
exports.isHeldBackInReplay = isHeldBackInReplay;
/**
 * The block's behaviour in an execution that writes nothing, for these parameters (and input,
 * when known): its own `dryRun`, else what its replay behaviour implies.
 */
const dryRunBehaviourOf = (algorithm, params = {}, input) => {
    if (algorithm.dryRun !== undefined)
        return algorithm.dryRun === 'run' ? undefined : algorithm.dryRun;
    const replay = (0, exports.replayBehaviourOf)(algorithm, params, input);
    if (replay === 'state' || replay === 'external' || replay === 'learn')
        return 'held';
    if (replay === 'history')
        return 'listed';
    return undefined;
};
exports.dryRunBehaviourOf = dryRunBehaviourOf;
/**
 * Coerces a value into a number for numeric algorithms.
 * Accepts a real number or a numeric string (spinal attribute values come through
 * as strings, e.g. GET_ATTRIBUTE). Throws a clear error for genuinely non-numeric
 * values instead of silently producing NaN.
 */
const toNumber = (value, label = 'value') => {
    if (typeof value === 'number' && !isNaN(value))
        return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const n = Number(value);
        if (!isNaN(n))
            return n;
    }
    throw new Error(`Expected a number (or numeric string) for ${label}, got ${JSON.stringify(value)}`);
};
exports.toNumber = toNumber;
const createAlgorithm = (definition) => {
    var _a, _b;
    return Object.freeze(Object.assign(Object.assign({}, definition), { inputs: definition.inputs.map((i) => (Object.assign({}, i))), parameters: [...definition.parameters], 
        // Merge inline keywords with the central map (by name), de-duplicated.
        keywords: Object.freeze([
            ...new Set([...((_a = definition.keywords) !== null && _a !== void 0 ? _a : []), ...((_b = keywords_1.ALGORITHM_KEYWORDS[definition.name]) !== null && _b !== void 0 ? _b : [])]),
        ]) }));
};
exports.createAlgorithm = createAlgorithm;
class AlgorithmRegistry {
    constructor(initialAlgorithms = []) {
        this.registry = new Map();
        for (const algorithm of initialAlgorithms) {
            this.register(algorithm);
        }
    }
    register(algorithm) {
        this.registry.set(algorithm.name, (0, exports.createAlgorithm)(algorithm));
        return this;
    }
    get(name) {
        const algorithm = this.registry.get(name);
        if (!algorithm)
            throw new Error(`Algorithm "${name}" not found`);
        return algorithm;
    }
    has(name) {
        return this.registry.has(name);
    }
    execute(name, input, params, context) {
        return __awaiter(this, void 0, void 0, function* () {
            const algorithm = this.get(name);
            return yield algorithm.run(input, params, context);
        });
    }
    list() {
        return [...this.registry.values()];
    }
    toObject() {
        const result = {};
        for (const [name, algorithm] of this.registry.entries()) {
            result[name] = algorithm;
        }
        return result;
    }
}
exports.AlgorithmRegistry = AlgorithmRegistry;
//# sourceMappingURL=core.js.map