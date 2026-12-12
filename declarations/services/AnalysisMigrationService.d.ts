import { SpinalGraph, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import { MacroCatalog } from './macroLibrary';
import { AlgorithmRegistry } from '../algorithms/definitions/core';
import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { RegisterFixKind } from './registerMigration';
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
export declare const RENAMED_ALGORITHMS: Readonly<Record<string, string>>;
export type MigrationFixKind = 'renameAlgorithm' | 'renameParameter' | 'removeParameter' | 'unbindParameter' | 'inputToAfter' | 'removeInput' | 'resolverOutputRef' | 'removeOutputRef' | 'triggerNumber' | RegisterFixKind;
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
export default class AnalysisMigrationService {
    private readonly nodeManager;
    private readonly registry;
    private readonly factory;
    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry);
    /**
     * Checks a config as a save would, and proposes the fixes for what it refuses. Pure: reads
     * nothing, writes nothing. `config` is not changed.
     */
    checkConfig(config: IAnalysisConfigJSON, options?: MigrationCheckOptions): IMigrationCheck;
    /**
     * Fixes the blocks of a workflow, then of the sub-workflows of its containers. The scope is
     * the one validateConfig checks a block in: the workflow's own blocks and iteration items,
     * and those of the workflows that enclose it.
     */
    private fixWorkflow;
    /**
     * A parameter the block does not declare: renamed when only its case differs from one it
     * declares and does not have (the block will read it), removed otherwise (the block never
     * read it). A parameter given by a block that the block does not declare: unbound, the block
     * still waiting for its source (after).
     */
    private fixParameters;
    /**
     * The inputs a save refuses and a fix can take away without breaking the others' positions —
     * the last ones:
     * - inputs past the ones the block declares (unless its last takes several): it never read them;
     * - an optional last input fed a type it does not take: the block may have ignored it (as
     *   CURL_REQUEST does a node), or not: "check".
     * Each one taken away stays a dependency (after), so the block runs when it ran. A required
     * input of the wrong type is left to a person.
     */
    private fixInputs;
    /**
     * A resolver with several last blocks and no outputRef: the runs took the work nodes from the
     * last of them in the order the stored definition lists its blocks (the order the graph holds
     * them, which getAnalyticDetails keeps) — that one becomes the outputRef.
     */
    private fixResolverOutput;
    /** A trigger's number written as text ("30000"): written as the number. */
    private fixTriggers;
    /** The type a ref gives, as validateConfig sees it. */
    private typeOfRef;
    /** Adds `ref` to the block's order-only dependencies, unless it is already there ('$node' is always there). */
    private addAfter;
    /** Checks one stored analytic: its definition, read as GET /analytics/:id gives it. */
    checkStoredAnalytic(analysisNode: SpinalNode<any>, options?: MigrationCheckOptions & {
        contextNode?: SpinalNode<any>;
    }): Promise<IStoredAnalyticCheck>;
    /**
     * Checks every analytic of the graph's analysis contexts (or of the contexts given). The
     * analytics refused are listed first: unreadable, manual, fixable, then the ones that pass.
     */
    checkStoredAnalytics(graph: SpinalGraph<any> | undefined, options?: MigrationCheckOptions & {
        contexts?: SpinalNode<any>[];
    }): Promise<IMigrationReport>;
}
/** A report over checked analytics: the refused ones first, counted by verdict. */
export declare function buildReport(analytics: IStoredAnalyticCheck[]): IMigrationReport;
