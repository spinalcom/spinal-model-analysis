import { AlgorithmDefinition } from './core';
/**
 * The model with this server id: from memory when this process already holds it, else from the
 * hub. Resolves undefined when the hub has no such id.
 */
export declare const loadByServerId: (serverId: number) => Promise<unknown>;
export declare const NODE_ALGORITHMS: AlgorithmDefinition[];
