/* eslint-disable @typescript-eslint/no-explicit-any */
import {
    SpinalGraphService,
    SpinalNode,
    SPINAL_RELATION_PTR_LST_TYPE,
} from 'spinal-env-viewer-graph-service';

import {
    WORKFLOW_BLOCK_NODE_TYPE,
    PARENT_TO_WORKFLOW_BLOCK_RELATION,
    FOREACH_TO_SUB_BLOCK_RELATION,
    ISubWorkflowSlot,
    ITERATION_SUB_WORKFLOW_SLOT,
    IF_THEN_SUB_WORKFLOW_SLOT,
    IF_ELSE_SUB_WORKFLOW_SLOT,
    isIterationBlock,
} from '../constants/analysisWorkflowBlock';

import { ILoadedMacro, IWorkflowBlock, IWorkflowDAG } from '../interfaces/IWorkflowBlock';
import { MACRO_INPUT_BLOCK_NAME, MACRO_PARAMETER_BLOCK_NAME } from '../constants/analysisMacro';
import { currentMacroBody, resolveMacroNode } from './macroLibrary';
import { inDeclaredOrder, macroInputOf, macroParameterOf } from './macroInterface';
import { allBlocks } from './covTarget';

/** A macro being loaded for one workflow: the macro, or why it could not be loaded. */
type MacroLoad = Promise<ILoadedMacro | string>;

/**
 * Service for creating, managing, and loading workflow blocks stored as SpinalNodes.
 *
 * Graph structure:
 * - Each block is a SpinalNode of type 'workflowBlockNode'
 * - Root blocks (no dependencies) are children of the workflow node
 * - Dependent blocks are children of their dependency blocks
 * - Block config is stored in the node's info: algorithmName, parameters (JSON),
 *   inputBlockIds (JSON ordered array), registerAs (optional)
 * - Container blocks (FOREACH / FILTER, IF) hold their sub-workflow blocks as children via
 *   dedicated relations — one per sub-workflow slot (see constants/analysisWorkflowBlock)
 */
export default class WorkflowBlockManagerService {
    // ─────────────────────────────────────────────────────
    //  CREATE BLOCKS
    // ─────────────────────────────────────────────────────

    /**
     * Creates a new block SpinalNode and adds it as a child of the given parent node.
     * The parent can be a workflow node (for root blocks) or another block (for dependent blocks).
     *
     * @param parentNode - The parent node (workflow node or dependency block)
     * @param contextNode - The analysis context node
     * @param algorithmName - Algorithm to execute (from the AlgorithmRegistry)
     * @param parameters - Static parameters for the algorithm
     * @param options - Optional: block name, registerAs, foreachOutputBlockId
     * @returns The created block SpinalNode
     */
    public async createBlock(
        parentNode: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        algorithmName: string,
        parameters: Record<string, unknown> = {},
        options?: {
            name?: string;
            registerAs?: string;
            foreachOutputBlockId?: string;
            foreachItemRef?: string;
        }
    ): Promise<SpinalNode<any>> {
        const blockNode = this.createOrphanBlock(algorithmName, parameters, options);

        await parentNode.addChildInContext(
            blockNode,
            PARENT_TO_WORKFLOW_BLOCK_RELATION,
            SPINAL_RELATION_PTR_LST_TYPE,
            contextNode
        );

        return blockNode;
    }

    /**
     * Creates a block SpinalNode without attaching it to any parent.
     * Use this when the block will be wired as a dependent later via addDependency(),
     * to avoid the double-parenting problem (block shouldn't be a child of both
     * the workflow node AND its source block).
     *
     * Root blocks (no dependencies) should use createBlock() instead.
     *
     * @returns The created block SpinalNode (not yet in the graph hierarchy)
     */
    public createOrphanBlock(
        algorithmName: string,
        parameters: Record<string, unknown> = {},
        options?: {
            name?: string;
            registerAs?: string;
            foreachOutputBlockId?: string;
            foreachItemRef?: string;
        }
    ): SpinalNode<any> {
        return this.instantiateBlock(algorithmName, parameters, options, 'block');
    }

