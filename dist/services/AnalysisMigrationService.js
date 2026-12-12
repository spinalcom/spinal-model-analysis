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
exports.buildReport = exports.RENAMED_ALGORITHMS = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const AnalysisFactoryService_1 = require("./AnalysisFactoryService");
const analysisMacro_1 = require("../constants/analysisMacro");
const macroLibrary_1 = require("./macroLibrary");
const WorkflowBlockManagerService_1 = require("./WorkflowBlockManagerService");
const analysisWorkflowBlock_1 = require("../constants/analysisWorkflowBlock");
const version_1 = require("../version");
const registerMigration_1 = require("./registerMigration");
/**
 * The migration check: which analytics saved by an older module would be refused the next time
 * they are saved (AnalysisFactoryService.validateConfig has grown stricter: input types, extra
 * inputs, unknown parameters, an explicit resolver output…), and the change that would make each
 * one pass. Nothing is written: the fixed config is returned, for a person to review and save
 * (PUT /analytics/:id, or the builder).
 *
 * A fix is proposed only where its effect on the runs is known:
 * - "none": the analytic runs exactly as before (the block never read what is taken away, or the
 *   run already did what the fix writes down);
 * - "check": the block stops receiving something it may have used; check the result.
 * Anything else (a required input of the wrong type, a block that no longer exists…) is left to
 * a person: the remaining errors say what.
 */
/**
 * Blocks renamed since analytics were saved with them: the old name → the name now. A renamed
 * block takes the same inputs and parameters and gives the same output.
 */
exports.RENAMED_ALGORITHMS = Object.freeze({
    LOAD_EXCEL_TEMPLATE: 'LOAD_EXCEL',
});
/**
 * Optional inputs a block ignores when they are not of a type they take (it falls back on its
 * parameter): unwiring one of the wrong type leaves the run as it was. CURL_REQUEST reads its
 * "curl" input only when it is text, else its "curl" parameter.
 */
