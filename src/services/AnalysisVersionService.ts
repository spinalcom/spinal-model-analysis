/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import {
    SpinalGraphService,
    SpinalNode,
    SpinalNodePointer,
    SPINAL_RELATION_PTR_LST_TYPE,
} from 'spinal-env-viewer-graph-service';
import { Lst, Model, Str } from 'spinal-core-connectorjs_type';
import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import {
    AnalysisVersion,
    AnalysisVersionAnchor,
    AnalysisVersionComparison,
    AnalysisVersionListing,
    AnalysisVersionOrigin,
    AnalysisVersionRef,
    AnalysisVersionSummary,
} from '../interfaces/IAnalysisVersion';
import {
    ANALYSIS_NODE_TO_VERSIONS_RELATION,
    MAX_VERSIONS_KEPT,
    MAX_VERSION_LAYOUT_CHARS,
    VERSIONS_NODE_NAME,
    VERSIONS_NODE_TYPE,
} from '../constants/analysisVersions';
import { ANCHOR_NODE_TO_LINKED_NODE_RELATION } from '../constants/analysisAnchor';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import type AnalysisFactoryService from './AnalysisFactoryService';
import { countChanges, diffAnalysisConfigs, isSameValue } from './versionDiff';
import { withKeyLock } from './concurrency';
import { VERSION } from '../version';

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
    restoredFrom?: { id: string; number: number };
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

/** A version as it is stored: its summary and what is behind its slot's pointers. */
interface StoredVersion {
    slot: any;
    summary: AnalysisVersionSummary;
}