    /**
     * Creates a sub-block inside a container block's sub-workflow slot (FOREACH / FILTER
     * iteration body, IF then / else branch). Sub-blocks form a mini-DAG under the container,
     * hanging off it through the slot's dedicated relation.
     */
    public async createSubBlock(
        containerBlock: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        slot: ISubWorkflowSlot,
        algorithmName: string,
        parameters: Record<string, unknown> = {},
        options?: {
            name?: string;
            registerAs?: string;
        }
    ): Promise<SpinalNode<any>> {
        const blockNode = this.instantiateBlock(algorithmName, parameters, options, 'sub-block');

        await containerBlock.addChildInContext(
            blockNode,
            slot.relation,
            SPINAL_RELATION_PTR_LST_TYPE,
            contextNode
        );

        return blockNode;
    }

    /** Creates a sub-block in a FOREACH / FILTER block's iteration body. */
    public createForeachSubBlock(
        foreachBlock: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        algorithmName: string,
        parameters: Record<string, unknown> = {},
        options?: { name?: string; registerAs?: string }
    ): Promise<SpinalNode<any>> {
        return this.createSubBlock(foreachBlock, contextNode, ITERATION_SUB_WORKFLOW_SLOT, algorithmName, parameters, options);
    }

    /** Creates a sub-block in an IF block's then or else branch. */
    public createIfSubBlock(
        ifBlock: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        algorithmName: string,
        parameters: Record<string, unknown> = {},
        branch: 'then' | 'else',
        options?: { name?: string; registerAs?: string }
    ): Promise<SpinalNode<any>> {
        const slot = branch === 'then' ? IF_THEN_SUB_WORKFLOW_SLOT : IF_ELSE_SUB_WORKFLOW_SLOT;
        return this.createSubBlock(ifBlock, contextNode, slot, algorithmName, parameters, options);
    }

    /** Builds a block SpinalNode from its config (attached to nothing yet). */
    private instantiateBlock(
        algorithmName: string,
        parameters: Record<string, unknown>,
        options: {
            name?: string;
            registerAs?: string;
            foreachOutputBlockId?: string;
            foreachItemRef?: string;
        } | undefined,
        kind: string
    ): SpinalNode<any> {
        const blockInfo: any = {
            name: options?.name ?? algorithmName,
            type: WORKFLOW_BLOCK_NODE_TYPE,
            algorithmName,
            parameters: JSON.stringify(parameters),
            inputBlockIds: JSON.stringify([]),
            orderBlockIds: JSON.stringify([]),
        };
        if (options?.registerAs) blockInfo.registerAs = options.registerAs;
        if (options?.foreachOutputBlockId) blockInfo.foreachOutputBlockId = options.foreachOutputBlockId;
        if (options?.foreachItemRef) blockInfo.foreachItemRef = options.foreachItemRef;

        const blockNodeId = SpinalGraphService.createNode(blockInfo);
        const blockNode = SpinalGraphService.getRealNode(blockNodeId);
        if (!blockNode) throw new Error(`Failed to create ${kind} node`);
        return blockNode;
    }

    // ─────────────────────────────────────────────────────
    //  DEPENDENCY EDGES
    // ─────────────────────────────────────────────────────

