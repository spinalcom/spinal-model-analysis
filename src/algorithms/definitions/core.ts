/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalDateValue } from 'spinal-model-timeseries';
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { SpinalAttribute } from 'spinal-models-documentation';
import { IAlgorithmParameter } from '../../interfaces/IAlgorithmParameter';
import { IAlgorithmInput } from '../../interfaces/IAlgorithmInput';
import { ALGORITHM_KEYWORDS } from './keywords';

export type PrimitiveValue = string | number | boolean;
export type AlgorithmInputValue =
  | PrimitiveValue
  | SpinalDateValue[]
  | SpinalNode<any>
  | PrimitiveValue[]
  | SpinalDateValue[][]
  | SpinalNode<any>[];

export type AlgorithmParamValue = PrimitiveValue;
export type AlgorithmParams = Record<string, AlgorithmParamValue>;
export type AlgorithmParameters = IAlgorithmParameter[];
export type AlgorithmResult =
  | PrimitiveValue
  | SpinalNode<any>
  | SpinalNode<any>[]
  | SpinalAttribute
  | SpinalAttribute[]
  | SpinalDateValue[]
  | undefined;
export type AlgorithmRunResult = Promise<AlgorithmResult>;

export interface ExecutionTriggerContext {
  /** Optional user-defined trigger identifier (e.g., "Trigger1") */
  id?: string;
  /** Trigger type (INTERVAL_TIME, CRON, COV, etc.) */
  type?: string;
  /** For COV triggers: the block whose value was bound (its ref in the execution workflow, or "$node"). */
  blockRef?: string;
  /**
   * For COV triggers: what the organ bound, by its name — the block ref, or the register of an
   * analysis saved before blockRef (3.11.0). Kept for organs that only know this field.
   */
  inputRegister?: string;
  /** For COV triggers: optional deadband/threshold */
  threshold?: number;
}

export interface ExecutionMetadata {
  /** Reference time for this execution (ms epoch) */
  referenceTime: number;
  /** Optional trigger metadata describing what initiated the execution */
  trigger?: ExecutionTriggerContext;
  /**
   * How block failures propagate for this execution: 'continue' (fault-isolated, default)
   * or 'stop' (fail-fast). Read by the DAG executor. Flows through every context, including
   * FOREACH/IF sub-workflows.
   */
  errorPolicy?: 'stop' | 'continue';
  /**
   * Set when this execution is one run of a replay: the analysis run again at a past time (its
   * referenceTime), to catch up runs that did not happen or to preview them. Absent for a live run.
   */
  replay?: ReplayExecution;
  /**
   * Keep what the blocks inside FOREACH / FILTER / IF sub-workflows gave at each of their runs
   * (WorkNodeExecutionResult.subWorkflows), for a report such as the builder's recap. Off
   * by default: a scheduled run reports to no one, and the outputs would stay in memory to the
   * end of the run. `maxRuns`: the runs kept per FOREACH / FILTER — the first ones, plus as
   * many again among those where a block failed (default DEFAULT_TRACE_MAX_RUNS).
   */
  trace?: boolean | { maxRuns?: number };
  /**
   * Set when this execution writes nothing (a dry run of an analysis, or the simulation of a
   * config): the blocks that change something do not run — the executor reports what they would
   * have been given — and the history blocks only list their points (see DryRunBehaviour).
   */
  dryRun?: DryRunExecution;
  /**
   * Values computed once per run and shared by all its blocks — every work node, every FOREACH
   * iteration (see RunCache). Set by AnalysisExecutionService for each run; absent when a caller
   * builds its own metadata, and a block then computes its value each time.
   */
  runCache?: RunCache;
  /**
   * What the run wrote, counted as its blocks run (see RunEffects) — one object for the whole run,
   * shared by every work node and sub-workflow. Set by AnalysisExecutionService for a live run;
   * absent for a dry run and for the runs of a replay, which are not the analysis's own runs.
   */
  effects?: RunEffects;
}

/**
 * What a live run changed: how many times a block that writes ran to its end, by what it does
 * (its replay behaviour) — a timeseries point (`history`), a current value / attribute / node /
 * link / file (`state`), a mail / ticket / HTTP call that changes something (`external`), a
 * model or a ledger kept from run to run (`learn`). A block inside a FOREACH counts once per
 * element. It says the block ran, not what it changed: a block that found nothing to change
 * still counts. A run health reads it to tell an analysis that no longer produces anything.
 */
export interface RunEffects {
  history: number;
  state: number;
  external: number;
  learn: number;
}

/** A new, empty RunEffects. */
export const createRunEffects = (): RunEffects => ({ history: 0, state: 0, external: 0, learn: 0 });

