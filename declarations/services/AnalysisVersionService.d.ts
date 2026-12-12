import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { AnalysisVersion, AnalysisVersionComparison, AnalysisVersionListing, AnalysisVersionOrigin, AnalysisVersionSummary } from '../interfaces/IAnalysisVersion';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import type AnalysisFactoryService from './AnalysisFactoryService';
/**
 * The versions an analysis keeps of itself: its definition right after each save — its creation,
 * each update, each restore — so two saves can be compared (versionDiff) and an earlier one put
 * back. An analysis saved before 3.13.0 gets, at its first tracked update, a `baseline` version:
 * what was there before.
 *
 * What a version is: what getAnalyticDetails gives, without the status (Active / Inactive is
 * switched while the analysis lives; it is not part of its definition and a restore never changes
 * it), the analysisId, nor the anchor's id — the anchor is kept beside it, by node id, server id
 * and name. A client may attach a text of its own to a version (`layout`): the builder puts its
 * canvas layout there, so a restore brings the blocks' places and the notes back.
 *
 * Storage, like the execution reports (AnalysisReportService) and for the same reason — the hub
 * keeps every model it is sent: under the analysis node (relation
 * ANALYSIS_NODE_TO_VERSIONS_RELATION, not in its context, kept by an update), a fixed set of at
 * most MAX_VERSIONS_KEPT slots, each a small summary and, behind pointers loaded on demand, the
 * definition and the layout. Beyond, the oldest version's slot is overwritten.
 *
 * Not versions: a patch (patchAnalysis — a rename, a setting, the status). It shows in the next
 * save's version, and `diffVersions(…, 'current')` compares with the analysis as it is now.
 */
/** What recordVersion is told about the save. */
export interface RecordVersionOptions {
    origin: AnalysisVersionOrigin;
    author?: string;
    comment?: string;
    restoredFrom?: {
        id: string;
        number: number;
    };
    /** The client's text to keep with the version. */
    layout?: string;
}
/** What a restore is told. */
export interface RestoreVersionOptions {
    author?: string;
    comment?: string;
    /**
     * Loads the anchor node of the version by its server id, when this process does not hold it —
     * the api-server gives its own loader. Without one, a node the process never loaded cannot be
     * found.
     */
    resolveAnchor?: (serverId: number) => Promise<SpinalNode<any> | undefined>;
}
export default class AnalysisVersionService {
    private readonly nodeManager;
    /** Applies a restore (updateFromJSON); without one, versions are kept and read but none can be restored. */
    private readonly factory?;
    constructor(nodeManager: AnalyticNodeManagerService, 
    /** Applies a restore (updateFromJSON); without one, versions are kept and read but none can be restored. */
    factory?: AnalysisFactoryService | undefined);
    /**
     * Keeps the analysis as it is now as a new version. Never throws: a save must not fail because
     * its history could not be kept — it is logged. Returns the version's summary, or undefined
     * when none was added: the definition is the same as the newest version's (a layout given is
     * then attached to that one), or it could not be kept.
     */
    recordVersion(analysisNode: SpinalNode<any>, options: RecordVersionOptions): Promise<AnalysisVersionSummary | undefined>;
    /** Whether the analysis keeps at least one version. Never throws (false when it cannot be read). */
    hasVersions(analysisNode: SpinalNode<any>): Promise<boolean>;
    /**
     * Sets a comment, an author or the client's layout on a version, in place. `versionId` may be
     * "latest". Returns the version's summary, or undefined when the analysis keeps no such version.
     */
    annotateVersion(analysisNode: SpinalNode<any>, versionId: string, annotation: {
        comment?: string;
        author?: string;
        layout?: string;
    }): Promise<AnalysisVersionSummary | undefined>;
    /**
     * Puts the analysis back as a version defined it, through the factory's updateFromJSON — its
     * status stays as it is now, its reports and its versions are kept — and keeps that as a new
     * version (origin `restore`), so a restore can itself be undone. The restored version's layout
     * goes to the new one.
     *
     * Throws, the analysis untouched, when: the analysis keeps no such version; today's checks
     * refuse that definition (the errors are in the message); its anchor node cannot be found any
     * more. `version` is undefined when the analysis already was as that version (nothing to add).
     */
    restoreVersion(analysisNode: SpinalNode<any>, versionId: string, options?: RestoreVersionOptions): Promise<{
        restored: AnalysisVersionSummary;
        version: AnalysisVersionSummary | undefined;
        details: IAnalysisConfigJSON;
    }>;
    /** Empties the analysis's versions (the slots and the numbering stay). Returns how many there were. */
    clearVersions(analysisNode: SpinalNode<any>): Promise<number>;
    /** The versions the analysis keeps, newest first — their summaries; no definition is loaded. */
    listVersions(analysisNode: SpinalNode<any>): Promise<AnalysisVersionListing>;
    /** A version in full, or undefined when the analysis does not keep it (any more). `versionId` may be "latest". */
    getVersion(analysisNode: SpinalNode<any>, versionId: string): Promise<(AnalysisVersion & {
        current: boolean;
    }) | undefined>;
    /**
     * What changed from one version to another. Each is a version id, "latest", or "current": the
     * analysis as it is stored now — so "what changed since version 3" also tells a patch made
     * since. Undefined when the analysis keeps no such version.
     */
    diffVersions(analysisNode: SpinalNode<any>, fromId: string, toId: string): Promise<AnalysisVersionComparison | undefined>;
    /** One side of a comparison: a stored version, or the analysis as it is now. */
    private readSide;
    /** The node the analysis is anchored on now, if any. */
    private readAnchor;
    private currentAnchorNode;
    /**
     * The anchor node of a version: the analysis's current one when it is the same, else a node
     * this process holds, else what `resolveAnchor` loads by its server id. Throws when the version
     * had an anchor and it cannot be found.
     */
    private findAnchorNode;
    /** The model holding the analysis's version slots — made with its node when `create`. */
    private getVersionsElement;
}
/** A definition as a version keeps it: without what is not part of it (see the class's header). */
export declare function versionConfigOf(details: IAnalysisConfigJSON): IAnalysisConfigJSON;