    /**
     * Adds a data-flow dependency: sourceBlock feeds into dependentBlock.
     * In graph terms, dependentBlock becomes a child of sourceBlock.
     *
     * Also updates the dependentBlock's inputBlockIds to include the sourceBlock
     * at the given slot index (appends if no slot specified).
     *
     * @param sourceBlock - The block producing the output
     * @param dependentBlock - The block consuming the output
     * @param contextNode - The analysis context node
     * @param slotIndex - Optional input slot position (0-based). Appends if omitted.
     */
    public async addDependency(
        sourceBlock: SpinalNode<any>,
        dependentBlock: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        slotIndex?: number
    ): Promise<void> {
        await this.addEdge(sourceBlock, dependentBlock, contextNode);

        // Update inputBlockIds on the dependent block
        const currentIds = this.getInputBlockIds(dependentBlock);
        const sourceId = sourceBlock.getId().get();

        if (slotIndex !== undefined && slotIndex >= 0) {
            // Pad with empty strings if needed, then insert at slot
            while (currentIds.length < slotIndex) {
                currentIds.push('');
            }
            currentIds.splice(slotIndex, 0, sourceId);
        } else {
            currentIds.push(sourceId);
        }

        dependentBlock.info.inputBlockIds.set(JSON.stringify(currentIds));
    }

    /**
     * Adds only the graph edge sourceBlock → dependentBlock, leaving inputBlockIds untouched.
     * Both blocks must belong to the same workflow scope: loadWorkflowDAG pulls every edge
     * target into the DAG it is loading, so an edge across scopes would leak a nested block
     * into an outer DAG.
     */
    public async addEdge(
        sourceBlock: SpinalNode<any>,
        dependentBlock: SpinalNode<any>,
        contextNode: SpinalNode<any>
    ): Promise<void> {
        try {
            await sourceBlock.addChildInContext(
                dependentBlock,
                PARENT_TO_WORKFLOW_BLOCK_RELATION,
                SPINAL_RELATION_PTR_LST_TYPE,
                contextNode
            );
        } catch (error) {
            // The same block wired to two inputs of another (two inputs of a macro fed by one
            // block): one edge is enough, inputBlockIds says which slots it feeds.
            if (!/Cannot add a child twice/.test(error instanceof Error ? error.message : String(error))) throw error;
        }
    }

    /**
     * Adds a data-flow dependency between FOREACH sub-blocks.
     * Same as addDependency but within the context of a FOREACH sub-workflow.
     */
    public async addSubBlockDependency(
        sourceSubBlock: SpinalNode<any>,
        dependentSubBlock: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        slotIndex?: number
    ): Promise<void> {
        // Uses the same relation for edges between sub-blocks
        await this.addDependency(sourceSubBlock, dependentSubBlock, contextNode, slotIndex);
    }

    // ─────────────────────────────────────────────────────
    //  UPDATE BLOCKS
    // ─────────────────────────────────────────────────────

    /**
     * Updates a block's configuration.
     */
    public updateBlock(
        blockNode: SpinalNode<any>,
        updates: {
            algorithmName?: string;
            parameters?: Record<string, unknown>;
            registerAs?: string;
            name?: string;
            foreachOutputBlockId?: string;
            foreachItemRef?: string;
            /** JSON-stringified IConcurrencyConfig for a FOREACH block (dispatch strategy). */
            foreachConcurrency?: string;
            ifThenOutputBlockId?: string;
            ifElseOutputBlockId?: string;
            [key: string]: unknown;
        }
    ): void {
        if (updates.algorithmName !== undefined) {
            blockNode.info.algorithmName.set(updates.algorithmName);
        }
        if (updates.name !== undefined) {
            blockNode.info.name.set(updates.name);
        }
        if (updates.parameters !== undefined) {
            blockNode.info.parameters.set(JSON.stringify(updates.parameters));
        }
        if (updates.registerAs !== undefined) {
            if (!blockNode.info.registerAs) {
                blockNode.info.add_attr('registerAs', updates.registerAs);
            } else {
                blockNode.info.registerAs.set(updates.registerAs);
            }
        }
        if (updates.foreachOutputBlockId !== undefined) {
            if (!blockNode.info.foreachOutputBlockId) {
                blockNode.info.add_attr('foreachOutputBlockId', updates.foreachOutputBlockId);
            } else {
                blockNode.info.foreachOutputBlockId.set(updates.foreachOutputBlockId);
            }
        }
        if (updates.foreachItemRef !== undefined) {
            if (!blockNode.info.foreachItemRef) {
                blockNode.info.add_attr('foreachItemRef', updates.foreachItemRef);
            } else {
                blockNode.info.foreachItemRef.set(updates.foreachItemRef);
            }
        }
        if (updates.foreachConcurrency !== undefined) {
            if (!blockNode.info.foreachConcurrency) {
                blockNode.info.add_attr('foreachConcurrency', updates.foreachConcurrency);
            } else {
                blockNode.info.foreachConcurrency.set(updates.foreachConcurrency);
            }
        }
        if (updates.ifThenOutputBlockId !== undefined) {
            if (!blockNode.info.ifThenOutputBlockId) {
                blockNode.info.add_attr('ifThenOutputBlockId', updates.ifThenOutputBlockId);
            } else {
                blockNode.info.ifThenOutputBlockId.set(updates.ifThenOutputBlockId);
            }
        }
        if (updates.ifElseOutputBlockId !== undefined) {
            if (!blockNode.info.ifElseOutputBlockId) {
                blockNode.info.add_attr('ifElseOutputBlockId', updates.ifElseOutputBlockId);
            } else {
                blockNode.info.ifElseOutputBlockId.set(updates.ifElseOutputBlockId);
            }
        }
    }