const lockKey = (analysisNode: SpinalNode<any>) => `analysis-versions:${analysisNode.getId().get()}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default class AnalysisVersionService {
    constructor(
        private readonly nodeManager: AnalyticNodeManagerService,
        /** Applies a restore (updateFromJSON); without one, versions are kept and read but none can be restored. */
        private readonly factory?: AnalysisFactoryService
    ) {}

    // ─────────────────────────────────────────────────────
    //  WRITE
    // ─────────────────────────────────────────────────────

    /**
     * Keeps the analysis as it is now as a new version. Never throws: a save must not fail because
     * its history could not be kept — it is logged. Returns the version's summary, or undefined
     * when none was added: the definition is the same as the newest version's (a layout given is
     * then attached to that one), or it could not be kept.
     */
    public async recordVersion(
        analysisNode: SpinalNode<any>,
        options: RecordVersionOptions
    ): Promise<AnalysisVersionSummary | undefined> {
        try {
            checkLayout(options.layout);
            const config = versionConfigOf(await this.nodeManager.getAnalyticDetails(analysisNode));
            const anchor = await this.readAnchor(analysisNode);
            return await withKeyLock(lockKey(analysisNode), async () => {
                const element = await this.getVersionsElement(analysisNode, true);
                const stored = storedVersions(element);
                const newest = stored[0];
                const newestConfig = newest ? await readConfig(newest.slot) : undefined;
                if (newest && newestConfig && isSameValue(newestConfig, config) && sameAnchor(newest.summary.anchor, anchor)) {
                    if (options.layout !== undefined) {
                        await writePointer(newest.slot, 'layout', options.layout);
                        newest.slot.summary.set(JSON.stringify({ ...newest.summary, hasLayout: options.layout !== '' }));
                    }
                    return undefined;
                }

                const number = Number(element.counter?.get?.() ?? 0) + 1;
                if (element.counter) element.counter.set(number);
                else element.add_attr('counter', number);
                const savedAt = Date.now();
                const configJson = JSON.stringify(config);
                const summary: AnalysisVersionSummary = {
                    id: `${savedAt.toString(36)}${randomBytes(4).toString('hex')}`,
                    number,
                    savedAt,
                    origin: options.origin,
                    ...(options.restoredFrom ? { restoredFrom: options.restoredFrom } : {}),
                    ...(options.author ? { author: options.author } : {}),
                    ...(options.comment ? { comment: options.comment } : {}),
                    revision: this.nodeManager.getLastUpdate(analysisNode),
                    moduleVersion: VERSION,
                    analysisName: analysisNode.getName().get(),
                    ...(anchor ? { anchor } : {}),
                    ...(newest && newestConfig ? { changes: changesBetween(newestConfig, newest.summary.anchor, config, anchor) } : {}),
                    size: configJson.length,
                    hasLayout: !!options.layout,
                };

                // An emptied slot first; then a new one while there is room; then the oldest version's.
                const all = slotsOf(element);
                const empty = all.find((slot) => !slot.summary);
                const target = empty?.model ?? (all.length < MAX_VERSIONS_KEPT ? undefined : stored[stored.length - 1].slot);
                if (target) {
                    await writePointer(target, 'config', configJson);
                    await writePointer(target, 'layout', options.layout ?? '');
                    target.summary.set(JSON.stringify(summary));
                } else {
                    const slot = new Model();
                    (slot as any).add_attr({
                        summary: new Str(JSON.stringify(summary)),
                        config: new SpinalNodePointer(new Str(configJson)),
                        layout: new SpinalNodePointer(new Str(options.layout ?? '')),
                    });
                    element.slots.push(slot);
                }
                return summary;
            });
        } catch (error) {
            console.warn(
                `[AnalysisVersion] The version of "${analysisNode.getName?.().get?.()}" could not be kept: ${messageOf(error)}`
            );
            return undefined;
        }
    }

    /** Whether the analysis keeps at least one version. Never throws (false when it cannot be read). */
    public async hasVersions(analysisNode: SpinalNode<any>): Promise<boolean> {
        try {
            const element = await this.getVersionsElement(analysisNode, false);
            return !!element && storedVersions(element).length > 0;
        } catch {
            return false;
        }
    }

    /**
     * Sets a comment, an author or the client's layout on a version, in place. `versionId` may be
     * "latest". Returns the version's summary, or undefined when the analysis keeps no such version.
     */
    public async annotateVersion(
        analysisNode: SpinalNode<any>,
        versionId: string,
        annotation: { comment?: string; author?: string; layout?: string }
    ): Promise<AnalysisVersionSummary | undefined> {
        checkLayout(annotation.layout);
        return withKeyLock(lockKey(analysisNode), async () => {
            const element = await this.getVersionsElement(analysisNode, false);
            const version = element ? findVersion(storedVersions(element), versionId) : undefined;
            if (!version) return undefined;
            const summary: AnalysisVersionSummary = { ...version.summary };
            for (const key of ['comment', 'author'] as const) {
                const value = annotation[key];
                if (value === undefined) continue;
                if (value === '') delete summary[key];
                else summary[key] = value;
            }
            if (annotation.layout !== undefined) {
                await writePointer(version.slot, 'layout', annotation.layout);
                summary.hasLayout = annotation.layout !== '';
            }
            version.slot.summary.set(JSON.stringify(summary));
            return summary;
        });
    }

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
    public async restoreVersion(
        analysisNode: SpinalNode<any>,
        versionId: string,
        options: RestoreVersionOptions = {}
    ): Promise<{ restored: AnalysisVersionSummary; version: AnalysisVersionSummary | undefined; details: IAnalysisConfigJSON }> {
        if (!this.factory) throw new Error('[AnalysisVersion] No factory to restore a version with');
        const stored = await this.getVersion(analysisNode, versionId);
        if (!stored) throw new Error(`[AnalysisVersion] "${analysisNode.getName().get()}" keeps no version "${versionId}"`);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { config: storedConfig, layout, current, ...restored } = stored;

        const context = await this.nodeManager.getContextOfAnalytic(analysisNode);
        const config: IAnalysisConfigJSON = {
            ...versionConfigOf(storedConfig),
            contextName: context.getName().get(),
            status: await this.nodeManager.getStatus(analysisNode),
        };
        const anchorNode = await this.findAnchorNode(analysisNode, restored, options.resolveAnchor);
        if (anchorNode) {
            SpinalGraphService._addNode(anchorNode);
            config.anchorNodeId = anchorNode.getId().get();
        }

        const errors = this.factory.validateConfig(config);
        if (errors.length > 0) {
            throw new Error(
                `[AnalysisVersion] Version ${restored.number} of "${analysisNode.getName().get()}" cannot be restored as it is — ` +
                `today's checks refuse it:\n${errors.map((e) => `  - ${e}`).join('\n')}`
            );
        }

        // The update keeps no version by itself: this one is told as a restore, below.
        await this.factory.updateFromJSON(analysisNode, config, { version: { skip: true } });
        const version = await this.recordVersion(analysisNode, {
            origin: 'restore',
            restoredFrom: { id: restored.id, number: restored.number },
            ...(options.author ? { author: options.author } : {}),
            ...(options.comment ? { comment: options.comment } : {}),
            ...(layout ? { layout } : {}),
        });
        return { restored, version, details: await this.nodeManager.getAnalyticDetails(analysisNode) };
    }

    /** Empties the analysis's versions (the slots and the numbering stay). Returns how many there were. */
    public async clearVersions(analysisNode: SpinalNode<any>): Promise<number> {
        return withKeyLock(lockKey(analysisNode), async () => {
            const element = await this.getVersionsElement(analysisNode, false);
            if (!element) return 0;
            const stored = storedVersions(element);
            for (const version of stored) {
                await writePointer(version.slot, 'config', '');
                await writePointer(version.slot, 'layout', '');
                version.slot.summary.set('');
            }
            return stored.length;
        });
    }

    // ─────────────────────────────────────────────────────
    //  READ
    // ─────────────────────────────────────────────────────

    /** The versions the analysis keeps, newest first — their summaries; no definition is loaded. */
    public async listVersions(analysisNode: SpinalNode<any>): Promise<AnalysisVersionListing> {
        const revision = this.nodeManager.getLastUpdate(analysisNode);
        const element = await this.getVersionsElement(analysisNode, false);
        const stored = element ? storedVersions(element) : [];
        return {
            analysisId: analysisNode.getId().get(),
            revision,
            max: MAX_VERSIONS_KEPT,
            versions: stored.map(({ summary }, index) => ({ ...summary, current: index === 0 && summary.revision === revision })),
        };
    }

    /** A version in full, or undefined when the analysis does not keep it (any more). `versionId` may be "latest". */
    public async getVersion(
        analysisNode: SpinalNode<any>,
        versionId: string
    ): Promise<(AnalysisVersion & { current: boolean }) | undefined> {
        const element = await this.getVersionsElement(analysisNode, false);
        if (!element) return undefined;
        const stored = storedVersions(element);
        const version = findVersion(stored, versionId);
        if (!version) return undefined;
        const config = await readConfig(version.slot);
        if (!config) return undefined;
        const layout = await readPointer(version.slot, 'layout');
        const serverId = version.summary.anchor?.serverId;
        return {
            ...version.summary,
            // As GET gives one: the anchor by its server id.
            config: { ...config, ...(serverId !== undefined ? { anchorNodeId: String(serverId) } : {}) },
            ...(layout ? { layout } : {}),
            current: version === stored[0] && version.summary.revision === this.nodeManager.getLastUpdate(analysisNode),
        };
    }

    /**
     * What changed from one version to another. Each is a version id, "latest", or "current": the
     * analysis as it is stored now — so "what changed since version 3" also tells a patch made
     * since. Undefined when the analysis keeps no such version.
     */
    public async diffVersions(
        analysisNode: SpinalNode<any>,
        fromId: string,
        toId: string
    ): Promise<AnalysisVersionComparison | undefined> {
        const from = await this.readSide(analysisNode, fromId);
        const to = await this.readSide(analysisNode, toId);
        if (!from || !to) return undefined;
        const diff = diffAnalysisConfigs(from.config, to.config);
        const settings = [...diff.settings];
        if (!sameAnchor(from.anchor, to.anchor)) {
            settings.unshift({
                field: 'anchor',
                ...(from.anchor ? { before: from.anchor.name } : {}),
                ...(to.anchor ? { after: to.anchor.name } : {}),
            });
        }
        return {
            from: from.ref,
            to: to.ref,
            identical: diff.identical && settings.length === diff.settings.length,
            counts: countChanges(settings, diff.triggers, diff.blocks),
            settings,
            triggers: diff.triggers,
            blocks: diff.blocks,
        };
    }

    // ─────────────────────────────────────────────────────
    //  INTERNALS
    // ─────────────────────────────────────────────────────

    /** One side of a comparison: a stored version, or the analysis as it is now. */
    private async readSide(
        analysisNode: SpinalNode<any>,
        versionId: string
    ): Promise<{ ref: AnalysisVersionRef; config: IAnalysisConfigJSON; anchor?: AnalysisVersionAnchor } | undefined> {
        if (versionId === 'current') {
            return {
                ref: { current: true },
                config: versionConfigOf(await this.nodeManager.getAnalyticDetails(analysisNode)),
                anchor: await this.readAnchor(analysisNode),
            };
        }
        const element = await this.getVersionsElement(analysisNode, false);
        const version = element ? findVersion(storedVersions(element), versionId) : undefined;
        const config = version ? await readConfig(version.slot) : undefined;
        if (!version || !config) return undefined;
        return { ref: version.summary, config, anchor: version.summary.anchor };
    }

    /** The node the analysis is anchored on now, if any. */
    private async readAnchor(analysisNode: SpinalNode<any>): Promise<AnalysisVersionAnchor | undefined> {
        const target = await this.currentAnchorNode(analysisNode);
        if (!target) return undefined;
        const serverId = (target as any)._server_id;
        return {
            nodeId: target.getId().get(),
            ...(typeof serverId === 'number' ? { serverId } : {}),
            name: target.getName().get(),
        };
    }

    private async currentAnchorNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any> | undefined> {
        const anchorNode = await this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
        if (!anchorNode.getRelationNames().includes(ANCHOR_NODE_TO_LINKED_NODE_RELATION)) return undefined;
        return (await anchorNode.getChildren(ANCHOR_NODE_TO_LINKED_NODE_RELATION))[0];
    }

    /**
     * The anchor node of a version: the analysis's current one when it is the same, else a node
     * this process holds, else what `resolveAnchor` loads by its server id. Throws when the version
     * had an anchor and it cannot be found.
     */
    private async findAnchorNode(
        analysisNode: SpinalNode<any>,
        version: AnalysisVersionSummary,
        resolveAnchor?: RestoreVersionOptions['resolveAnchor']
    ): Promise<SpinalNode<any> | undefined> {
        const anchor = version.anchor;
        if (!anchor) return undefined;
        const current = await this.currentAnchorNode(analysisNode);
        if (current && current.getId().get() === anchor.nodeId) return current;
        const known = SpinalGraphService.getRealNode(anchor.nodeId);
        if (known) return known;
        if (anchor.serverId !== undefined && resolveAnchor) {
            let loaded: SpinalNode<any> | undefined;
            try {
                loaded = await resolveAnchor(anchor.serverId);
            } catch {
                loaded = undefined;
            }
            if (loaded && typeof loaded.getId === 'function') return loaded;
        }
        throw new Error(
            `[AnalysisVersion] Version ${version.number} was anchored on "${anchor.name}"` +
            `${anchor.serverId !== undefined ? ` (server id ${anchor.serverId})` : ''}: that node can no longer be found`
        );
    }

    /** The model holding the analysis's version slots — made with its node when `create`. */
    private async getVersionsElement(analysisNode: SpinalNode<any>, create: boolean): Promise<any | undefined> {
        const relations: string[] = analysisNode.getRelationNames();
        let versionsNode: SpinalNode<any> | undefined = relations.includes(ANALYSIS_NODE_TO_VERSIONS_RELATION)
            ? (await analysisNode.getChildren(ANALYSIS_NODE_TO_VERSIONS_RELATION))[0]
            : undefined;
        if (!versionsNode) {
            if (!create) return undefined;
            const element = new Model();
            (element as any).add_attr({ version: 1, counter: 0, slots: new Lst() });
            versionsNode = new SpinalNode(VERSIONS_NODE_NAME, VERSIONS_NODE_TYPE, element);
            await analysisNode.addChild(versionsNode, ANALYSIS_NODE_TO_VERSIONS_RELATION, SPINAL_RELATION_PTR_LST_TYPE);
            return element;
        }
        const element: any = await versionsNode.getElement(true);
        if (!element) return undefined;
        if (!element.slots) element.add_attr('slots', new Lst());
        return element;
    }
}