/** How many times the blocks that write ran, all kinds together. */
export const countRunEffects = (effects: RunEffects | undefined): number =>
  effects ? effects.history + effects.state + effects.external + effects.learn : 0;

/**
 * What the blocks of one run compute once and share: e.g. CREATE_TICKET's ticket context and
 * process, found by name — a FOREACH of 500 rows would otherwise look them up 500 times. A new
 * cache for each run, so nothing outlives it: a run sees what the graph holds when it starts.
 */
export interface RunCache {
  /**
   * The value for `key`: computed by `compute` the first time, then shared. Calls made while it is
   * being computed wait for that computation. A computation that fails is forgotten — the next
   * call tries again.
   */
  get<T>(key: string, compute: () => Promise<T>): Promise<T>;
}

/** A new, empty RunCache. */
export function createRunCache(): RunCache {
  const values = new Map<string, Promise<unknown>>();
  return {
    get<T>(key: string, compute: () => Promise<T>): Promise<T> {
      let value = values.get(key) as Promise<T> | undefined;
      if (!value) {
        value = compute();
        values.set(key, value);
        value.catch(() => {
          if (values.get(key) === value) values.delete(key);
        });
      }
      return value;
    },
  };
}

/**
 * What a block does in an execution that writes nothing — a dry run, a simulation:
 * - `held`   it does not run: it changes the building's data (an attribute, a current value, a
 *            node, a link, a file) or acts outside (a mail, a ticket, an HTTP call that is not a
 *            GET). The run reports what it would have been given; what depends on it is skipped.
 * - `listed` it runs, but only lists the points it would write (timeseries).
 * Absent: it runs as usual — it reads or computes.
 *
 * Derived from the block's replay behaviour (state / external → held, history → listed) unless
 * the definition sets its own `dryRun` — e.g. PING, which acts outside but changes nothing.
 */
export type DryRunBehaviour = 'held' | 'listed';

/** A place in a run: the FOREACH / FILTER element, or the IF branch, a block ran in. */
export interface RunStep {
  /** The FOREACH / FILTER / IF block. */
  blockId: string;
  blockName: string;
  /** FOREACH / FILTER: the element's index in the array, from 0. IF: 0. */
  index: number;
  /** FOREACH / FILTER: a short label of the element — a node's name, a value. */
  item?: string;
  /** IF: the branch that ran. */
  branch?: 'then' | 'else';
}

/** Points a history block would have written, in an execution that writes nothing. */
export interface DryRunWrite {
  workNode?: string;
  workNodeId?: string;
  block?: string;
  /** Inside FOREACH / FILTER / IF: the runs the block was in, outermost first. */
  within?: RunStep[];
  /** The endpoint it would have written to. */
  target: string;
  targetId: string;
  /** The points, the first ones when there are many (`count` says how many). */
  points: { date: number; value: number | boolean }[];
  count: number;
  /** The value it would also have set as the endpoint's current value. */
  currentValue?: number | boolean;
}

/** Collects what an execution that writes nothing would have written. */
export interface DryRunJournal {
  write(entry: DryRunWrite): void;
}

export interface DryRunExecution {
  journal: DryRunJournal;
}

/** Runs of a FOREACH / FILTER kept in a trace (see ExecutionMetadata.trace), when not given. */
export const DEFAULT_TRACE_MAX_RUNS = 50;

/**
 * What a block does, as far as a replay is concerned — running an analysis again at past times
 * ("what would it have computed at 10:00, three days ago?"; see AnalysisReplayService).
 *
 * - `history`  writes dated history at the run's time (a timeseries point). In a catch-up the point
 *              lands at the past time; a preview writes nothing and lists the point instead.
 * - `state`    changes the present: a current value, an attribute, a node or a link, a file. Never
 *              runs in a replay: 72 past runs would set it 72 times, to values from the past.
 * - `external` acts outside the graph: a mail, an HTTP call that changes something, a ticket, a
 *              network check. Never runs in a replay.
 * - `present`  reads something that keeps no history (an attribute, a file, the clock, an HTTP
 *              GET): it runs, but every past run gets today's value.
 * - `rewind`   reads an endpoint's current value; in a replay, the value it had at the run's time,
 *              from its timeseries.
 * - `learn`    keeps what the runs learned (a model, a savings ledger) that each run only adds to:
 *              the intervals not learned yet, rows keyed by interval. A catch-up runs it, run after
 *              run in time order, so it ends where the runs it catches up would have left it — the
 *              way to learn from the history a building already has. A preview holds it (it writes),
 *              and so does a dry run.
 *
 * A block without one only computes, or already follows the run's reference time.
 */