    // ─────────────────────────────────────────────────────
    //  LOAD DAG FROM GRAPH
    // ─────────────────────────────────────────────────────

    /**
     * Loads the full workflow DAG from the graph, starting from a workflow node.
     * Recursively traverses block relationships to build the in-memory DAG.
     *
     * @param workflowNode - The workflow SpinalNode (input, execution, or worknode resolver)
     * @returns The in-memory DAG representation
     */
    public async loadWorkflowDAG(
        workflowNode: SpinalNode<any>
    ): Promise<IWorkflowDAG> {
        const dag = await this.loadOwnBlocks(workflowNode);
        // The macros its MACRO blocks call, as they are now — each read once for this load.
        await this.attachMacros(dag.blocks, workflowNode, new Map(), []);
        return dag;
    }

    /** The blocks of a workflow node, without the macros its MACRO blocks call. */
    private async loadOwnBlocks(workflowNode: SpinalNode<any>): Promise<IWorkflowDAG> {
        const visited = new Map<string, IWorkflowBlock>();
        await this.collectBlocks(workflowNode, visited);
        const dag: IWorkflowDAG = { blocks: [...visited.values()] };
        // The explicit output of a worknode resolver (IWorkflowConfigJSON.outputRef) or of a macro's body.
        const outputBlockId = workflowNode.info.outputBlockId?.get?.();
        if (typeof outputBlockId === 'string' && outputBlockId) dag.outputBlockId = outputBlockId;
        return dag;
    }

    // ─────────────────────────────────────────────────────
    //  MACROS
    // ─────────────────────────────────────────────────────

    /**
     * Gives each MACRO block among `blocks` (those inside FOREACH / FILTER / IF included) the macro
     * it calls, loaded from the graph: its blocks, with the macros they call in turn. A macro that
     * cannot be loaded — deleted, or calling itself — leaves the reason on the block (`error`): the
     * run of that block then fails with it, and the rest of the workflow runs.
     *
     * @param hint - where the macros are looked for: the workflow that calls them (see resolveMacroNode)
     * @param memo - the macros already read for this load, by id
     * @param stack - the macros being read, outermost first: one that comes again is a cycle
     */
    private async attachMacros(
        blocks: IWorkflowBlock[],
        hint: SpinalNode<any>,
        memo: Map<string, MacroLoad>,
        stack: { id: string; name: string }[]
    ): Promise<void> {
        for (const block of allBlocks(blocks)) {
            if (!block.macro) continue;
            const loaded = await this.loadMacro(block.macro.id, block.macro.name, hint, memo, stack);
            if (typeof loaded === 'string') {
                block.macro.error = loaded;
            } else {
                block.macro.definition = loaded;
                block.macro.name = loaded.name;
            }
        }
    }