// ─────────────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────────────

/** A definition as a version keeps it: without what is not part of it (see the class's header). */
export function versionConfigOf(details: IAnalysisConfigJSON): IAnalysisConfigJSON {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { analysisId, status, anchorNodeId, ...config } = details;
    return JSON.parse(JSON.stringify(config));
}

const sameAnchor = (a: AnalysisVersionAnchor | undefined, b: AnalysisVersionAnchor | undefined): boolean =>
    (a?.nodeId ?? '') === (b?.nodeId ?? '');

/** The counts of what changed between two versions, the anchor included. */
function changesBetween(
    before: IAnalysisConfigJSON,
    beforeAnchor: AnalysisVersionAnchor | undefined,
    after: IAnalysisConfigJSON,
    afterAnchor: AnalysisVersionAnchor | undefined
) {
    const counts = diffAnalysisConfigs(before, after).counts;
    return sameAnchor(beforeAnchor, afterAnchor) ? counts : { ...counts, settings: counts.settings + 1 };
}

function checkLayout(layout: string | undefined): void {
    if (layout !== undefined && layout.length > MAX_VERSION_LAYOUT_CHARS) {
        throw new Error(
            `A version's layout holds at most ${MAX_VERSION_LAYOUT_CHARS} characters (this one has ${layout.length})`
        );
    }
}