export type ReplayBehaviour = 'history' | 'state' | 'external' | 'present' | 'rewind' | 'learn';

/** 'preview': nothing is written, the points a catch-up would write are listed. 'write': the catch-up. */
export type ReplayMode = 'preview' | 'write';

/** A dated value a history block wrote during a replay — or, in a preview, would have written. */
export interface ReplayWrite {
  /** The replayed run's time (epoch ms). */
  runTime: number;
  workNode?: string;
  block?: string;
  /** The endpoint written to. */
  target: string;
  targetId: string;
  /** The point's date (epoch ms): the run's time, unless the block sets its own. */
  date: number;
  value: number | boolean;
  /** False in a preview, and for a point the endpoint's history would not keep. */
  written: boolean;
  /** Why it is not written, when that is not just the preview. */
  reason?: string;
}

/** Collects, across the runs of one replay, what a person should see: the writes and notes. */
export interface ReplayJournal {
  write(entry: ReplayWrite): void;
  note(message: string): void;
}

/** Set on the execution metadata of each run of a replay. */
export interface ReplayExecution {
  mode: ReplayMode;
  journal: ReplayJournal;
  /**
   * Catch-up only. A point already this close (ms) to the point being written is overwritten
   * instead of getting a twin: a live run of the same slot stamped it a few ms after the slot.
   */
  snapToleranceMs?: number;
}

/**
 * What a block says about its run besides its output, kept in a traced execution
 * (ExecutionMetadata.trace) — a simulation, a detailed report — for the one who reads the run.
 */
export interface BlockNote {
  /** GET_NODES_BY_PATH: each step of the path, as written, and how many nodes it kept. */
  pathSteps?: { step: string; count: number }[];
}

export interface AlgorithmRunContext {
  selfNode?: SpinalNode<any>;
  execution?: ExecutionMetadata;
  /**
   * How many inputs are wired to the block. One wired input that holds an array and several
   * wired inputs both reach run() as an array; a multi-input algorithm that must tell them
   * apart (e.g. LINK_NODES: [parent, child] vs a lone node list) reads this. Set by the DAG
   * executor; absent when run() is called directly.
   */
  inputCount?: number;
  /** The block's name in its workflow, for messages. Set by the DAG executor. */
  blockName?: string;
  /** Inside FOREACH / FILTER / IF: the runs the block is in, outermost first. Set by the DAG executor. */
  within?: RunStep[];
  /**
   * Keeps a note about this run of the block (see BlockNote). Set by the DAG executor in a traced
   * execution only: a block calls it as `context?.note?.(…)`.
   */
  note?: (note: BlockNote) => void;
}

export type AlgorithmInputs = IAlgorithmInput[];

/**
 * What a block costs when the analysis runs, when that is far more than its neighbours — so a
 * builder says so where the block is chosen, and an assistant avoids it when another block fits.
 *
 * - `high`  it walks a whole part of the graph (every node under its start, at any depth) and
 *           loads each node before keeping any: on a large context, many times what it returns.
 *
 * Absent: an ordinary block, whose cost follows what it is given and what it returns.
 */
export type AlgorithmCostLevel = 'high';

export interface AlgorithmCost {
  readonly level: AlgorithmCostLevel;
  /** Why it costs, one sentence ("walks …"): the English text, translated in the locale bundles. */
  readonly reason: string;
  /**
   * The block that does the same for less, when it fits: its name in the catalog, and when to
   * prefer it ("to go down a few known levels …"). A client names it only if its catalog has it.
   */
  readonly alternative?: { readonly name: string; readonly when: string };
}

export interface AlgorithmDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputs: readonly IAlgorithmInput[];
  readonly outputType: string;
  readonly parameters: AlgorithmParameters;
  /**
   * The catalog category the block is listed under, when it is not the one of its family
   * (see catalog.ts) — e.g. the endpoint blocks of the node family.
   */
  readonly category?: string;
  /**
   * Search keywords: words a user may type that are in neither the label nor the description.
   * Optional in a definition — createAlgorithm merges these with the central ALGORITHM_KEYWORDS
   * map (by name), de-duplicated. Never shown, never a filter.
   */
  readonly keywords?: readonly string[];
  /**
   * How the block behaves when the analysis is replayed at past times (see ReplayBehaviour). A
   * function when it depends on what the block is given — e.g. an HTTP GET reads, a POST acts;
   * `input` is absent when a replay is only being planned. Absent: the block only computes.
   */
  readonly replay?: ReplayBehaviour | ((params: AlgorithmParams, input?: unknown) => ReplayBehaviour | undefined);
  /**
   * How the block behaves in an execution that writes nothing, when that is not what its replay
   * behaviour says (see DryRunBehaviour): `run` for a block that acts outside but changes
   * nothing — PING only checks a machine answers.
   */
  readonly dryRun?: DryRunBehaviour | 'run';
  /** Set on a block that costs far more than its neighbours when it runs (see AlgorithmCost). */
  readonly cost?: AlgorithmCost;
  /**
   * Set on a block kept only so that the analyses saved with it still run: what to use instead.
   * It is not in the catalog, and a save that uses it is refused with this text.
   */
  readonly deprecated?: string;
  run: (
    input: AlgorithmInputValue | AlgorithmInputValue[],
    params?: AlgorithmParams,
    context?: AlgorithmRunContext
  ) => AlgorithmRunResult;
}