    private loadMacro(
        id: string,
        name: string,
        hint: SpinalNode<any>,
        memo: Map<string, MacroLoad>,
        stack: { id: string; name: string }[]
    ): MacroLoad {
        if (stack.some((entry) => entry.id === id)) {
            const path = [...stack.map((entry) => entry.name), name].map((step) => `"${step}"`).join(' → ');
            return Promise.resolve(`the macros call each other in a cycle (${path})`);
        }
        let loading = memo.get(id);
        if (!loading) {
            loading = this.readMacro(id, name, hint, memo, stack);
            memo.set(id, loading);
        }
        return loading;
    }

    private async readMacro(
        id: string,
        name: string,
        hint: SpinalNode<any>,
        memo: Map<string, MacroLoad>,
        stack: { id: string; name: string }[]
    ): Promise<ILoadedMacro | string> {
        try {
            const macroNode = await resolveMacroNode(id, hint);
            if (!macroNode) return `the macro "${name}" no longer exists`;
            const bodyNode = await currentMacroBody(macroNode);
            if (!bodyNode) return `the macro "${macroNode.getName().get()}" has no blocks`;
            const body = await this.loadOwnBlocks(bodyNode);
            if (!body.outputBlockId || !body.blocks.some((block) => block.id === body.outputBlockId)) {
                return `the macro "${macroNode.getName().get()}" has no output block`;
            }
            const current = macroNode.getName().get();
            await this.attachMacros(body.blocks, bodyNode, memo, [...stack, { id, name: current }]);
            return {
                id,
                name: current,
                revision: Number(macroNode.info.lastUpdate?.get?.() ?? 0),
                blocks: body.blocks,
                outputBlockId: body.outputBlockId,
                inputs: inDeclaredOrder(
                    body.blocks.filter((block) => block.algorithmName === MACRO_INPUT_BLOCK_NAME).map((block) => macroInputOf(block.parameters))
                ).map((input) => ({ name: input.name, required: input.required })),
                parameters: inDeclaredOrder(
                    body.blocks.filter((block) => block.algorithmName === MACRO_PARAMETER_BLOCK_NAME).map((block) => macroParameterOf(block.parameters))
                ),
            };
        } catch (error) {
            return `the macro "${name}" could not be read: ${error instanceof Error ? error.message : String(error)}`;
        }
    }

    /**
     * Sets, on a MACRO block's node, the macro it calls — by the macro node's id, so a macro that
     * is renamed is still the one called — and the macro input each wired input feeds.
     */
    public setMacroCall(blockNode: SpinalNode<any>, call: { id: string; name: string; inputNames: string[] }): void {
        const set = (field: string, value: string) => {
            if (blockNode.info[field]) blockNode.info[field].set(value);
            else blockNode.info.add_attr(field, value);
        };
        set('macroId', call.id);
        set('macroName', call.name);
        set('macroInputNames', JSON.stringify(call.inputNames));
    }

    /**
     * Sets, on a workflow node (the worknode resolver), the block whose output is the workflow's
     * output — IWorkflowConfigJSON.outputRef, stored as `outputBlockId`.
     */
    public setWorkflowOutputBlockId(workflowNode: SpinalNode<any>, blockId: string): void {
        if (!workflowNode.info.outputBlockId) {
            workflowNode.info.add_attr('outputBlockId', blockId);
        } else {
            workflowNode.info.outputBlockId.set(blockId);
        }
    }

    /**
     * Recursively collects all blocks reachable from a parent node.
     * Handles deduplication (a block with multiple parents is only processed once).
     */
    private async collectBlocks(
        parentNode: SpinalNode<any>,
        visited: Map<string, IWorkflowBlock>
    ): Promise<void> {
        const children = await parentNode.getChildren(
            PARENT_TO_WORKFLOW_BLOCK_RELATION
        );

        for (const childNode of children) {
            const childId = childNode.getId().get();
            if (visited.has(childId)) continue;

            const block = this.blockNodeToMemory(childNode);
            visited.set(childId, block);
            await this.attachSubWorkflows(block, childNode);

            // Recurse to find downstream dependent blocks
            await this.collectBlocks(childNode, visited);
        }
    }

