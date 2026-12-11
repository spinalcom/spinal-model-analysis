/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalGraph, SpinalGraphService, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import AnalysisFactoryService, { callsMacros, resolverLeaves } from './AnalysisFactoryService';
import { isMacroBlock } from '../constants/analysisMacro';
import { MacroCatalog, loadMacroCatalog } from './macroLibrary';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import { AlgorithmDefinition, AlgorithmRegistry } from '../algorithms/definitions/core';
import { IAnalysisConfigJSON, IBlockConfigJSON, IWorkflowConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { isIterationBlock } from '../constants/analysisWorkflowBlock';
import { VERSION } from '../version';
import { RegisterFixKind, migrateRegisters } from './registerMigration';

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
export const RENAMED_ALGORITHMS: Readonly<Record<string, string>> = Object.freeze({
    LOAD_EXCEL_TEMPLATE: 'LOAD_EXCEL',
});

/**
 * Optional inputs a block ignores when they are not of a type they take (it falls back on its
 * parameter): unwiring one of the wrong type leaves the run as it was. CURL_REQUEST reads its
 * "curl" input only when it is text, else its "curl" parameter.
 */
const INPUTS_IGNORING_OTHER_TYPES: Readonly<Record<string, readonly string[]>> = Object.freeze({
    CURL_REQUEST: ['curl'],
});

export type MigrationFixKind =
    | 'renameAlgorithm'
    | 'renameParameter'
    | 'removeParameter'
    | 'unbindParameter'
    | 'inputToAfter'
    | 'removeInput'
    | 'resolverOutputRef'
    | 'removeOutputRef'
    | 'triggerNumber'
    | RegisterFixKind;

/** "none": runs exactly as before; "check": the block may get something else than before. */
export type MigrationFixEffect = 'none' | 'check';

export interface IMigrationFix {
    /** Where, as validateConfig names it: "executionWorkflow.CurL", "triggers[0]"… */
    path: string;
    kind: MigrationFixKind;
    effect: MigrationFixEffect;
    /** What the fix changes, in the locale asked for. */
    description: string;
}

/**
 * - ok: saved again as it is, it passes;
 * - fixable: refused as it is, the fixes make it pass;
 * - manual: refused, and some errors need a person (remainingErrors);
 * - unreadable: its stored definition could not be read.
 */
export type MigrationVerdict = 'ok' | 'fixable' | 'manual' | 'unreadable';

export interface IMigrationCheck {
    verdict: MigrationVerdict;
    /** What a save of the config as it is would be refused for ([] when ok). */
    errors: string[];
    /** The changes proposed, in the order they apply. */
    fixes: IMigrationFix[];
    /** What a save of fixedConfig would still be refused for. */
    remainingErrors: string[];
    /** The config with the fixes applied — when there is at least one. */
    fixedConfig?: IAnalysisConfigJSON;
}

export interface IStoredAnalyticCheck extends IMigrationCheck {
    analysisId?: number;
    analysisName: string;
    contextId?: number;
    contextName: string;
    /** Whether the analytic is Active: an active one fails at its runs too, until it is fixed. */
    active?: boolean;
}

export interface IMigrationReport {
    /** The module version whose checks were applied. */
    moduleVersion: string;
    checkedAt: string;
    counts: Record<MigrationVerdict, number>;
    analytics: IStoredAnalyticCheck[];
}

export interface MigrationCheckOptions {
    /** The language of the fix descriptions: 'en' (default) or 'fr'. */
    locale?: string;
    /**
     * The macros of the BOS, by name: the MACRO blocks are checked against them, as a save does.
     * The checks of stored analytics read them from the graph when not given.
     */
    macros?: MacroCatalog;
}

type Locale = 'en' | 'fr';
const localeOf = (asked?: string): Locale => (String(asked ?? '').toLowerCase().startsWith('fr') ? 'fr' : 'en');

/** The fix descriptions, in each language. */
const TEXTS = {
    renameAlgorithm: (from: string, to: string) => ({
        en: `block "${from}" is now called "${to}" (same inputs, parameters and output)`,
        fr: `le bloc « ${from} » s'appelle maintenant « ${to} » (mêmes entrées, paramètres et sortie)`,
    }),
    renameParameter: (from: string, to: string) => ({
        en: `parameter "${from}" renamed "${to}": the block ignored it under its old spelling, it will now read it`,
        fr: `paramètre « ${from} » renommé « ${to} » : le bloc l'ignorait sous cette orthographe, il le lira désormais`,
    }),
    removeParameter: (name: string, algorithm: string) => ({
        en: `parameter "${name}" removed: ${algorithm} has no such parameter and never read it`,
        fr: `paramètre « ${name} » retiré : ${algorithm} n'a pas ce paramètre et ne le lisait pas`,
    }),
    unbindParameter: (name: string, ref: string, algorithm: string) => ({
        en: `"${ref}" no longer gives parameter "${name}", which ${algorithm} does not have; the block still waits for "${ref}" (after)`,
        fr: `« ${ref} » ne donne plus le paramètre « ${name} », que ${algorithm} n'a pas ; le bloc attend toujours « ${ref} » (après)`,
    }),
    extraInputToAfter: (ref: string, algorithm: string, count: number) => ({
        en: `input "${ref}" unwired: ${algorithm} takes ${count} input(s) and never read it; the block still waits for it (after)`,
        fr: `entrée « ${ref} » débranchée : ${algorithm} prend ${count} entrée(s) et ne la lisait pas ; le bloc l'attend toujours (après)`,
    }),
    extraInputRemoved: (algorithm: string, count: number) => ({
        en: `input "$node" unwired: ${algorithm} takes ${count} input(s) and never read it`,
        fr: `entrée « $node » débranchée : ${algorithm} prend ${count} entrée(s) et ne la lisait pas`,
    }),
    wrongTypeToAfter: (ref: string, input: string, types: string, given: string, ignored: boolean) => ({
        en: `input "${ref}" unwired from the optional input "${input}" (it takes ${types}, "${ref}" gives ${given}); the block still waits for it (after). ` +
            (ignored ? 'The block ignored it: the run is the same' : 'Check the block did not use it'),
        fr: `entrée « ${ref} » débranchée de l'entrée facultative « ${input} » (elle prend ${types}, « ${ref} » donne ${given}) ; le bloc l'attend toujours (après). ` +
            (ignored ? "Le bloc l'ignorait : le run est le même" : "Vérifier que le bloc ne s'en servait pas"),
    }),
    wrongTypeRemoved: (input: string, types: string, ignored: boolean) => ({
        en: `input "$node" unwired from the optional input "${input}" (it takes ${types}, "$node" gives SpinalNode). ` +
            (ignored ? 'The block ignored it: the run is the same' : 'Check the block did not use it'),
        fr: `entrée « $node » débranchée de l'entrée facultative « ${input} » (elle prend ${types}, « $node » donne SpinalNode). ` +
            (ignored ? "Le bloc l'ignorait : le run est le même" : "Vérifier que le bloc ne s'en servait pas"),
    }),
    resolverOutputRef: (ref: string, leaves: string[]) => ({
        en: `outputRef set to "${ref}": of the blocks no other block uses (${leaves.join(', ')}), it is the one the runs take the work nodes from`,
        fr: `outputRef mis à « ${ref} » : des blocs qu'aucun autre n'utilise (${leaves.join(', ')}), c'est celui dont les runs prennent les nœuds de travail`,
    }),
    removeOutputRef: (workflow: string, ref: string) => ({
        en: `outputRef "${ref}" removed from ${workflow}: only the worknodeResolver has one, the runs ignored it`,
        fr: `outputRef « ${ref} » retiré de ${workflow} : seul le worknodeResolver en a un, les runs l'ignoraient`,
    }),
    triggerNumber: (field: string, value: string) => ({
        en: `"${field}" written as the number ${value} instead of the text "${value}"`,
        fr: `« ${field} » écrit comme le nombre ${value} au lieu du texte « ${value} »`,
    }),
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const isNumericText = (value: unknown): value is string =>
    typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value.trim()));

