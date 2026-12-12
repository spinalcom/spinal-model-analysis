/* eslint-disable @typescript-eslint/no-explicit-any */
import {
    SpinalGraph,
    SpinalGraphService,
    SpinalNode,
    SPINAL_RELATION_PTR_LST_TYPE,
} from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import AnalysisFactoryService from './AnalysisFactoryService';
import { IAnalysisConfigJSON, IBlockConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import {
    IMacroCallProblem,
    IMacroConfigJSON,
    IMacroInfo,
    IMacroSignature,
    IMacroUsage,
} from '../interfaces/IMacroConfigJSON';
import {
    ANALYSIS_MACRO_BODY_NODE_NAME,
    ANALYSIS_MACRO_BODY_NODE_TYPE,
    ANALYSIS_MACRO_NODE_TYPE,
    MACRO_CONTEXT_TO_MACRO_RELATION,
    MACRO_TO_BODY_RELATION,
    isMacroBlock,
} from '../constants/analysisMacro';
import {
    MacroCatalog,
    currentMacroBody,
    getMacroNodes,
    getOrCreateMacroContext,
    isLiveMacroNode,
    loadMacroCatalog,
    markMacroDeleted,
    readMacroSignature,
    readUsedMacroIds,
    writeUsedMacroIds,
} from './macroLibrary';
import { allBlocks } from './covTarget';
import { logMessage } from './utils';

/** A macro the save refuses: its errors, as validateMacro gives them. */
export class MacroConfigError extends Error {
    public readonly errors: string[];

    constructor(errors: string[]) {
        super(`Invalid macro:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
        this.name = 'MacroConfigError';
        this.errors = errors;
    }
}

/** A macro that cannot be deleted because blocks call it: where from. */
export class MacroInUseError extends Error {
    public readonly usage: IMacroUsage;

    constructor(name: string, usage: IMacroUsage) {
        const callers = [
            ...usage.analyses.map((analysis) => `the analysis "${analysis.analysisName}" (${analysis.contextName})`),
            ...usage.macros.map((macro) => `the macro "${macro.name}"`),
        ];
        super(`The macro "${name}" is called by ${callers.join(', ')}: remove those calls first, or delete it anyway (force).`);
        this.name = 'MacroInUseError';
        this.usage = usage;
    }
}

/** What a change of a macro would do, before it is saved (checkMacroChange). */
export interface IMacroChangeCheck {
    /** What the save of the macro itself would refuse; [] when it would be saved. */
    errors: string[];
    /** The macro's signature once saved (absent when it is refused). */
    signature?: IMacroSignature;
    /**
     * The analyses and macros that call it and that the change would break: what a save of each
     * would then refuse (and what its runs would fail on). Empty: every call still fits.
     */
    broken: IMacroCallProblem[];
    /** How many analyses and macros call it. */
    callers: number;
}

/**
 * The macros of a BOS: workflows defined once (IMacroConfigJSON) and called by MACRO blocks from
 * any analysis or from other macros. A macro lives in the graph (see constants/analysisMacro): a
 * block that calls it keeps its id, and each run loads the macro as it then is — so saving a
 * macro changes what every block that calls it runs, with nothing to copy.
 */
export default class AnalysisMacroService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly blockManager: WorkflowBlockManagerService;
    private readonly factory: AnalysisFactoryService;

    constructor(
        nodeManager: AnalyticNodeManagerService,
        blockManager: WorkflowBlockManagerService,
        factory: AnalysisFactoryService
    ) {
        this.nodeManager = nodeManager;
        this.blockManager = blockManager;
        this.factory = factory;
    }

    // ─────────────────────────────────────────────────────
    //  READ
    // ─────────────────────────────────────────────────────

    /** The macros of the graph, by name: what a config's MACRO blocks are checked against. */
    public getCatalog(graph: SpinalGraph<any>): Promise<MacroCatalog> {
        return loadMacroCatalog(graph);
    }

    /** The macros of the graph, as a library lists them, by name. */
    public async listMacros(graph: SpinalGraph<any>): Promise<IMacroInfo[]> {
        const catalog = await loadMacroCatalog(graph);
        const infos: IMacroInfo[] = [];
        for (const node of await getMacroNodes(graph)) {
            const entry = catalog.get(node.getName().get());
            if (!entry || entry.id !== node.getId().get()) continue;
            infos.push(this.infoOf(node, entry.signature));
        }
        return infos.sort((a, b) => a.name.localeCompare(b.name));
    }

    /**
     * The macro node for a key: its server id, its id in the graph, or its name. Undefined when
     * the graph has no such macro.
     */
    public async findMacroNode(graph: SpinalGraph<any>, key: string | number): Promise<SpinalNode<any> | undefined> {
        const wanted = String(key ?? '').trim();
        if (!wanted) return undefined;
        const nodes = await getMacroNodes(graph);
        return nodes.find((node) => node._server_id !== undefined && String(node._server_id) === wanted)
            ?? nodes.find((node) => node.getId().get() === wanted)
            ?? nodes.find((node) => node.getName().get() === wanted);
    }

    /** A macro as the library lists it. */
    public async getMacroInfo(macroNode: SpinalNode<any>): Promise<IMacroInfo> {
        const signature = readMacroSignature(macroNode);
        if (!signature) throw new Error(`The macro "${macroNode.getName().get()}" cannot be read: its signature is missing.`);
        // Under the names the macros it calls have now.
        const catalog = await loadMacroCatalog(macroNode);
        return this.infoOf(macroNode, catalog.get(signature.name)?.signature ?? signature);
    }

    private infoOf(macroNode: SpinalNode<any>, signature: IMacroSignature): IMacroInfo {
        let blockCount = 0;
        try {
            blockCount = Number(JSON.parse(macroNode.info.signature?.get?.() ?? '{}').blockCount) || 0;
        } catch {
            blockCount = 0;
        }
        return {
            ...signature,
            ...(macroNode._server_id !== undefined ? { id: macroNode._server_id } : {}),
            staticId: macroNode.getId().get(),
            lastUpdate: Number(macroNode.info.lastUpdate?.get?.() ?? 0),
            blockCount,
        };
    }

    /**
     * A macro's config, read back from the graph: what createMacro / updateMacro take, with the
     * macros it calls under the names they have now.
     */
    public async getMacroConfig(macroNode: SpinalNode<any>): Promise<IMacroConfigJSON> {
        this.assertMacro(macroNode);
        const bodyNode = await currentMacroBody(macroNode);
        const workflow = bodyNode
            ? this.nodeManager.workflowToConfig(await this.blockManager.loadWorkflowDAG(bodyNode))
            : { blocks: [] };
        return {
            name: macroNode.getName().get(),
            description: String(macroNode.info.description?.get?.() ?? ''),
            ...(workflow.outputRef ? { outputRef: workflow.outputRef } : {}),
            blocks: workflow.blocks,
        };
    }

    // ─────────────────────────────────────────────────────
    //  WRITE
    // ─────────────────────────────────────────────────────

    /** What keeps this config from being created as a macro of the graph; [] when it can be. */
    public async validateNewMacro(graph: SpinalGraph<any>, config: IMacroConfigJSON): Promise<string[]> {
        const catalog = await loadMacroCatalog(graph);
        return this.errorsOf(config, catalog);
    }

    private errorsOf(config: IMacroConfigJSON, catalog: MacroCatalog, replaces?: string): string[] {
        const errors = this.factory.validateMacro(config, catalog, { replaces });
        const name = typeof config?.name === 'string' ? config.name.trim() : '';
        if (name && name !== replaces && catalog.has(name)) {
            errors.unshift(`macro: a macro named "${name}" already exists — a macro's name is what blocks call it by`);
        }
        return errors;
    }

    /**
     * Creates a macro in the graph. Throws a MacroConfigError when the config is refused (its
     * blocks, its inputs, its output, a name already taken).
     */
    public async createMacro(graph: SpinalGraph<any>, config: IMacroConfigJSON): Promise<SpinalNode<any>> {
        const catalog = await loadMacroCatalog(graph);
        const errors = this.errorsOf(config, catalog);
        if (errors.length > 0) throw new MacroConfigError(errors);

        const context = await getOrCreateMacroContext(graph);
        const macroId = SpinalGraphService.createNode({
            name: config.name,
            type: ANALYSIS_MACRO_NODE_TYPE,
            description: config.description ?? '',
            signature: '',
            lastUpdate: 0,
        });
        const macroNode = SpinalGraphService.getRealNode(macroId);
        if (!macroNode) throw new Error('Failed to create the macro node');
        try {
            await this.writeBody(macroNode, context, config, catalog);
            // Listed once it is whole: a library read meanwhile does not see a macro without blocks.
            await context.addChildInContext(macroNode, MACRO_CONTEXT_TO_MACRO_RELATION, SPINAL_RELATION_PTR_LST_TYPE, context);
        } catch (error) {
            markMacroDeleted(macroNode);
            throw error;
        }
        logMessage(`[AnalysisMacro] Macro "${config.name}" created`);
        return macroNode;
    }

    /**
     * Saves a macro again: its blocks, its description, and its name when the config gives
     * another (the blocks that call it keep its id, so they follow). Every block that calls it runs
     * the new blocks at its next run. Throws a MacroConfigError when the config is refused — the
     * calls the change breaks do not refuse it: checkMacroChange lists them before.
     */
    public async updateMacro(graph: SpinalGraph<any>, macroNode: SpinalNode<any>, config: IMacroConfigJSON): Promise<SpinalNode<any>> {
        this.assertMacro(macroNode);
        const previousName = macroNode.getName().get();
        const catalog = await loadMacroCatalog(graph);
        const errors = this.errorsOf(config, catalog, previousName);
        if (errors.length > 0) throw new MacroConfigError(errors);

        const context = await getOrCreateMacroContext(graph);
        await this.writeBody(macroNode, context, config, catalog, previousName);
        macroNode.info.name.set(config.name);
        if (macroNode.info.description) macroNode.info.description.set(config.description ?? '');
        else macroNode.info.add_attr('description', config.description ?? '');

        await this.refreshCallerSignatures(graph, macroNode);
        await this.touchCallers(graph, macroNode);
        logMessage(`[AnalysisMacro] Macro "${config.name}" updated${previousName !== config.name ? ` (was "${previousName}")` : ''}`);
        return macroNode;
    }

    /**
     * Writes again the signature of the macros that call the macro, directly or through others:
     * the type of their output and whether they write may come from it, and a block that calls
     * one of them is checked against that signature. Innermost first, each read from its blocks.
     */
    private async refreshCallerSignatures(graph: SpinalGraph<any>, macroNode: SpinalNode<any>): Promise<void> {
        try {
            const reaching = await this.macrosReaching(graph, macroNode);
            reaching.delete(macroNode.getId().get());
            let pending = (await getMacroNodes(graph)).filter((node) => reaching.has(node.getId().get()));
            // A caller is written once the callers it calls itself are: at most one pass per macro.
            for (let pass = 0; pass < 50 && pending.length > 0; pass++) {
                const waiting = new Set(pending.map((node) => node.getId().get()));
                const ready = pending.filter((node) => !readUsedMacroIds(node).some((id) => waiting.has(id) && id !== node.getId().get()));
                if (ready.length === 0) break;
                for (const node of ready) {
                    const config = await this.getMacroConfig(node);
                    const catalog = await loadMacroCatalog(graph);
                    const others: MacroCatalog = new Map([...catalog].filter(([name]) => name !== config.name));
                    const signature = this.factory.macroSignature(config, others);
                    node.info.signature.set(JSON.stringify({ ...signature, blockCount: allBlocks(config.blocks).length }));
                }
                pending = pending.filter((node) => !ready.includes(node));
            }
        } catch (error) {
            console.error('[AnalysisMacro] Could not refresh the signatures of the macros that call the macro', error);
        }
    }

    /**
     * Builds the macro's blocks in a new body, then makes it the macro's body and drops the old
     * one: a workflow loaded meanwhile reads a whole body, the old one or the new one. Writes the
     * macro's signature, the macros it calls and its revision.
     */
    private async writeBody(
        macroNode: SpinalNode<any>,
        context: SpinalNode<any>,
        config: IMacroConfigJSON,
        catalog: MacroCatalog,
        previousName?: string
    ): Promise<void> {
        // The macros it may call: the library without itself.
        const others: MacroCatalog = new Map([...catalog].filter(([name]) => name !== config.name && name !== previousName));
        const previousBodies = await macroNode.getChildren(MACRO_TO_BODY_RELATION);
        const revision = Math.max(Date.now(), Number(macroNode.info.lastUpdate?.get?.() ?? 0) + 1);

        const bodyId = SpinalGraphService.createNode({
            name: ANALYSIS_MACRO_BODY_NODE_NAME,
            type: ANALYSIS_MACRO_BODY_NODE_TYPE,
            revision,
        });
        const bodyNode = SpinalGraphService.getRealNode(bodyId);
        if (!bodyNode) throw new Error('Failed to create the macro body node');
        const usedIds = await this.factory.buildMacroBody(bodyNode, context, config, others);
        await macroNode.addChildInContext(bodyNode, MACRO_TO_BODY_RELATION, SPINAL_RELATION_PTR_LST_TYPE, context);
        for (const previous of previousBodies) {
            try {
                await previous.removeFromGraph();
            } catch (error) {
                console.error('[AnalysisMacro] Could not remove a previous body of the macro', error);
            }
        }

        const signature = this.factory.macroSignature(config, others);
        const stored = JSON.stringify({ ...signature, blockCount: allBlocks(config.blocks).length });
        if (macroNode.info.signature) macroNode.info.signature.set(stored);
        else macroNode.info.add_attr('signature', stored);
        if (!macroNode.info.usedMacros) macroNode.info.add_attr('usedMacros', '[]');
        writeUsedMacroIds(macroNode, usedIds);
        if (macroNode.info.lastUpdate) macroNode.info.lastUpdate.set(revision);
        else macroNode.info.add_attr('lastUpdate', revision);
    }

    /**
     * Deletes a macro. Refused (MacroInUseError) while blocks call it, unless `force`: the blocks
     * that call it then fail at their next run, saying the macro no longer exists.
     */
    public async deleteMacro(graph: SpinalGraph<any>, macroNode: SpinalNode<any>, options: { force?: boolean } = {}): Promise<void> {
        this.assertMacro(macroNode);
        const usage = await this.getMacroUsage(graph, macroNode);
        if (!options.force && usage.analyses.length + usage.macros.length > 0) {
            throw new MacroInUseError(macroNode.getName().get(), usage);
        }
        markMacroDeleted(macroNode);
        await this.touchCallers(graph, macroNode);
        await macroNode.removeFromGraph();
        logMessage(`[AnalysisMacro] Macro "${macroNode.getName().get()}" deleted`);
    }

    private assertMacro(macroNode: SpinalNode<any>): void {
        if (!isLiveMacroNode(macroNode)) throw new Error('Node is not a macro');
    }

    // ─────────────────────────────────────────────────────
    //  WHO CALLS A MACRO
    // ─────────────────────────────────────────────────────

    /** The analysis nodes of the graph, each with its context. */
    private async analysisNodes(graph: SpinalGraph<any>): Promise<{ analysisNode: SpinalNode<any>; contextNode: SpinalNode<any> }[]> {
        const found: { analysisNode: SpinalNode<any>; contextNode: SpinalNode<any> }[] = [];
        for (const contextNode of await this.nodeManager.getContexts(graph)) {
            for (const analysisNode of await this.nodeManager.getAnalysisNodesByContextNode(contextNode as any)) {
                found.push({ analysisNode, contextNode });
            }
        }
        return found;
    }

    /** The analyses and macros whose blocks call the macro directly. */
    public async getMacroUsage(graph: SpinalGraph<any>, macroNode: SpinalNode<any>): Promise<IMacroUsage> {
        const id = macroNode.getId().get();
        const usage: IMacroUsage = { analyses: [], macros: [] };
        for (const { analysisNode, contextNode } of await this.analysisNodes(graph)) {
            if (!readUsedMacroIds(analysisNode).includes(id)) continue;
            usage.analyses.push({
                ...(analysisNode._server_id !== undefined ? { analysisId: analysisNode._server_id } : {}),
                analysisName: analysisNode.getName().get(),
                ...(contextNode._server_id !== undefined ? { contextId: contextNode._server_id } : {}),
                contextName: contextNode.getName().get(),
                active: await this.isActive(analysisNode),
            });
        }
        for (const other of await getMacroNodes(graph)) {
            if (other === macroNode || !readUsedMacroIds(other).includes(id)) continue;
            usage.macros.push({ ...(other._server_id !== undefined ? { id: other._server_id } : {}), name: other.getName().get() });
        }
        return usage;
    }

    private async isActive(analysisNode: SpinalNode<any>): Promise<boolean> {
        try {
            return await this.nodeManager.isAnalysisActive(analysisNode);
        } catch {
            return false;
        }
    }

    /** The macro and the macros that end up calling it, through any number of macros: their ids. */
    private async macrosReaching(graph: SpinalGraph<any>, macroNode: SpinalNode<any>): Promise<Set<string>> {
        const nodes = await getMacroNodes(graph);
        const reaching = new Set<string>([macroNode.getId().get()]);
        let grew = true;
        while (grew) {
            grew = false;
            for (const node of nodes) {
                const id = node.getId().get();
                if (reaching.has(id)) continue;
                if (readUsedMacroIds(node).some((used) => reaching.has(used))) {
                    reaching.add(id);
                    grew = true;
                }
            }
        }
        return reaching;
    }

    /**
     * Tells the organ that the analyses that run the macro — directly or through other macros —
     * and are bound on a change of value have changed: it binds them again at its next sync, on
     * what their COV block gives now. The others read the macro again at each run anyway.
     */
    private async touchCallers(graph: SpinalGraph<any>, macroNode: SpinalNode<any>): Promise<void> {
        try {
            const reaching = await this.macrosReaching(graph, macroNode);
            for (const { analysisNode } of await this.analysisNodes(graph)) {
                if (!readUsedMacroIds(analysisNode).some((id) => reaching.has(id))) continue;
                const triggers = await this.nodeManager.getTriggerConfigs(analysisNode);
                if (triggers.some((trigger) => trigger.type === 'COV')) this.nodeManager.setLastUpdate(analysisNode);
            }
        } catch (error) {
            console.error('[AnalysisMacro] Could not tell the analyses that call the macro that it changed', error);
        }
    }

    /**
     * What saving `config` in place of the macro would do: whether it would be saved, and the
     * analyses and macros that call it that it would break — an input it now requires that they do
     * not wire, a link whose type no longer fits, a parameter it now requires… What a call gives
     * to an input or a parameter the macro no longer has is not a problem: nothing reads it.
     * Reads only.
     */
    public async checkMacroChange(graph: SpinalGraph<any>, macroNode: SpinalNode<any>, config: IMacroConfigJSON): Promise<IMacroChangeCheck> {
        this.assertMacro(macroNode);
        const currentName = macroNode.getName().get();
        const catalog = await loadMacroCatalog(graph);
        const usage = await this.getMacroUsage(graph, macroNode);
        const callers = usage.analyses.length + usage.macros.length;
        const errors = this.errorsOf(config, catalog, currentName);
        if (errors.length > 0) return { errors, broken: [], callers };

        const others: MacroCatalog = new Map([...catalog].filter(([name]) => name !== config.name && name !== currentName));
        const signature = this.factory.macroSignature(config, others);
        // The library once saved, the macro still under the name the stored calls give it.
        const changed: MacroCatalog = new Map(catalog);
        changed.set(currentName, { id: macroNode.getId().get(), signature: { ...signature, name: currentName } });

        const id = macroNode.getId().get();
        const broken: IMacroCallProblem[] = [];
        for (const { analysisNode, contextNode } of await this.analysisNodes(graph)) {
            if (!readUsedMacroIds(analysisNode).includes(id)) continue;
            let stored: IAnalysisConfigJSON;
            try {
                SpinalGraphService._addNode(analysisNode);
                stored = await this.nodeManager.getAnalyticDetails(analysisNode);
            } catch {
                continue; // an analysis that cannot be read is not this change's doing
            }
            const before = new Set(this.factory.validateConfig(stored, { macros: catalog }));
            const pruned = pruneCalls(stored, currentName, signature);
            const problems = this.factory.validateConfig(pruned, { macros: changed }).filter((error) => !before.has(error));
            if (problems.length === 0) continue;
            broken.push({
                ...(analysisNode._server_id !== undefined ? { analysisId: analysisNode._server_id } : {}),
                analysisName: analysisNode.getName().get(),
                contextName: contextNode.getName().get(),
                active: await this.isActive(analysisNode),
                problems,
            });
        }
        for (const other of await getMacroNodes(graph)) {
            if (other === macroNode || !readUsedMacroIds(other).includes(id)) continue;
            let stored: IMacroConfigJSON;
            try {
                stored = await this.getMacroConfig(other);
            } catch {
                continue;
            }
            const before = new Set(this.factory.validateMacro(stored, catalog, { replaces: stored.name }));
            const pruned = { ...stored, blocks: pruneBlocks(stored.blocks, currentName, signature) };
            const problems = this.factory.validateMacro(pruned, changed, { replaces: stored.name }).filter((error) => !before.has(error));
            if (problems.length > 0) broken.push({ macroName: stored.name, problems });
        }
        return { errors: [], signature, broken, callers };
    }
}

/**
 * The blocks, with the calls to the macro `name` left as a read would give them once the macro
 * has `signature`: without what they give to an input or a parameter it no longer has.
 */
function pruneBlocks(blocks: IBlockConfigJSON[], name: string, signature: IMacroSignature): IBlockConfigJSON[] {
    const inputs = new Set(signature.inputs.map((input) => input.name));
    const parameters = new Set(signature.parameters.map((parameter) => parameter.name));
    const keep = <T>(record: Record<string, T> | undefined, names: Set<string>): Record<string, T> | undefined => {
        if (!record || typeof record !== 'object') return record;
        const kept = Object.entries(record).filter(([key]) => names.has(key));
        return kept.length > 0 ? Object.fromEntries(kept) : undefined;
    };
    return (blocks ?? []).map((block) => {
        const copy: IBlockConfigJSON = { ...block };
        if (isMacroBlock(block.algorithmName) && typeof block.macro === 'string' && block.macro.trim() === name) {
            for (const [field, names] of [['macroInputs', inputs], ['parameters', parameters], ['parameterInputs', parameters]] as const) {
                const kept = keep(block[field] as Record<string, any> | undefined, names);
                if (kept === undefined) delete copy[field];
                else (copy as any)[field] = kept;
            }
        }
        for (const slot of ['subWorkflow', 'thenWorkflow', 'elseWorkflow'] as const) {
            const sub = block[slot];
            if (sub && Array.isArray(sub.blocks)) copy[slot] = { ...sub, blocks: pruneBlocks(sub.blocks, name, signature) };
        }
        return copy;
    });
}

function pruneCalls(config: IAnalysisConfigJSON, name: string, signature: IMacroSignature): IAnalysisConfigJSON {
    const copy: IAnalysisConfigJSON = { ...config };
    for (const workflow of ['worknodeResolver', 'inputWorkflow', 'executionWorkflow'] as const) {
        const given = config[workflow];
        if (given && Array.isArray(given.blocks)) copy[workflow] = { ...given, blocks: pruneBlocks(given.blocks, name, signature) };
    }
    return copy;
}