    /**
     * Loads a container block's sub-workflows onto its in-memory block: the iteration body
     * of a FOREACH / FILTER, or the then / else branches of an IF. A no-op for other blocks.
     */
    private async attachSubWorkflows(
        block: IWorkflowBlock,
        blockNode: SpinalNode<any>
    ): Promise<void> {
        if (isIterationBlock(block.algorithmName)) {
            const sub = await this.loadSubWorkflow(blockNode, ITERATION_SUB_WORKFLOW_SLOT);
            if (!sub) {
                throw new Error(
                    `${block.algorithmName} block "${block.name}" has no sub-workflow blocks`
                );
            }
            block.subWorkflow = sub;
        }
        if (block.algorithmName === 'IF') {
            block.thenWorkflow = await this.loadSubWorkflow(blockNode, IF_THEN_SUB_WORKFLOW_SLOT);
            block.elseWorkflow = await this.loadSubWorkflow(blockNode, IF_ELSE_SUB_WORKFLOW_SLOT);
        }
    }

    /**
     * Loads one sub-workflow slot of a container block: its root sub-blocks (via the slot's
     * relation), everything reachable from them, and the designated output block. Returns
     * undefined when the slot holds no sub-blocks (an IF branch that was not defined).
     */
    private async loadSubWorkflow(
        containerNode: SpinalNode<any>,
        slot: ISubWorkflowSlot
    ): Promise<{ blocks: IWorkflowBlock[]; outputBlockId: string } | undefined> {
        const subRoots = await containerNode.getChildren(slot.relation);
        if (subRoots.length === 0) return undefined;

        const subVisited = new Map<string, IWorkflowBlock>();
        for (const subRoot of subRoots) {
            const subId = subRoot.getId().get();
            if (subVisited.has(subId)) continue;

            const block = this.blockNodeToMemory(subRoot);
            subVisited.set(subId, block);
            await this.attachSubWorkflows(block, subRoot);

            // Sub-block dependents use the normal block relation
            await this.collectBlocks(subRoot, subVisited);
        }

        const outputBlockId: string = containerNode.info[slot.outputField]
            ? containerNode.info[slot.outputField].get()
            : '';
        if (!outputBlockId) {
            throw new Error(
                `${containerNode.info.algorithmName?.get() ?? 'Container'} block ` +
                `"${containerNode.getName().get()}" is missing ${slot.outputField}`
            );
        }

        return { blocks: [...subVisited.values()], outputBlockId };
    }

    /**
     * Converts a block SpinalNode to its in-memory IWorkflowBlock representation.
     */
    private blockNodeToMemory(blockNode: SpinalNode<any>): IWorkflowBlock {
        const id = blockNode.getId().get();
        const name: string = blockNode.getName().get() ?? id;
        const algorithmName: string =
            blockNode.info.algorithmName?.get() ?? '';

        let parameters: Record<string, unknown> = {};
        try {
            const paramStr = blockNode.info.parameters?.get();
            if (paramStr) parameters = JSON.parse(paramStr);
        } catch {
            /* invalid JSON — use empty params */
        }

        const inputBlockIds = this.getInputBlockIds(blockNode);
        const orderBlockIds = this.getOrderBlockIds(blockNode);

        const registerAs = blockNode.info.registerAs
            ? blockNode.info.registerAs.get()
            : undefined;

        const block: IWorkflowBlock = {
            id,
            name,
            algorithmName,
            parameters,
            inputBlockIds,
            orderBlockIds,
        };

        if (registerAs) {
            block.registerAs = registerAs;
        }

        const parameterBlockIds = this.getParameterBlockIds(blockNode);
        if (Object.keys(parameterBlockIds).length > 0) {
            block.parameterBlockIds = parameterBlockIds;
        }

        if (blockNode.info.foreachItemRef) {
            block.foreachItemRef = blockNode.info.foreachItemRef.get();
        }

        if (blockNode.info.foreachConcurrency) {
            try {
                block.foreachConcurrency = JSON.parse(blockNode.info.foreachConcurrency.get());
            } catch {
                /* invalid JSON — leave undefined (executor falls back to SEQUENTIAL) */
            }
        }

        // A MACRO block: the macro it calls (loaded by attachMacros) and how its inputs are wired.
        const macroId = blockNode.info.macroId?.get?.();
        if (typeof macroId === 'string' && macroId) {
            let inputNames: string[] = [];
            try {
                const parsed = JSON.parse(blockNode.info.macroInputNames?.get?.() ?? '[]');
                if (Array.isArray(parsed)) inputNames = parsed.map((entry) => String(entry));
            } catch {
                /* invalid JSON — no input is bound */
            }
            block.macro = { id: macroId, name: String(blockNode.info.macroName?.get?.() ?? ''), inputNames };
        }

        return block;
    }