const INPUTS_IGNORING_OTHER_TYPES = Object.freeze({
    CURL_REQUEST: ['curl'],
});
const localeOf = (asked) => (String(asked !== null && asked !== void 0 ? asked : '').toLowerCase().startsWith('fr') ? 'fr' : 'en');
/** The fix descriptions, in each language. */
const TEXTS = {
    renameAlgorithm: (from, to) => ({
        en: `block "${from}" is now called "${to}" (same inputs, parameters and output)`,
        fr: `le bloc « ${from} » s'appelle maintenant « ${to} » (mêmes entrées, paramètres et sortie)`,
    }),
    renameParameter: (from, to) => ({
        en: `parameter "${from}" renamed "${to}": the block ignored it under its old spelling, it will now read it`,
        fr: `paramètre « ${from} » renommé « ${to} » : le bloc l'ignorait sous cette orthographe, il le lira désormais`,
    }),
    removeParameter: (name, algorithm) => ({
        en: `parameter "${name}" removed: ${algorithm} has no such parameter and never read it`,
        fr: `paramètre « ${name} » retiré : ${algorithm} n'a pas ce paramètre et ne le lisait pas`,
    }),
    unbindParameter: (name, ref, algorithm) => ({
        en: `"${ref}" no longer gives parameter "${name}", which ${algorithm} does not have; the block still waits for "${ref}" (after)`,
        fr: `« ${ref} » ne donne plus le paramètre « ${name} », que ${algorithm} n'a pas ; le bloc attend toujours « ${ref} » (après)`,
    }),
    extraInputToAfter: (ref, algorithm, count) => ({
        en: `input "${ref}" unwired: ${algorithm} takes ${count} input(s) and never read it; the block still waits for it (after)`,
        fr: `entrée « ${ref} » débranchée : ${algorithm} prend ${count} entrée(s) et ne la lisait pas ; le bloc l'attend toujours (après)`,
    }),
    extraInputRemoved: (algorithm, count) => ({
        en: `input "$node" unwired: ${algorithm} takes ${count} input(s) and never read it`,
        fr: `entrée « $node » débranchée : ${algorithm} prend ${count} entrée(s) et ne la lisait pas`,
    }),
    wrongTypeToAfter: (ref, input, types, given, ignored) => ({
        en: `input "${ref}" unwired from the optional input "${input}" (it takes ${types}, "${ref}" gives ${given}); the block still waits for it (after). ` +
            (ignored ? 'The block ignored it: the run is the same' : 'Check the block did not use it'),
        fr: `entrée « ${ref} » débranchée de l'entrée facultative « ${input} » (elle prend ${types}, « ${ref} » donne ${given}) ; le bloc l'attend toujours (après). ` +
            (ignored ? "Le bloc l'ignorait : le run est le même" : "Vérifier que le bloc ne s'en servait pas"),
    }),
    wrongTypeRemoved: (input, types, ignored) => ({
        en: `input "$node" unwired from the optional input "${input}" (it takes ${types}, "$node" gives SpinalNode). ` +
            (ignored ? 'The block ignored it: the run is the same' : 'Check the block did not use it'),
        fr: `entrée « $node » débranchée de l'entrée facultative « ${input} » (elle prend ${types}, « $node » donne SpinalNode). ` +
            (ignored ? "Le bloc l'ignorait : le run est le même" : "Vérifier que le bloc ne s'en servait pas"),
    }),
    resolverOutputRef: (ref, leaves) => ({
        en: `outputRef set to "${ref}": of the blocks no other block uses (${leaves.join(', ')}), it is the one the runs take the work nodes from`,
        fr: `outputRef mis à « ${ref} » : des blocs qu'aucun autre n'utilise (${leaves.join(', ')}), c'est celui dont les runs prennent les nœuds de travail`,
    }),
    removeOutputRef: (workflow, ref) => ({
        en: `outputRef "${ref}" removed from ${workflow}: only the worknodeResolver has one, the runs ignored it`,
        fr: `outputRef « ${ref} » retiré de ${workflow} : seul le worknodeResolver en a un, les runs l'ignoraient`,
    }),
    triggerNumber: (field, value) => ({
        en: `"${field}" written as the number ${value} instead of the text "${value}"`,
        fr: `« ${field} » écrit comme le nombre ${value} au lieu du texte « ${value} »`,
    }),
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const isNumericText = (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value.trim()));
class AnalysisMigrationService {
    constructor(nodeManager, registry) {
        this.nodeManager = nodeManager;
        this.registry = registry;
        this.factory = new AnalysisFactoryService_1.default(nodeManager, new WorkflowBlockManagerService_1.default(), registry);
    }
    // ─────────────────────────────────────────────────────
    //  ONE CONFIG
    // ─────────────────────────────────────────────────────
    /**
     * Checks a config as a save would, and proposes the fixes for what it refuses. Pure: reads
     * nothing, writes nothing. `config` is not changed.
     */
    checkConfig(config, options = {}) {
        const macros = options.macros;
        const errors = this.factory.validateConfig(config, { macros });
        if (errors.length === 0)
            return { verdict: 'ok', errors, fixes: [], remainingErrors: [] };
        const locale = localeOf(options.locale);
        const fixed = clone(config);
        const fixes = [];
        const fix = (path, kind, effect, text) => fixes.push({ path, kind, effect, description: text[locale] });
        // First off the input workflow and registers (3.11.0): the blocks are then fixed where they now are.
        (0, registerMigration_1.migrateRegisters)(fixed, fix);
        if (fixed.worknodeResolver) {
            this.fixWorkflow(fixed.worknodeResolver, 'worknodeResolver', undefined, fix, macros);
            this.fixResolverOutput(fixed.worknodeResolver, fix);
        }
        for (const name of ['inputWorkflow', 'executionWorkflow']) {
            const workflow = fixed[name];
            if (!workflow)
                continue;
            this.fixWorkflow(workflow, name, undefined, fix, macros);
            if (workflow.outputRef !== undefined) {
                fix(name, 'removeOutputRef', 'none', TEXTS.removeOutputRef(name, String(workflow.outputRef)));
                delete workflow.outputRef;
            }
        }
        this.fixTriggers(fixed, fix);
        const remainingErrors = fixes.length > 0 ? this.factory.validateConfig(fixed, { macros }) : errors;
        return Object.assign({ verdict: remainingErrors.length === 0 ? 'fixable' : 'manual', errors,
            fixes,
            remainingErrors }, (fixes.length > 0 ? { fixedConfig: fixed } : {}));
    }
    /**
     * Fixes the blocks of a workflow, then of the sub-workflows of its containers. The scope is
     * the one validateConfig checks a block in: the workflow's own blocks and iteration items,
     * and those of the workflows that enclose it.
     */
    fixWorkflow(workflow, path, outer, fix, macros) {
        var _a, _b, _c;
        if (!workflow || !Array.isArray(workflow.blocks))
            return;
        const blocks = workflow.blocks.filter((block) => block && typeof block.ref === 'string');
        // Renames first: a block's name gives its output type, which the blocks it feeds are checked against.
        for (const block of blocks) {
            const renamed = exports.RENAMED_ALGORITHMS[block.algorithmName];
            if (renamed && !this.registry.has(block.algorithmName) && this.registry.has(renamed)) {
                fix(`${path}.${block.ref}`, 'renameAlgorithm', 'none', TEXTS.renameAlgorithm(block.algorithmName, renamed));
                block.algorithmName = renamed;
            }
        }
        const scope = {
            refs: new Set([...((_a = outer === null || outer === void 0 ? void 0 : outer.refs) !== null && _a !== void 0 ? _a : []), ...blocks.map((block) => block.ref)]),
            itemRefs: new Set((_b = outer === null || outer === void 0 ? void 0 : outer.itemRefs) !== null && _b !== void 0 ? _b : []),
            types: new Map((_c = outer === null || outer === void 0 ? void 0 : outer.types) !== null && _c !== void 0 ? _c : []),
        };
        for (const block of blocks) {
            scope.types.set(block.ref, this.factory.outputTypeOf(block, macros));
            if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) && block.itemRef)
                scope.itemRefs.add(block.itemRef);
        }
        for (const block of blocks) {
            const blockPath = `${path}.${block.ref}`;
            // A MACRO block is checked against its macro, not against the catalog's MACRO entry.
            if (this.registry.has(block.algorithmName) && !(0, analysisMacro_1.isMacroBlock)(block.algorithmName)) {
                const definition = this.registry.get(block.algorithmName);
                this.fixParameters(block, definition, blockPath, fix);
                this.fixInputs(block, definition, blockPath, scope, fix);
            }
            if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) && block.subWorkflow) {
                this.fixWorkflow(block.subWorkflow, `${blockPath}.subWorkflow`, scope, fix, macros);
            }
            if (block.algorithmName === 'IF') {
                if (block.thenWorkflow)
                    this.fixWorkflow(block.thenWorkflow, `${blockPath}.thenWorkflow`, scope, fix, macros);
                if (block.elseWorkflow)
                    this.fixWorkflow(block.elseWorkflow, `${blockPath}.elseWorkflow`, scope, fix, macros);
            }
        }
    }
    /**
     * A parameter the block does not declare: renamed when only its case differs from one it
     * declares and does not have (the block will read it), removed otherwise (the block never
     * read it). A parameter given by a block that the block does not declare: unbound, the block
     * still waiting for its source (after).
     */
    fixParameters(block, definition, path, fix) {
        const declared = definition.parameters.map((parameter) => parameter.name);
        const given = block.parameters;
        if (given && typeof given === 'object' && !Array.isArray(given)) {
            for (const name of Object.keys(given)) {
                if (declared.includes(name))
                    continue;
                const sameName = declared.find((candidate) => candidate.toLowerCase() === name.toLowerCase() && !(candidate in given));
                if (sameName) {
                    fix(path, 'renameParameter', 'check', TEXTS.renameParameter(name, sameName));
                    given[sameName] = given[name];
                }
                else {
                    fix(path, 'removeParameter', 'none', TEXTS.removeParameter(name, definition.name));
                }
                delete given[name];
            }
        }
        const bound = block.parameterInputs;
        if (bound && typeof bound === 'object' && !Array.isArray(bound)) {
            for (const [name, ref] of Object.entries(bound)) {
                if (declared.includes(name) || typeof ref !== 'string')
                    continue;
                fix(path, 'unbindParameter', 'none', TEXTS.unbindParameter(name, ref, definition.name));
                delete bound[name];
                this.addAfter(block, ref);
            }
            if (Object.keys(bound).length === 0)
                delete block.parameterInputs;
        }
    }
    /**
     * The inputs a save refuses and a fix can take away without breaking the others' positions —
     * the last ones:
     * - inputs past the ones the block declares (unless its last takes several): it never read them;
     * - an optional last input fed a type it does not take: the block may have ignored it (as
     *   CURL_REQUEST does a node), or not: "check".
     * Each one taken away stays a dependency (after), so the block runs when it ran. A required
     * input of the wrong type is left to a person.
     */
    fixInputs(block, definition, path, scope, fix) {
        var _a, _b;
        if (!Array.isArray(block.inputs))
            return;
        const declared = definition.inputs;
        const variadic = declared.length > 0 && declared[declared.length - 1].variadic === true;
        if (!variadic) {
            while (block.inputs.length > declared.length) {
                const ref = block.inputs.pop();
                if (ref === '$node') {
                    fix(path, 'removeInput', 'none', TEXTS.extraInputRemoved(definition.name, declared.length));
                }
                else {
                    fix(path, 'inputToAfter', 'none', TEXTS.extraInputToAfter(ref, definition.name, declared.length));
                    this.addAfter(block, ref);
                }
            }
        }
        while (block.inputs.length > 0) {
            const index = block.inputs.length - 1;
            const ref = block.inputs[index];
            const input = (_a = declared[index]) !== null && _a !== void 0 ? _a : (variadic ? declared[declared.length - 1] : undefined);
            if (!input || typeof ref !== 'string' || input.required !== false)
                break;
            // An optional variadic input past its first position: dropping one changes how many are given, not which.
            if (variadic && index >= declared.length)
                break;
            const source = this.typeOfRef(ref, scope);
            if (this.factory.canFeed(source, input.types))
                break;
            const types = input.types.join(' | ');
            const ignored = ((_b = INPUTS_IGNORING_OTHER_TYPES[definition.name]) !== null && _b !== void 0 ? _b : []).includes(input.name);
            const effect = ignored ? 'none' : 'check';
            block.inputs.pop();
            if (ref === '$node') {
                fix(path, 'removeInput', effect, TEXTS.wrongTypeRemoved(input.name, types, ignored));
            }
            else {
                fix(path, 'inputToAfter', effect, TEXTS.wrongTypeToAfter(ref, input.name, types, source, ignored));
                this.addAfter(block, ref);
            }
        }
        if (block.inputs.length === 0)
            delete block.inputs;
    }
    /**
     * A resolver with several last blocks and no outputRef: the runs took the work nodes from the
     * last of them in the order the stored definition lists its blocks (the order the graph holds
     * them, which getAnalyticDetails keeps) — that one becomes the outputRef.
     */
    fixResolverOutput(workflow, fix) {
        if (workflow.outputRef !== undefined || !Array.isArray(workflow.blocks))
            return;
        const leaves = (0, AnalysisFactoryService_1.resolverLeaves)(workflow.blocks);
        if (leaves.length <= 1)
            return;
        const output = leaves[leaves.length - 1];
        fix('worknodeResolver', 'resolverOutputRef', 'none', TEXTS.resolverOutputRef(output, leaves));
        workflow.outputRef = output;
    }
    /** A trigger's number written as text ("30000"): written as the number. */
    fixTriggers(config, fix) {
        if (!Array.isArray(config.triggers))
            return;
        config.triggers.forEach((trigger, index) => {
            if (!trigger || typeof trigger !== 'object')
                return;
            const fields = trigger.type === 'INTERVAL_TIME' ? ['intervalTimeMs'] : trigger.type === 'COV' ? ['threshold'] : [];
            for (const field of fields) {
                if (!isNumericText(trigger[field]))
                    continue;
                fix(`triggers[${index}]`, 'triggerNumber', 'none', TEXTS.triggerNumber(field, trigger[field].trim()));
                trigger[field] = Number(trigger[field].trim());
            }
        });
    }
    /** The type a ref gives, as validateConfig sees it. */
    typeOfRef(ref, scope) {
        var _a;
        if (ref === '$node')
            return 'SpinalNode';
        if (scope.itemRefs.has(ref))
            return 'any';
        return (_a = scope.types.get(ref)) !== null && _a !== void 0 ? _a : 'any';
    }
    /** Adds `ref` to the block's order-only dependencies, unless it is already there ('$node' is always there). */
    addAfter(block, ref) {
        var _a;
        if (ref === '$node')
            return;
        const after = Array.isArray(block.after) ? block.after : [];
        if (!after.includes(ref) && !((_a = block.inputs) !== null && _a !== void 0 ? _a : []).includes(ref))
            after.push(ref);
        if (after.length > 0)
            block.after = after;
    }
    // ─────────────────────────────────────────────────────
    //  STORED ANALYTICS
    // ─────────────────────────────────────────────────────
    /** Checks one stored analytic: its definition, read as GET /analytics/:id gives it. */
    checkStoredAnalytic(analysisNode, options = {}) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            const identity = {
                analysisId: analysisNode._server_id,
                analysisName: analysisNode.getName().get(),
                contextId: (_a = options.contextNode) === null || _a === void 0 ? void 0 : _a._server_id,
                contextName: (_c = (_b = options.contextNode) === null || _b === void 0 ? void 0 : _b.getName().get()) !== null && _c !== void 0 ? _c : '',
            };
            let active;
            try {
                active = yield this.nodeManager.isAnalysisActive(analysisNode);
            }
            catch (_d) {
                active = undefined;
            }
            let config;
            try {
                spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(analysisNode);
                config = yield this.nodeManager.getAnalyticDetails(analysisNode);
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return Object.assign(Object.assign({}, identity), { active, verdict: 'unreadable', errors: [`the stored definition could not be read: ${message}`], fixes: [], remainingErrors: [] });
            }
            // The macros its MACRO blocks call, as a save of it would read them.
            let macros = options.macros;
            if (!macros && (0, AnalysisFactoryService_1.callsMacros)(config.worknodeResolver, config.inputWorkflow, config.executionWorkflow)) {
                macros = yield (0, macroLibrary_1.loadMacroCatalog)(analysisNode);
            }
            return Object.assign(Object.assign(Object.assign({}, identity), { contextName: identity.contextName || config.contextName, active }), this.checkConfig(config, Object.assign(Object.assign({}, options), { macros })));
        });
    }
    /**
     * Checks every analytic of the graph's analysis contexts (or of the contexts given). The
     * analytics refused are listed first: unreadable, manual, fixable, then the ones that pass.
     */
    checkStoredAnalytics(graph, options = {}) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const contexts = (_a = options.contexts) !== null && _a !== void 0 ? _a : (graph ? yield this.nodeManager.getContexts(graph) : []);
            const analytics = [];
            // Read once for all of them.
            const macros = (_b = options.macros) !== null && _b !== void 0 ? _b : (graph || contexts[0] ? yield (0, macroLibrary_1.loadMacroCatalog)(graph !== null && graph !== void 0 ? graph : contexts[0]) : undefined);
            for (const contextNode of contexts) {
                const analysisNodes = yield this.nodeManager.getAnalysisNodesByContextNode(contextNode);
                for (const analysisNode of analysisNodes) {
                    analytics.push(yield this.checkStoredAnalytic(analysisNode, Object.assign(Object.assign({}, options), { macros, contextNode })));
                }
            }
            return buildReport(analytics);
        });
    }
}
exports.default = AnalysisMigrationService;
const VERDICT_ORDER = ['unreadable', 'manual', 'fixable', 'ok'];
/** A report over checked analytics: the refused ones first, counted by verdict. */
function buildReport(analytics) {
    const counts = { ok: 0, fixable: 0, manual: 0, unreadable: 0 };
    for (const check of analytics)
        counts[check.verdict]++;
    const sorted = analytics
        .map((check, index) => ({ check, index }))
        .sort((a, b) => VERDICT_ORDER.indexOf(a.check.verdict) - VERDICT_ORDER.indexOf(b.check.verdict) || a.index - b.index)
        .map(({ check }) => check);
    return { moduleVersion: version_1.VERSION, checkedAt: new Date().toISOString(), counts, analytics: sorted };
}
exports.buildReport = buildReport;
//# sourceMappingURL=AnalysisMigrationService.js.map