/** The slots of a versions element, each with its summary when it holds a version. */
function slotsOf(element: any): Array<{ model: any; summary?: AnalysisVersionSummary }> {
    const slots: Array<{ model: any; summary?: AnalysisVersionSummary }> = [];
    const list = element?.slots;
    for (let index = 0; index < (list?.length ?? 0); index++) {
        const model = list[index];
        let summary: AnalysisVersionSummary | undefined;
        const text = model?.summary?.get?.();
        if (typeof text === 'string' && text) {
            try {
                summary = JSON.parse(text);
            } catch {
                summary = undefined;
            }
        }
        slots.push({ model, summary });
    }
    return slots;
}

/** The versions an element holds, newest first. */
function storedVersions(element: any): StoredVersion[] {
    return slotsOf(element)
        .filter((slot): slot is { model: any; summary: AnalysisVersionSummary } => !!slot.summary)
        .map((slot) => ({ slot: slot.model, summary: slot.summary }))
        .sort((a, b) => b.summary.number - a.summary.number);
}

function findVersion(stored: StoredVersion[], versionId: string): StoredVersion | undefined {
    return versionId === 'latest' ? stored[0] : stored.find((version) => version.summary.id === versionId);
}

/** The text behind one of a slot's pointers ('' when there is none). */
async function readPointer(slot: any, name: 'config' | 'layout'): Promise<string> {
    let stored: any;
    try {
        stored = await slot[name]?.load();
    } catch {
        stored = undefined;
    }
    const text = stored?.get?.();
    return typeof text === 'string' ? text : '';
}

async function readConfig(slot: any): Promise<IAnalysisConfigJSON | undefined> {
    const text = await readPointer(slot, 'config');
    if (!text) return undefined;
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/** Overwrites the text behind one of a slot's pointers, in place (loaded first). */
async function writePointer(slot: any, name: 'config' | 'layout', text: string): Promise<void> {
    let stored: any;
    try {
        stored = await slot[name]?.load();
    } catch {
        stored = undefined;
    }
    if (stored && typeof stored.set === 'function') {
        stored.set(text);
    } else if (slot[name]) {
        slot.mod_attr(name, new SpinalNodePointer(new Str(text)));
    } else {
        slot.add_attr(name, new SpinalNodePointer(new Str(text)));
    }
}
