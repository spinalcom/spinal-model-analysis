import type { IAnalysisConfigJSON, IBlockConfigJSON, ITriggerConfigJSON } from './IAnalysisConfigJSON';

/**
 * The versions an analysis keeps of itself (AnalysisVersionService): its definition at each save,
 * so two saves can be compared and an earlier one put back.
 */

/**
 * How a version came to be: the analysis was created, updated, put back as an earlier version —
 * or `baseline`: what was there before the first save that was tracked (an analysis saved before
 * 3.13.0, or whose history was emptied).
 */
export type AnalysisVersionOrigin = 'create' | 'update' | 'restore' | 'baseline';

/** The node an analysis was anchored on, at a version. */
export interface AnalysisVersionAnchor {
    /** The node's id (its info id): what a restore looks the node up by first. */
    nodeId: string;
    /** Its server id, when it had one: what the API loads it by. */
    serverId?: number;
    name: string;
}

/** How much changed from one version to the next. */
export interface VersionChangeCounts {
    settings: number;
    triggers: number;
    blocksAdded: number;
    blocksRemoved: number;
    blocksChanged: number;
    blocksRenamed: number;
}

/** What a list of versions shows of each: small, read without loading any definition. */
export interface AnalysisVersionSummary {
    id: string;
    /** 1, 2, 3… per analysis, in the order they were saved; never used twice. */
    number: number;
    savedAt: number;
    origin: AnalysisVersionOrigin;
    /** A restore: the version that was put back. */
    restoredFrom?: { id: string; number: number };
    /** Who saved, and a word about it — what the caller of the save said, if anything. */
    author?: string;
    comment?: string;
    /** The analysis's revision (its lastUpdate) once saved. */
    revision: number;
    /** The analysis module's version that saved it. */
    moduleVersion: string;
    analysisName: string;
    anchor?: AnalysisVersionAnchor;
    /** What changed from the version before it; absent on the first one kept. */
    changes?: VersionChangeCounts;
    /** Characters of its definition, as JSON. */
    size: number;
    /** A client attached its layout to it (see AnalysisVersion.layout). */
    hasLayout: boolean;
}

/** A version in full. */
export interface AnalysisVersion extends AnalysisVersionSummary {
    /**
     * The analysis's definition, as getAnalyticDetails gives one — without its status (Active /
     * Inactive is not part of a version) nor its analysisId. `anchorNodeId` is the anchor's server
     * id, when it has one.
     */
    config: IAnalysisConfigJSON;
    /**
     * A text the client attached to the version, kept as it is: the builder puts its canvas layout
     * there (the blocks' places, the notes), so a restore brings it back too.
     */
    layout?: string;
}

/** The versions an analysis keeps, newest first. */
export interface AnalysisVersionListing {
    /** The analysis node's id. */
    analysisId: string;
    /** Its current revision. */
    revision: number;
    /** How many versions it keeps at most. */
    max: number;
    /** `current`: the newest version, when the analysis was not saved since (same revision). */
    versions: Array<AnalysisVersionSummary & { current: boolean }>;
}

// ─────────────────────────────────────────────────────
//  DIFF
// ─────────────────────────────────────────────────────

/** A setting of the analysis that differs: its name, description, anchor, error policy, … */
export interface SettingChange {
    /** The config's field ("analysisName", "concurrency", "worknodeResolver.outputRef", "anchor", …). */
    field: string;
    before?: unknown;
    after?: unknown;
}

export interface TriggerChange {
    kind: 'added' | 'removed' | 'changed';
    id?: string;
    before?: ITriggerConfigJSON;
    after?: ITriggerConfigJSON;
}

/** A field of a block that differs ("inputs", "parameters.threshold", "outputRef", …). */
export interface BlockFieldChange {
    field: string;
    before?: unknown;
    after?: unknown;
}

export interface BlockChange {
    kind: 'added' | 'removed' | 'changed' | 'renamed';
    /**
     * Where the block is: the workflow ("worknodeResolver", "inputWorkflow", "executionWorkflow"),
     * then each FOREACH / FILTER / IF it is in, outermost first — an IF followed by "then" or "else".
     */
    path: string[];
    /** Its ref — the one it has now; for a removed block, the one it had. */
    ref: string;
    /** A renamed block: the ref it had. */
    previousRef?: string;
    algorithmName: string;
    /** A changed block — or a renamed one that also changed: what differs. */
    fields?: BlockFieldChange[];
    /** An added or removed block: the block, without the blocks of its sub-workflows (listed on their own). */
    block?: IBlockConfigJSON;
}

/** What changed between two definitions of an analysis. */
export interface AnalysisVersionDiff {
    identical: boolean;
    counts: VersionChangeCounts;
    settings: SettingChange[];
    triggers: TriggerChange[];
    /** In the order of the config: the resolver's blocks, then the execution workflow's. */
    blocks: BlockChange[];
}

/** One side of a comparison: a version, or the analysis as it is stored now. */
export type AnalysisVersionRef = AnalysisVersionSummary | { current: true };

/** A comparison of two versions of an analysis (AnalysisVersionService.diffVersions). */
export interface AnalysisVersionComparison extends AnalysisVersionDiff {
    from: AnalysisVersionRef;
    to: AnalysisVersionRef;
}