/** The refs a block may name in a workflow: its blocks, the iteration items in scope, their types. */
interface Scope {
    refs: Set<string>;
    itemRefs: Set<string>;
    types: Map<string, string>;
}

export default class AnalysisMigrationService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly registry: AlgorithmRegistry;
    private readonly factory: AnalysisFactoryService;

    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry) {
        this.nodeManager = nodeManager;
        this.registry = registry;
        this.factory = new AnalysisFactoryService(nodeManager, new WorkflowBlockManagerService(), registry);
    }

    // ─────────────────────────────────────────────────────
    //  ONE CONFIG
    // ─────────────────────────────────────────────────────

    /**
     * Checks a config as a save would, and proposes the fixes for what it refuses. Pure: reads
     * nothing, writes nothing. `config` is not changed.
     */
    public checkConfig(config: IAnalysisConfigJSON, options: MigrationCheckOptions = {}): IMigrationCheck {
        const macros = options.macros;
        const errors = this.factory.validateConfig(config, { macros });
        if (errors.length === 0) return { verdict: 'ok', errors, fixes: [], remainingErrors: [] };

        const locale = localeOf(options.locale);
        const fixed = clone(config);
        const fixes: IMigrationFix[] = [];
        const fix = (path: string, kind: MigrationFixKind, effect: MigrationFixEffect, text: Record<Locale, string>) =>
            fixes.push({ path, kind, effect, description: text[locale] });

        // First off the input workflow and registers (3.11.0): the blocks are then fixed where they now are.
        migrateRegisters(fixed, fix);
        if (fixed.worknodeResolver) {
            this.fixWorkflow(fixed.worknodeResolver, 'worknodeResolver', undefined, fix, macros);
            this.fixResolverOutput(fixed.worknodeResolver, fix);
        }
        for (const name of ['inputWorkflow', 'executionWorkflow'] as const) {
            const workflow = fixed[name];
            if (!workflow) continue;
            this.fixWorkflow(workflow, name, undefined, fix, macros);
            if (workflow.outputRef !== undefined) {
                fix(name, 'removeOutputRef', 'none', TEXTS.removeOutputRef(name, String(workflow.outputRef)));
                delete workflow.outputRef;
            }
        }
        this.fixTriggers(fixed, fix);

        const remainingErrors = fixes.length > 0 ? this.factory.validateConfig(fixed, { macros }) : errors;
        return {
            verdict: remainingErrors.length === 0 ? 'fixable' : 'manual',
            errors,
            fixes,
            remainingErrors,
            ...(fixes.length > 0 ? { fixedConfig: fixed } : {}),
        };
    }

    /**
     * Fixes the blocks of a workflow, then of the sub-workflows of its containers. The scope is
     * the one validateConfig checks a block in: the workflow's own blocks and iteration items,
     * and those of the workflows that enclose it.
     */
    private fixWorkflow(
        workflow: IWorkflowConfigJSON | { blocks: IBlockConfigJSON[] },
        path: string,
        outer: Scope | undefined,
        fix: (path: string, kind: MigrationFixKind, effect: MigrationFixEffect, text: Record<Locale, string>) => void,
        macros?: MacroCatalog
    ): void {
        if (!workflow || !Array.isArray(workflow.blocks)) return;
        const blocks = workflow.blocks.filter((block) => block && typeof block.ref === 'string');

        // Renames first: a block's name gives its output type, which the blocks it feeds are checked against.
        for (const block of blocks) {
            const renamed = RENAMED_ALGORITHMS[block.algorithmName];
            if (renamed && !this.registry.has(block.algorithmName) && this.registry.has(renamed)) {
                fix(`${path}.${block.ref}`, 'renameAlgorithm', 'none', TEXTS.renameAlgorithm(block.algorithmName, renamed));
                block.algorithmName = renamed;
            }
        }

        const scope: Scope = {
            refs: new Set([...(outer?.refs ?? []), ...blocks.map((block) => block.ref)]),
            itemRefs: new Set(outer?.itemRefs ?? []),
            types: new Map(outer?.types ?? []),
        };
        for (const block of blocks) {
            scope.types.set(block.ref, this.factory.outputTypeOf(block, macros));
            if (isIterationBlock(block.algorithmName) && block.itemRef) scope.itemRefs.add(block.itemRef);
        }

        for (const block of blocks) {
            const blockPath = `${path}.${block.ref}`;
            // A MACRO block is checked against its macro, not against the catalog's MACRO entry.
            if (this.registry.has(block.algorithmName) && !isMacroBlock(block.algorithmName)) {
                const definition = this.registry.get(block.algorithmName);
                this.fixParameters(block, definition, blockPath, fix);
                this.fixInputs(block, definition, blockPath, scope, fix);
            }
            if (isIterationBlock(block.algorithmName) && block.subWorkflow) {
                this.fixWorkflow(block.subWorkflow, `${blockPath}.subWorkflow`, scope, fix, macros);
            }
            if (block.algorithmName === 'IF') {
                if (block.thenWorkflow) this.fixWorkflow(block.thenWorkflow, `${blockPath}.thenWorkflow`, scope, fix, macros);
                if (block.elseWorkflow) this.fixWorkflow(block.elseWorkflow, `${blockPath}.elseWorkflow`, scope, fix, macros);
            }
        }
    }

    /**
     * A parameter the block does not declare: renamed when only its case differs from one it
     * declares and does not have (the block will read it), removed otherwise (the block never
     * read it). A parameter given by a block that the block does not declare: unbound, the block
     * still waiting for its source (after).
     */
    private fixParameters(
        block: IBlockConfigJSON,
        definition: AlgorithmDefinition,
        path: string,
        fix: (path: string, kind: MigrationFixKind, effect: MigrationFixEffect, text: Record<Locale, string>) => void
    ): void {
        const declared = definition.parameters.map((parameter) => parameter.name);
        const given = block.parameters;
        if (given && typeof given === 'object' && !Array.isArray(given)) {
            for (const name of Object.keys(given)) {
                if (declared.includes(name)) continue;
                const sameName = declared.find(
                    (candidate) => candidate.toLowerCase() === name.toLowerCase() && !(candidate in given)
                );
                if (sameName) {
                    fix(path, 'renameParameter', 'check', TEXTS.renameParameter(name, sameName));
                    given[sameName] = given[name];
                } else {
                    fix(path, 'removeParameter', 'none', TEXTS.removeParameter(name, definition.name));
                }
                delete given[name];
            }
        }

        const bound = block.parameterInputs;
        if (bound && typeof bound === 'object' && !Array.isArray(bound)) {
            for (const [name, ref] of Object.entries(bound)) {
                if (declared.includes(name) || typeof ref !== 'string') continue;
                fix(path, 'unbindParameter', 'none', TEXTS.unbindParameter(name, ref, definition.name));
                delete bound[name];
                this.addAfter(block, ref);
            }
            if (Object.keys(bound).length === 0) delete block.parameterInputs;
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
    private fixInputs(
        block: IBlockConfigJSON,
        definition: AlgorithmDefinition,
        path: string,
        scope: Scope,
        fix: (path: string, kind: MigrationFixKind, effect: MigrationFixEffect, text: Record<Locale, string>) => void
    ): void {
        if (!Array.isArray(block.inputs)) return;
        const declared = definition.inputs;
        const variadic = declared.length > 0 && declared[declared.length - 1].variadic === true;

        if (!variadic) {
            while (block.inputs.length > declared.length) {
                const ref = block.inputs.pop()!;
                if (ref === '$node') {
                    fix(path, 'removeInput', 'none', TEXTS.extraInputRemoved(definition.name, declared.length));
                } else {
                    fix(path, 'inputToAfter', 'none', TEXTS.extraInputToAfter(ref, definition.name, declared.length));
                    this.addAfter(block, ref);
                }
            }
        }

        while (block.inputs.length > 0) {
            const index = block.inputs.length - 1;
            const ref = block.inputs[index];
            const input = declared[index] ?? (variadic ? declared[declared.length - 1] : undefined);
            if (!input || typeof ref !== 'string' || input.required !== false) break;
            // An optional variadic input past its first position: dropping one changes how many are given, not which.
            if (variadic && index >= declared.length) break;
            const source = this.typeOfRef(ref, scope);
            if (this.factory.canFeed(source, input.types)) break;
            const types = input.types.join(' | ');
            const ignored = (INPUTS_IGNORING_OTHER_TYPES[definition.name] ?? []).includes(input.name);
            const effect: MigrationFixEffect = ignored ? 'none' : 'check';
            block.inputs.pop();
            if (ref === '$node') {
                fix(path, 'removeInput', effect, TEXTS.wrongTypeRemoved(input.name, types, ignored));
            } else {
                fix(path, 'inputToAfter', effect, TEXTS.wrongTypeToAfter(ref, input.name, types, source, ignored));
                this.addAfter(block, ref);
            }
        }
        if (block.inputs.length === 0) delete block.inputs;
    }

    /**
     * A resolver with several last blocks and no outputRef: the runs took the work nodes from the
     * last of them in the order the stored definition lists its blocks (the order the graph holds
     * them, which getAnalyticDetails keeps) — that one becomes the outputRef.
     */
    private fixResolverOutput(
        workflow: IWorkflowConfigJSON,
        fix: (path: string, kind: MigrationFixKind, effect: MigrationFixEffect, text: Record<Locale, string>) => void
    ): void {
        if (workflow.outputRef !== undefined || !Array.isArray(workflow.blocks)) return;
        const leaves = resolverLeaves(workflow.blocks);
        if (leaves.length <= 1) return;
        const output = leaves[leaves.length - 1];
        fix('worknodeResolver', 'resolverOutputRef', 'none', TEXTS.resolverOutputRef(output, leaves));
        workflow.outputRef = output;
    }

    /** A trigger's number written as text ("30000"): written as the number. */
    private fixTriggers(
        config: IAnalysisConfigJSON,
        fix: (path: string, kind: MigrationFixKind, effect: MigrationFixEffect, text: Record<Locale, string>) => void
    ): void {
        if (!Array.isArray(config.triggers)) return;
        config.triggers.forEach((trigger: any, index) => {
            if (!trigger || typeof trigger !== 'object') return;
            const fields =
                trigger.type === 'INTERVAL_TIME' ? ['intervalTimeMs'] : trigger.type === 'COV' ? ['threshold'] : [];
            for (const field of fields) {
                if (!isNumericText(trigger[field])) continue;
                fix(`triggers[${index}]`, 'triggerNumber', 'none', TEXTS.triggerNumber(field, trigger[field].trim()));
                trigger[field] = Number(trigger[field].trim());
            }
        });
    }

    /** The type a ref gives, as validateConfig sees it. */
    private typeOfRef(ref: string, scope: Scope): string {
        if (ref === '$node') return 'SpinalNode';
        if (scope.itemRefs.has(ref)) return 'any';
        return scope.types.get(ref) ?? 'any';
    }

    /** Adds `ref` to the block's order-only dependencies, unless it is already there ('$node' is always there). */
    private addAfter(block: IBlockConfigJSON, ref: string): void {
        if (ref === '$node') return;
        const after = Array.isArray(block.after) ? block.after : [];
        if (!after.includes(ref) && !(block.inputs ?? []).includes(ref)) after.push(ref);
        if (after.length > 0) block.after = after;
    }

    // ─────────────────────────────────────────────────────
    //  STORED ANALYTICS
    // ─────────────────────────────────────────────────────

    /** Checks one stored analytic: its definition, read as GET /analytics/:id gives it. */
    public async checkStoredAnalytic(
        analysisNode: SpinalNode<any>,
        options: MigrationCheckOptions & { contextNode?: SpinalNode<any> } = {}
    ): Promise<IStoredAnalyticCheck> {
        const identity = {
            analysisId: analysisNode._server_id,
            analysisName: analysisNode.getName().get(),
            contextId: options.contextNode?._server_id,
            contextName: options.contextNode?.getName().get() ?? '',
        };
        let active: boolean | undefined;
        try {
            active = await this.nodeManager.isAnalysisActive(analysisNode);
        } catch {
            active = undefined;
        }
        let config: IAnalysisConfigJSON;
        try {
            SpinalGraphService._addNode(analysisNode);
            config = await this.nodeManager.getAnalyticDetails(analysisNode);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
                ...identity,
                active,
                verdict: 'unreadable',
                errors: [`the stored definition could not be read: ${message}`],
                fixes: [],
                remainingErrors: [],
            };
        }
        // The macros its MACRO blocks call, as a save of it would read them.
        let macros = options.macros;
        if (!macros && callsMacros(config.worknodeResolver, config.inputWorkflow, config.executionWorkflow)) {
            macros = await loadMacroCatalog(analysisNode);
        }
        return {
            ...identity,
            contextName: identity.contextName || config.contextName,
            active,
            ...this.checkConfig(config, { ...options, macros }),
        };
    }

    /**
     * Checks every analytic of the graph's analysis contexts (or of the contexts given). The
     * analytics refused are listed first: unreadable, manual, fixable, then the ones that pass.
     */
    public async checkStoredAnalytics(
        graph: SpinalGraph<any> | undefined,
        options: MigrationCheckOptions & { contexts?: SpinalNode<any>[] } = {}
    ): Promise<IMigrationReport> {
        const contexts = options.contexts ?? (graph ? await this.nodeManager.getContexts(graph) : []);
        const analytics: IStoredAnalyticCheck[] = [];
        // Read once for all of them.
        const macros = options.macros ?? (graph || contexts[0] ? await loadMacroCatalog(graph ?? contexts[0]) : undefined);
        for (const contextNode of contexts) {
            const analysisNodes = await this.nodeManager.getAnalysisNodesByContextNode(contextNode as any);
            for (const analysisNode of analysisNodes) {
                analytics.push(await this.checkStoredAnalytic(analysisNode, { ...options, macros, contextNode }));
            }
        }
        return buildReport(analytics);
    }
}

const VERDICT_ORDER: MigrationVerdict[] = ['unreadable', 'manual', 'fixable', 'ok'];

/** A report over checked analytics: the refused ones first, counted by verdict. */
export function buildReport(analytics: IStoredAnalyticCheck[]): IMigrationReport {
    const counts: Record<MigrationVerdict, number> = { ok: 0, fixable: 0, manual: 0, unreadable: 0 };
    for (const check of analytics) counts[check.verdict]++;
    const sorted = analytics
        .map((check, index) => ({ check, index }))
        .sort((a, b) => VERDICT_ORDER.indexOf(a.check.verdict) - VERDICT_ORDER.indexOf(b.check.verdict) || a.index - b.index)
        .map(({ check }) => check);
    return { moduleVersion: VERSION, checkedAt: new Date().toISOString(), counts, analytics: sorted };
}