/** The block's replay behaviour for these parameters (and input, when known). */
export const replayBehaviourOf = (
  algorithm: AlgorithmDefinition,
  params: AlgorithmParams = {},
  input?: unknown
): ReplayBehaviour | undefined =>
  typeof algorithm.replay === 'function' ? algorithm.replay(params, input) : algorithm.replay;

/**
 * A block that changes the present or acts outside never runs in a replay; one that keeps what the
 * runs learned runs in a catch-up only.
 */
export const isHeldBackInReplay = (behaviour: ReplayBehaviour | undefined, mode?: ReplayMode): boolean =>
  behaviour === 'state' || behaviour === 'external' || (behaviour === 'learn' && mode !== 'write');

/**
 * The block's behaviour in an execution that writes nothing, for these parameters (and input,
 * when known): its own `dryRun`, else what its replay behaviour implies.
 */
export const dryRunBehaviourOf = (
  algorithm: AlgorithmDefinition,
  params: AlgorithmParams = {},
  input?: unknown
): DryRunBehaviour | undefined => {
  if (algorithm.dryRun !== undefined) return algorithm.dryRun === 'run' ? undefined : algorithm.dryRun;
  const replay = replayBehaviourOf(algorithm, params, input);
  if (replay === 'state' || replay === 'external' || replay === 'learn') return 'held';
  if (replay === 'history') return 'listed';
  return undefined;
};

/**
 * Coerces a value into a number for numeric algorithms.
 * Accepts a real number or a numeric string (spinal attribute values come through
 * as strings, e.g. GET_ATTRIBUTE). Throws a clear error for genuinely non-numeric
 * values instead of silently producing NaN.
 */
export const toNumber = (value: unknown, label = 'value'): number => {
  if (typeof value === 'number' && !isNaN(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (!isNaN(n)) return n;
  }
  throw new Error(
    `Expected a number (or numeric string) for ${label}, got ${JSON.stringify(value)}`
  );
};

export const createAlgorithm = (
  definition: AlgorithmDefinition
): AlgorithmDefinition => {
  return Object.freeze({
    ...definition,
    inputs: definition.inputs.map((i) => ({ ...i })),
    parameters: [...definition.parameters],
    // Merge inline keywords with the central map (by name), de-duplicated.
    keywords: Object.freeze([
      ...new Set([...(definition.keywords ?? []), ...(ALGORITHM_KEYWORDS[definition.name] ?? [])]),
    ]),
  });
};

export class AlgorithmRegistry {
  private readonly registry = new Map<string, AlgorithmDefinition>();

  constructor(initialAlgorithms: AlgorithmDefinition[] = []) {
    for (const algorithm of initialAlgorithms) {
      this.register(algorithm);
    }
  }

  register(algorithm: AlgorithmDefinition): this {
    this.registry.set(algorithm.name, createAlgorithm(algorithm));
    return this;
  }

  get(name: string): AlgorithmDefinition {
    const algorithm = this.registry.get(name);
    if (!algorithm) throw new Error(`Algorithm "${name}" not found`);
    return algorithm;
  }

  has(name: string): boolean {
    return this.registry.has(name);
  }

  async execute(
    name: string,
    input: AlgorithmInputValue | AlgorithmInputValue[],
    params?: AlgorithmParams,
    context?: AlgorithmRunContext
  ): AlgorithmRunResult {
    const algorithm = this.get(name);
    return await algorithm.run(input, params, context);
  }

  list(): AlgorithmDefinition[] {
    return [...this.registry.values()];
  }

  toObject(): Record<string, AlgorithmDefinition> {
    const result: Record<string, AlgorithmDefinition> = {};
    for (const [name, algorithm] of this.registry.entries()) {
      result[name] = algorithm;
    }
    return result;
  }
}
