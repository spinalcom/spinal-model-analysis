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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.versionConfigOf = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const crypto_1 = require("crypto");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const analysisVersions_1 = require("../constants/analysisVersions");
const analysisAnchor_1 = require("../constants/analysisAnchor");
const versionDiff_1 = require("./versionDiff");
const concurrency_1 = require("./concurrency");
const version_1 = require("../version");
const lockKey = (analysisNode) => `analysis-versions:${analysisNode.getId().get()}`;
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
class AnalysisVersionService {
    constructor(nodeManager, 
    /** Applies a restore (updateFromJSON); without one, versions are kept and read but none can be restored. */
    factory) {
        this.nodeManager = nodeManager;
        this.factory = factory;
    }
    // ─────────────────────────────────────────────────────
    //  WRITE
    // ─────────────────────────────────────────────────────
    /**
     * Keeps the analysis as it is now as a new version. Never throws: a save must not fail because
     * its history could not be kept — it is logged. Returns the version's summary, or undefined
     * when none was added: the definition is the same as the newest version's (a layout given is
     * then attached to that one), or it could not be kept.
     */
    recordVersion(analysisNode, options) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            try {
                checkLayout(options.layout);
                const config = versionConfigOf(yield this.nodeManager.getAnalyticDetails(analysisNode));
                const anchor = yield this.readAnchor(analysisNode);
                return yield (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                    var _d, _e, _f, _g, _h, _j;
                    const element = yield this.getVersionsElement(analysisNode, true);
                    const stored = storedVersions(element);
                    const newest = stored[0];
                    const newestConfig = newest ? yield readConfig(newest.slot) : undefined;
                    if (newest && newestConfig && (0, versionDiff_1.isSameValue)(newestConfig, config) && sameAnchor(newest.summary.anchor, anchor)) {
                        if (options.layout !== undefined) {
                            yield writePointer(newest.slot, 'layout', options.layout);
                            newest.slot.summary.set(JSON.stringify(Object.assign(Object.assign({}, newest.summary), { hasLayout: options.layout !== '' })));
                        }
                        return undefined;
                    }
                    const number = Number((_f = (_e = (_d = element.counter) === null || _d === void 0 ? void 0 : _d.get) === null || _e === void 0 ? void 0 : _e.call(_d)) !== null && _f !== void 0 ? _f : 0) + 1;
                    if (element.counter)
                        element.counter.set(number);
                    else
                        element.add_attr('counter', number);
                    const savedAt = Date.now();
                    const configJson = JSON.stringify(config);
                    const summary = Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ id: `${savedAt.toString(36)}${(0, crypto_1.randomBytes)(4).toString('hex')}`, number,
                        savedAt, origin: options.origin }, (options.restoredFrom ? { restoredFrom: options.restoredFrom } : {})), (options.author ? { author: options.author } : {})), (options.comment ? { comment: options.comment } : {})), { revision: this.nodeManager.getLastUpdate(analysisNode), moduleVersion: version_1.VERSION, analysisName: analysisNode.getName().get() }), (anchor ? { anchor } : {})), (newest && newestConfig ? { changes: changesBetween(newestConfig, newest.summary.anchor, config, anchor) } : {})), { size: configJson.length, hasLayout: !!options.layout });
                    // An emptied slot first; then a new one while there is room; then the oldest version's.
                    const all = slotsOf(element);
                    const empty = all.find((slot) => !slot.summary);
                    const target = (_g = empty === null || empty === void 0 ? void 0 : empty.model) !== null && _g !== void 0 ? _g : (all.length < analysisVersions_1.MAX_VERSIONS_KEPT ? undefined : stored[stored.length - 1].slot);
                    if (target) {
                        yield writePointer(target, 'config', configJson);
                        yield writePointer(target, 'layout', (_h = options.layout) !== null && _h !== void 0 ? _h : '');
                        target.summary.set(JSON.stringify(summary));
                    }
                    else {
                        const slot = new spinal_core_connectorjs_type_1.Model();
                        slot.add_attr({
                            summary: new spinal_core_connectorjs_type_1.Str(JSON.stringify(summary)),
                            config: new spinal_env_viewer_graph_service_1.SpinalNodePointer(new spinal_core_connectorjs_type_1.Str(configJson)),
                            layout: new spinal_env_viewer_graph_service_1.SpinalNodePointer(new spinal_core_connectorjs_type_1.Str((_j = options.layout) !== null && _j !== void 0 ? _j : '')),
                        });
                        element.slots.push(slot);
                    }
                    return summary;
                }));
            }
            catch (error) {
                console.warn(`[AnalysisVersion] The version of "${(_c = (_a = analysisNode.getName) === null || _a === void 0 ? void 0 : (_b = _a.call(analysisNode)).get) === null || _c === void 0 ? void 0 : _c.call(_b)}" could not be kept: ${messageOf(error)}`);
                return undefined;
            }
        });
    }
    /** Whether the analysis keeps at least one version. Never throws (false when it cannot be read). */
    hasVersions(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const element = yield this.getVersionsElement(analysisNode, false);
                return !!element && storedVersions(element).length > 0;
            }
            catch (_a) {
                return false;
            }
        });
    }
    /**
     * Sets a comment, an author or the client's layout on a version, in place. `versionId` may be
     * "latest". Returns the version's summary, or undefined when the analysis keeps no such version.
     */
    annotateVersion(analysisNode, versionId, annotation) {
        return __awaiter(this, void 0, void 0, function* () {
            checkLayout(annotation.layout);
            return (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                const element = yield this.getVersionsElement(analysisNode, false);
                const version = element ? findVersion(storedVersions(element), versionId) : undefined;
                if (!version)
                    return undefined;
                const summary = Object.assign({}, version.summary);
                for (const key of ['comment', 'author']) {
                    const value = annotation[key];
                    if (value === undefined)
                        continue;
                    if (value === '')
                        delete summary[key];
                    else
                        summary[key] = value;
                }
                if (annotation.layout !== undefined) {
                    yield writePointer(version.slot, 'layout', annotation.layout);
                    summary.hasLayout = annotation.layout !== '';
                }
                version.slot.summary.set(JSON.stringify(summary));
                return summary;
            }));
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
    restoreVersion(analysisNode, versionId, options = {}) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!this.factory)
                throw new Error('[AnalysisVersion] No factory to restore a version with');
            const stored = yield this.getVersion(analysisNode, versionId);
            if (!stored)
                throw new Error(`[AnalysisVersion] "${analysisNode.getName().get()}" keeps no version "${versionId}"`);
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { config: storedConfig, layout, current } = stored, restored = __rest(stored, ["config", "layout", "current"]);
            const context = yield this.nodeManager.getContextOfAnalytic(analysisNode);
            const config = Object.assign(Object.assign({}, versionConfigOf(storedConfig)), { contextName: context.getName().get(), status: yield this.nodeManager.getStatus(analysisNode) });
            const anchorNode = yield this.findAnchorNode(analysisNode, restored, options.resolveAnchor);
            if (anchorNode) {
                spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(anchorNode);
                config.anchorNodeId = anchorNode.getId().get();
            }
            const errors = this.factory.validateConfig(config);
            if (errors.length > 0) {
                throw new Error(`[AnalysisVersion] Version ${restored.number} of "${analysisNode.getName().get()}" cannot be restored as it is — ` +
                    `today's checks refuse it:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
            }
            // The update keeps no version by itself: this one is told as a restore, below.
            yield this.factory.updateFromJSON(analysisNode, config, { version: { skip: true } });
            const version = yield this.recordVersion(analysisNode, Object.assign(Object.assign(Object.assign({ origin: 'restore', restoredFrom: { id: restored.id, number: restored.number } }, (options.author ? { author: options.author } : {})), (options.comment ? { comment: options.comment } : {})), (layout ? { layout } : {})));
            return { restored, version, details: yield this.nodeManager.getAnalyticDetails(analysisNode) };
        });
    }
    /** Empties the analysis's versions (the slots and the numbering stay). Returns how many there were. */
    clearVersions(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                const element = yield this.getVersionsElement(analysisNode, false);
                if (!element)
                    return 0;
                const stored = storedVersions(element);
                for (const version of stored) {
                    yield writePointer(version.slot, 'config', '');
                    yield writePointer(version.slot, 'layout', '');
                    version.slot.summary.set('');
                }
                return stored.length;
            }));
        });
    }
    // ─────────────────────────────────────────────────────
    //  READ
    // ─────────────────────────────────────────────────────
    /** The versions the analysis keeps, newest first — their summaries; no definition is loaded. */
    listVersions(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const revision = this.nodeManager.getLastUpdate(analysisNode);
            const element = yield this.getVersionsElement(analysisNode, false);
            const stored = element ? storedVersions(element) : [];
            return {
                analysisId: analysisNode.getId().get(),
                revision,
                max: analysisVersions_1.MAX_VERSIONS_KEPT,
                versions: stored.map(({ summary }, index) => (Object.assign(Object.assign({}, summary), { current: index === 0 && summary.revision === revision }))),
            };
        });
    }
    /** A version in full, or undefined when the analysis does not keep it (any more). `versionId` may be "latest". */
    getVersion(analysisNode, versionId) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const element = yield this.getVersionsElement(analysisNode, false);
            if (!element)
                return undefined;
            const stored = storedVersions(element);
            const version = findVersion(stored, versionId);
            if (!version)
                return undefined;
            const config = yield readConfig(version.slot);
            if (!config)
                return undefined;
            const layout = yield readPointer(version.slot, 'layout');
            const serverId = (_a = version.summary.anchor) === null || _a === void 0 ? void 0 : _a.serverId;
            return Object.assign(Object.assign(Object.assign(Object.assign({}, version.summary), { 
                // As GET gives one: the anchor by its server id.
                config: Object.assign(Object.assign({}, config), (serverId !== undefined ? { anchorNodeId: String(serverId) } : {})) }), (layout ? { layout } : {})), { current: version === stored[0] && version.summary.revision === this.nodeManager.getLastUpdate(analysisNode) });
        });
    }
    /**
     * What changed from one version to another. Each is a version id, "latest", or "current": the
     * analysis as it is stored now — so "what changed since version 3" also tells a patch made
     * since. Undefined when the analysis keeps no such version.
     */
    diffVersions(analysisNode, fromId, toId) {
        return __awaiter(this, void 0, void 0, function* () {
            const from = yield this.readSide(analysisNode, fromId);
            const to = yield this.readSide(analysisNode, toId);
            if (!from || !to)
                return undefined;
            const diff = (0, versionDiff_1.diffAnalysisConfigs)(from.config, to.config);
            const settings = [...diff.settings];
            if (!sameAnchor(from.anchor, to.anchor)) {
                settings.unshift(Object.assign(Object.assign({ field: 'anchor' }, (from.anchor ? { before: from.anchor.name } : {})), (to.anchor ? { after: to.anchor.name } : {})));
            }
            return {
                from: from.ref,
                to: to.ref,
                identical: diff.identical && settings.length === diff.settings.length,
                counts: (0, versionDiff_1.countChanges)(settings, diff.triggers, diff.blocks),
                settings,
                triggers: diff.triggers,
                blocks: diff.blocks,
            };
        });
    }
    // ─────────────────────────────────────────────────────
    //  INTERNALS
    // ─────────────────────────────────────────────────────
    /** One side of a comparison: a stored version, or the analysis as it is now. */
    readSide(analysisNode, versionId) {
        return __awaiter(this, void 0, void 0, function* () {
            if (versionId === 'current') {
                return {
                    ref: { current: true },
                    config: versionConfigOf(yield this.nodeManager.getAnalyticDetails(analysisNode)),
                    anchor: yield this.readAnchor(analysisNode),
                };
            }
            const element = yield this.getVersionsElement(analysisNode, false);
            const version = element ? findVersion(storedVersions(element), versionId) : undefined;
            const config = version ? yield readConfig(version.slot) : undefined;
            if (!version || !config)
                return undefined;
            return { ref: version.summary, config, anchor: version.summary.anchor };
        });
    }
    /** The node the analysis is anchored on now, if any. */
    readAnchor(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const target = yield this.currentAnchorNode(analysisNode);
            if (!target)
                return undefined;
            const serverId = target._server_id;
            return Object.assign(Object.assign({ nodeId: target.getId().get() }, (typeof serverId === 'number' ? { serverId } : {})), { name: target.getName().get() });
        });
    }
    currentAnchorNode(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const anchorNode = yield this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
            if (!anchorNode.getRelationNames().includes(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION))
                return undefined;
            return (yield anchorNode.getChildren(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION))[0];
        });
    }
    /**
     * The anchor node of a version: the analysis's current one when it is the same, else a node
     * this process holds, else what `resolveAnchor` loads by its server id. Throws when the version
     * had an anchor and it cannot be found.
     */
    findAnchorNode(analysisNode, version, resolveAnchor) {
        return __awaiter(this, void 0, void 0, function* () {
            const anchor = version.anchor;
            if (!anchor)
                return undefined;
            const current = yield this.currentAnchorNode(analysisNode);
            if (current && current.getId().get() === anchor.nodeId)
                return current;
            const known = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(anchor.nodeId);
            if (known)
                return known;
            if (anchor.serverId !== undefined && resolveAnchor) {
                let loaded;
                try {
                    loaded = yield resolveAnchor(anchor.serverId);
                }
                catch (_a) {
                    loaded = undefined;
                }
                if (loaded && typeof loaded.getId === 'function')
                    return loaded;
            }
            throw new Error(`[AnalysisVersion] Version ${version.number} was anchored on "${anchor.name}"` +
                `${anchor.serverId !== undefined ? ` (server id ${anchor.serverId})` : ''}: that node can no longer be found`);
        });
    }
    /** The model holding the analysis's version slots — made with its node when `create`. */
    getVersionsElement(analysisNode, create) {
        return __awaiter(this, void 0, void 0, function* () {
            const relations = analysisNode.getRelationNames();
            let versionsNode = relations.includes(analysisVersions_1.ANALYSIS_NODE_TO_VERSIONS_RELATION)
                ? (yield analysisNode.getChildren(analysisVersions_1.ANALYSIS_NODE_TO_VERSIONS_RELATION))[0]
                : undefined;
            if (!versionsNode) {
                if (!create)
                    return undefined;
                const element = new spinal_core_connectorjs_type_1.Model();
                element.add_attr({ version: 1, counter: 0, slots: new spinal_core_connectorjs_type_1.Lst() });
                versionsNode = new spinal_env_viewer_graph_service_1.SpinalNode(analysisVersions_1.VERSIONS_NODE_NAME, analysisVersions_1.VERSIONS_NODE_TYPE, element);
                yield analysisNode.addChild(versionsNode, analysisVersions_1.ANALYSIS_NODE_TO_VERSIONS_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
                return element;
            }
            const element = yield versionsNode.getElement(true);
            if (!element)
                return undefined;
            if (!element.slots)
                element.add_attr('slots', new spinal_core_connectorjs_type_1.Lst());
            return element;
        });
    }
}
exports.default = AnalysisVersionService;
// ─────────────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────────────
/** A definition as a version keeps it: without what is not part of it (see the class's header). */
function versionConfigOf(details) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { analysisId, status, anchorNodeId } = details, config = __rest(details, ["analysisId", "status", "anchorNodeId"]);
    return JSON.parse(JSON.stringify(config));
}
exports.versionConfigOf = versionConfigOf;
const sameAnchor = (a, b) => { var _a, _b; return ((_a = a === null || a === void 0 ? void 0 : a.nodeId) !== null && _a !== void 0 ? _a : '') === ((_b = b === null || b === void 0 ? void 0 : b.nodeId) !== null && _b !== void 0 ? _b : ''); };
/** The counts of what changed between two versions, the anchor included. */
function changesBetween(before, beforeAnchor, after, afterAnchor) {
    const counts = (0, versionDiff_1.diffAnalysisConfigs)(before, after).counts;
    return sameAnchor(beforeAnchor, afterAnchor) ? counts : Object.assign(Object.assign({}, counts), { settings: counts.settings + 1 });
}
function checkLayout(layout) {
    if (layout !== undefined && layout.length > analysisVersions_1.MAX_VERSION_LAYOUT_CHARS) {
        throw new Error(`A version's layout holds at most ${analysisVersions_1.MAX_VERSION_LAYOUT_CHARS} characters (this one has ${layout.length})`);
    }
}
/** The slots of a versions element, each with its summary when it holds a version. */
function slotsOf(element) {
    var _a, _b, _c;
    const slots = [];
    const list = element === null || element === void 0 ? void 0 : element.slots;
    for (let index = 0; index < ((_a = list === null || list === void 0 ? void 0 : list.length) !== null && _a !== void 0 ? _a : 0); index++) {
        const model = list[index];
        let summary;
        const text = (_c = (_b = model === null || model === void 0 ? void 0 : model.summary) === null || _b === void 0 ? void 0 : _b.get) === null || _c === void 0 ? void 0 : _c.call(_b);
        if (typeof text === 'string' && text) {
            try {
                summary = JSON.parse(text);
            }
            catch (_d) {
                summary = undefined;
            }
        }
        slots.push({ model, summary });
    }
    return slots;
}
/** The versions an element holds, newest first. */
function storedVersions(element) {
    return slotsOf(element)
        .filter((slot) => !!slot.summary)
        .map((slot) => ({ slot: slot.model, summary: slot.summary }))
        .sort((a, b) => b.summary.number - a.summary.number);
}
function findVersion(stored, versionId) {
    return versionId === 'latest' ? stored[0] : stored.find((version) => version.summary.id === versionId);
}
/** The text behind one of a slot's pointers ('' when there is none). */
function readPointer(slot, name) {
    var _a, _b;
    return __awaiter(this, void 0, void 0, function* () {
        let stored;
        try {
            stored = yield ((_a = slot[name]) === null || _a === void 0 ? void 0 : _a.load());
        }
        catch (_c) {
            stored = undefined;
        }
        const text = (_b = stored === null || stored === void 0 ? void 0 : stored.get) === null || _b === void 0 ? void 0 : _b.call(stored);
        return typeof text === 'string' ? text : '';
    });
}
function readConfig(slot) {
    return __awaiter(this, void 0, void 0, function* () {
        const text = yield readPointer(slot, 'config');
        if (!text)
            return undefined;
        try {
            return JSON.parse(text);
        }
        catch (_a) {
            return undefined;
        }
    });
}
/** Overwrites the text behind one of a slot's pointers, in place (loaded first). */
function writePointer(slot, name, text) {
    var _a;
    return __awaiter(this, void 0, void 0, function* () {
        let stored;
        try {
            stored = yield ((_a = slot[name]) === null || _a === void 0 ? void 0 : _a.load());
        }
        catch (_b) {
            stored = undefined;
        }
        if (stored && typeof stored.set === 'function') {
            stored.set(text);
        }
        else if (slot[name]) {
            slot.mod_attr(name, new spinal_env_viewer_graph_service_1.SpinalNodePointer(new spinal_core_connectorjs_type_1.Str(text)));
        }
        else {
            slot.add_attr(name, new spinal_env_viewer_graph_service_1.SpinalNodePointer(new spinal_core_connectorjs_type_1.Str(text)));
        }
    });
}
//# sourceMappingURL=AnalysisVersionService.js.map