    // ─────────────────────────────────────────────────────
    //  HELPERS
    // ─────────────────────────────────────────────────────

    /**
     * Reads the ordered inputBlockIds from a block node's info.
     */
    private getInputBlockIds(blockNode: SpinalNode<any>): string[] {
        try {
            const raw = blockNode.info.inputBlockIds?.get();
            if (!raw) return [];
            return JSON.parse(raw);
        } catch {
            return [];
        }
    }

    /**
     * Reads the order-only block IDs from a block node's info.
     * Returns [] for blocks created before this field existed.
     */
    private getOrderBlockIds(blockNode: SpinalNode<any>): string[] {
        try {
            const raw = blockNode.info.orderBlockIds?.get();
            if (!raw) return [];
            return JSON.parse(raw);
        } catch {
            return [];
        }
    }

    /**
     * Reads the blocks that give a block's parameters (parameter name → block ID) from its info.
     * Returns {} for a block that has none, or was created before this field existed.
     */
    private getParameterBlockIds(blockNode: SpinalNode<any>): Record<string, string> {
        try {
            const raw = blockNode.info.parameterBlockIds?.get();
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    }

    /**
     * Sets the blocks that give a block's parameters (parameter name → block ID). Like the
     * order-only dependencies, no graph edge is drawn: the block runs after them and reads their
     * outputs from the run's context.
     */
    public setParameterBlockIds(blockNode: SpinalNode<any>, ids: Record<string, string>): void {
        const json = JSON.stringify(ids);
        if (!blockNode.info.parameterBlockIds) {
            blockNode.info.add_attr('parameterBlockIds', json);
        } else {
            blockNode.info.parameterBlockIds.set(json);
        }
    }

    /**
     * Sets the order-only block IDs on a block node (order-only dependencies that
     * gate execution but pass no data). Adds the info attribute if missing, so it
     * also works on blocks created before this field existed.
     */
    public setOrderBlockIds(blockNode: SpinalNode<any>, ids: string[]): void {
        if (!blockNode.info.orderBlockIds) {
            blockNode.info.add_attr('orderBlockIds', JSON.stringify(ids));
        } else {
            blockNode.info.orderBlockIds.set(JSON.stringify(ids));
        }
    }

    /**
     * Gets all block nodes that are direct children of a workflow node.
     */
    public async getWorkflowBlocks(
        workflowNode: SpinalNode<any>
    ): Promise<SpinalNode<any>[]> {
        return workflowNode.getChildren(PARENT_TO_WORKFLOW_BLOCK_RELATION);
    }

    /**
     * Gets the sub-blocks of a FOREACH block.
     */
    public async getForeachSubBlocks(
        foreachBlock: SpinalNode<any>
    ): Promise<SpinalNode<any>[]> {
        return foreachBlock.getChildren(FOREACH_TO_SUB_BLOCK_RELATION);
    }
}
