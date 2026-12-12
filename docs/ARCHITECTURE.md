# spinal-model-analysis — Architecture Guide

> A self-contained briefing for a developer (or an AI agent) continuing work on this module: what
> it does, where each part lives, how an analysis is saved and run, and the design decisions
> behind them. The user-facing behaviour is in `README.md`; how to write an analytic is in the
> skill, `.claude/skills/spinal-analysis-workflow/SKILL.md`.

---

## 1. What the module does

`spinal-model-analysis` is the engine of the SpinalCom BOS analytics: an analysis ("analytic") is
a JSON config, stored in the SpinalCom graph as nodes, and run as DAGs of blocks.

1. An analysis **anchors** to one node of the building graph (a building, a floor, a context…).
2. Its **worknode resolver** runs once from the anchor and gives the **work nodes** (every room of
   the floor…). Without a resolver, the anchor is the only work node.
3. For each work node, the **execution workflow** runs (it reads, computes, decides and writes). An
   analysis saved before 3.11.0 may also have an **input workflow**, run just before it, whose named
   registers (`I0`…) it reads; a save refuses both since, and the migration check (§6) merges them.
4. **Triggers** say when it runs: an interval, a CRON schedule, or a change of value (COV) of what a
   block of the execution workflow gives (`blockRef`). They are run by the analysis organ
   (`spinal-organ-analysis`), a separate process.

Every workflow is a DAG of **blocks**; a block runs an **algorithm** of the registry (150 today, see
§11) on the outputs of the blocks wired to its inputs. FOREACH, FILTER and IF are **containers**:
they run a sub-workflow per element, or one branch. A MACRO block runs a **macro**: a workflow defined
once in the BOS and shared by every analysis (§14).

Who uses it:
- **spinal-organ-analysis** runs the Active analyses on their triggers (`executeAnalysis`,
  `executeAnalysisForWorkNode` for COV, `resolveCOVBindings`), and keeps a report of each run.
- **spinal-organ-api-server** serves the builder: the catalog, create / update / patch, execute,
  dry run, simulate, replay, reports, organ assignments.
- **The builder** (`spinal-app-bos-module-analysis`, the « analysis » app of the BOS portal) draws
  the workflows and sends the JSON config to the api-server.

---

## 2. How a run goes

```
executeAnalysis(analysisNode, options)                       AnalysisExecutionService
 ├─ overlap guard: a run of the same analysis in progress → skipped (§7.3)
 ├─ report: kept when options.report asks for it (§10)
 └─ runAnalysis
     ├─ metadata: referenceTime, trigger, errorPolicy, trace, dryRun journal, runCache
     ├─ anchor target  (Anchor ─ANCHOR_NODE_TO_LINKED_NODE_RELATION→ target)
     ├─ work nodes     = output of the resolver's output block (§7.2), toWorkNodes()
     ├─ input + execution DAGs, read once for the whole run
     └─ runWithConcurrency(work nodes, analysis concurrency)   (BOUNDED 10 by default)
          └─ per work node:
               input workflow     → registers (I0, I1, …)   (analyses saved before 3.11.0 only)
               execution workflow → outputs, keyed by block name
               failures (errorPolicy "continue"): blockFailures, each with its place (`within`)
```

`executeAnalysisForWorkNode(analysisNode, workNode, options)` is the same on one work node, without
the resolver: what a COV trigger runs when the model it watches changes.

---

## 3. File map

### `src/algorithms/`

| File | What it holds |
|------|---------------|
| `definitions/core.ts` | `AlgorithmDefinition` (name, description, `inputs`, `outputType`, `parameters`, `category`, `keywords`, `replay`, `dryRun`, `run`), `AlgorithmRegistry`, `createAlgorithm`, `ExecutionMetadata` and `AlgorithmRunContext` (what `run()` is given), `RunCache` / `createRunCache`, the replay and dry-run behaviours, `toNumber`. |
| `definitions/*.algorithms.ts` | The blocks, one array per family: node, node.attributes, timeseries, predictive, ipmvp, number, boolean, string, conversion, list, object, flow-control, register, ticket, excel, mail, http, network. |
| `definitions/nodePath.ts` | The path language of GET_NODES_BY_PATH (`parseNodePath`, `followNodePath`). |
| `definitions/regex.ts` | Regexes written in parameters: `compileRegex`, `parameterRegex`, and the property match shared by FILTER_NODE / FIND_NODE / GET_NODE_CHILD / GET_NODE_PARENT / FIND_IN_CONTEXT (`infoMatches`). |
| `definitions/history.ts` | Reading and writing an endpoint's timeseries, for replays (`valueAt`, points written at past times). |
| `definitions/learning.ts` | The arithmetic of the predictive-maintenance blocks, no dependency: regular buckets (`resample`, `periodsOf`: durations or calendar months), line fits (least squares, Theil–Sen), robust scores, and the learned models — `learnBaseline` (normal value and spread per hour of the week, incremental, forgetting, clamped) and `learnRegression` (expected behaviour, from weighted sums XᵀX, Xᵀy; bounded to a period and with lag sums for an IPMVP baseline), their JSON form and `readModel`. |
| `definitions/predictive.algorithms.ts` | The `PREDICTIVE` family: trend, forecast, time before a limit, anomaly scores, learning, and the models kept in an attribute (`LOAD_PREDICTIVE_MODEL`, `SAVE_PREDICTIVE_MODEL`); also TIMESERIES_RESAMPLE, listed with the timeseries. |
| `definitions/energy.ts` | The arithmetic of the energy and IPMVP blocks, no dependency: energy per interval from an index or a power (`consumptionPerInterval`), degree-days, the calendar (weekdays, French public holidays from Easter), Student's t, the baseline's statistics (`baselineStatistics`: R², CV(RMSE), NMBE, standard errors, lag-1 autocorrelation from sums), the savings ledger (`trackSavings`, `ledgerRows`) and its uncertainty (`savingsSummary`, ASHRAE Guideline 14). Months as intervals come from `periodsOf` (learning.ts). |
| `definitions/ipmvp.algorithms.ts` | The `ENERGY` family: TIMESERIES_CONSUMPTION, TIMESERIES_DEGREE_DAYS, TIMESERIES_DAY_TYPE, IPMVP_LEARN_BASELINE (a `learnRegression` bounded to its period, with `ipmvp` and lag sums), IPMVP_BASELINE_STATISTICS, IPMVP_ADJUSTED_BASELINE, IPMVP_TRACK_SAVINGS, IPMVP_SAVINGS. |
| `definitions/macro.algorithms.ts` | The `MACRO` family: MACRO (run by the executor), and MACRO_INPUT / MACRO_PARAMETER, which give, inside a macro, what its caller wired and set (§14). |
| `definitions/keywords.ts` | Search keywords per block (synonyms a user may type; never shown). |
| `algorithms.ts` | `ALGORITHM_DEFINITIONS` (all families) and the shared `ALGORITHM_REGISTRY`. |
| `catalog.ts` | `getAlgorithmCatalog(locale)`: the blocks grouped by user-facing category, localized — what the api-server's `/algorithms` serves. |

### `src/services/`

| File | Class / exports | Purpose |
|------|-----------------|---------|
| `AnalyticNodeManagerService.ts` | `AnalyticNodeManagerService` | Graph CRUD: contexts, analysis nodes and their mandatory sub-nodes, settings stored as attributes (concurrency, status, errorPolicy, reports, revision `lastUpdate`), `getAnalyticDetails` (graph → JSON config), deletion. |
| `WorkflowBlockManagerService.ts` | `WorkflowBlockManagerService` | Block nodes: create, wire (`addDependency`, `addEdge`), update, `loadWorkflowDAG` (graph → in-memory DAG). |
| `AnalysisFactoryService.ts` | `AnalysisFactoryService` | JSON → graph: `validateConfig`, `createFromJSON`, `updateFromJSON` (full replace, restored on failure), `patchAnalysis`. |
| `WorkflowExecutionService.ts` | `WorkflowExecutionService` | The DAG executor: topological order, error policy, containers, registers, `parameterInputs`, replay / dry-run hold-backs, traces. |
| `AnalysisExecutionService.ts` | `AnalysisExecutionService`, `tryStartRun`, `AnalysisRunSkippedError` | A run of an analysis: metadata, overlap guard, report, anchor, resolver, work nodes. |
| `AnalysisTriggerService.ts` | `AnalysisTriggerService` | Trigger configs, and COV binding: the work nodes (`resolveCOVWorkNodes`) and the models to bind (`resolveCOVBindings`). |
| `AnalysisReplayService.ts` | `AnalysisReplayService` | Running an analysis again at past times (§9). |
| `AnalysisSimulationService.ts` | `AnalysisSimulationService`, `AnalysisConfigError` | Running a config that is not created, writing nothing (§8). |
| `AnalysisReportService.ts` | `AnalysisReportService` | The reports each analysis keeps (§10). |
| `AnalysisMigrationService.ts` | `AnalysisMigrationService`, `RENAMED_ALGORITHMS` | The stored analytics `validateConfig` would now refuse, and the fixes that make them pass (§6). |
| `AnalysisMacroService.ts` | `AnalysisMacroService`, `MacroConfigError`, `MacroInUseError` | The macros of a BOS: create, save again, rename, delete, who calls one, what a change would break (§14). |
| `macroLibrary.ts` | `loadMacroCatalog`, `resolveMacroNode`, `graphsOf`, `MacroCatalog` | Where the macros are in a graph, how a block finds the one it calls, each macro's signature. |
| `macroInterface.ts` | `macroInputOf`, `macroParameterOf`, `inDeclaredOrder` | A macro's inputs and parameters, read from its MACRO_INPUT / MACRO_PARAMETER blocks — by the save, the load and the two blocks. |
| `AnalysisExportService.ts` | `AnalysisExportService`, `AnalysisImportError` | An analysis as a bundle for another BOS, and its import on other nodes (§15). |
| `AnalysisAssignmentService.ts` | assignment functions | Which analyses each organ runs: a file per organ in the hub, `/etc/Organs/Analysis/<ORGAN_NAME>` (opt-in load splitting). |
| `concurrency.ts` | `runWithConcurrency`, `withKeyLock`, `loadForEachNode`, `NODE_LOAD_CONCURRENCY` | Ordered dispatch (SEQUENTIAL / BOUNDED / FULL), per-key locks for check-then-write blocks, bounded hub loads. |
| `flowTypes.ts` | `areFlowTypesCompatible`, `flowTypeKey` | The builder's rule for which output may feed which input (§6). |
| `parameterValues.ts` | `coerceParameterValue` | A block's output converted to the type of the parameter it gives. |
| `workNodes.ts` | `toWorkNodes`, `resolverOutputBlock` | The resolver's output block, and its output as work nodes. |
| `cronSchedule.ts` | `cronScheduledTime`, `cronTimesBetween` | CRON read like the organ's `cron` jobs: the time a live run stands for, every run of a replayed period. |
| `serialization.ts` | `serializeExecutionResult`, `compactValue` | Results made JSON-safe (nodes, models, Excel handles, cycles) and shortened. |
| `mailer.ts` | | SEND_MAIL's account: the organ's SMTP environment, never the analytic. |
| `SingletonTimeSeries.ts`, `utils.ts` | | Timeseries service singleton; logging, value parsing, attribute text. |

### Other folders

| Folder | What it holds |
|--------|---------------|
| `src/constants/` | Node types and relation names of each part of an analysis (`analysisNode`, `analysisAnchor`, `analysisWorknodeResolver`, `analysisInput`, `analysisExecutionWorkflow`, `analysisTrigger` with `TRIGGER_TYPE` and the trigger forms, `analysisReports`, `analysisWorkflowBlock` with the container slots, `analysisMacro`), the settings' attribute names and defaults. |
| `src/interfaces/` | `IAnalysisConfigJSON` (the JSON config), `IMacroConfigJSON` (a macro, its signature), `IWorkflowBlock` (in-memory DAG), `IAlgorithmInput`, `IAlgorithmParameter`, `IExecutionReport`. |
| `src/i18n/` | Block labels and descriptions in English and French (`localizeAlgorithm`). |
| `scripts/` | `build-skill-reference.cjs` (the skill's block reference, and the block list of §11), `pack-skill.cjs` (the skill zip to share). |
| `.claude/skills/spinal-analysis-workflow/` | The skill: `SKILL.md`, the generated block reference, tested example analytics, `scripts/validate.cjs`. |
| `test/` | `node --test` suites, run against `dist/`. |

### Entry point (`src/index.ts`)

Singletons built on the shared registry: `spinalAnalyticNodeManagerService`,
`spinalWorkflowBlockManagerService`, `spinalWorkflowExecutionService`, `spinalAnalysisExecutionService`,
`spinalAnalysisFactoryService`, `spinalAnalysisTriggerService`, `spinalAnalysisReplayService`,
`spinalAnalysisReportService`, `spinalAnalysisSimulationService`, `spinalAnalysisMigrationService`,
`spinalAnalysisMacroService`, `spinalAnalysisExportService`; the classes, types, constants,
catalog and `VERSION`.

---

## 4. Graph structure

```
Context (analysisContext)
  └─ Analysis (analysisNode)          settings as attributes: concurrency, status, errorPolicy, reports, lastUpdate
       ├─ Anchor ──→ target node      (any node of the building, linked, never owned)
       ├─ WorknodeResolver            info.outputBlockId: the resolver's output block, when the config names it
       │    └─ blocks…
       ├─ Input                       └─ blocks…
       ├─ ExecutionWorkflow           └─ blocks…
       ├─ Trigger                     attribute triggerConfig / triggers: the trigger configs, as JSON
       ├─ Output                      placeholder, unused
       └─ ExecutionReports            (outside the context) the report slots, §10

MacroContext (analysisMacroContext, one per graph)        §14
  └─ Macro (analysisMacro)            info: description, signature (JSON), usedMacros, lastUpdate
       └─ Body (analysisMacroBody)    info: revision, outputBlockId
            └─ blocks…                like a workflow's
```

An analysis node also keeps `info.usedMacros`: the ids of the macros its blocks call.

An update (`updateFromJSON`) removes and rebuilds the mandatory sub-nodes (all but the reports),
and bumps `lastUpdate`: the organ sets the analysis up again on its next sync.

### Blocks

A block is a node of type `workflowBlockNode`. Its info:

| Field | Content |
|-------|---------|
| `name` | The config's `ref`. |
| `algorithmName` | The registry key. |
| `parameters` | JSON string: the static parameters. |
| `inputBlockIds` | JSON array: the block ids wired to its inputs, by slot. `__WORK_NODE__` for `$node`, `__ITEM_<itemRef>__` for an iteration element. A container also lists, after its slot 0, the outer blocks its sub-workflow reads (ordering only). |
| `orderBlockIds` | JSON array: `after` — blocks to wait for, no data. |
| `parameterBlockIds` | JSON object: parameter name → the block whose output gives it (`parameterInputs`). |
| `registerAs` | The register the block's output is stored under (saved before 3.11.0 only). |
| `foreachItemRef`, `foreachConcurrency`, `foreachOutputBlockId` | FOREACH / FILTER. |
| `ifThenOutputBlockId`, `ifElseOutputBlockId` | IF. |
| `macroId`, `macroName`, `macroInputNames` | MACRO: the macro node's id (a renamed macro is still the one called), its name at the save, and the macro input each entry of `inputBlockIds` feeds. |

Relations: a root block (no input, or only `$node`) hangs off its workflow node, a dependent block
off its source blocks (`hasworkflowBlockNode`); a container's sub-blocks hang off it through one
relation per slot (`foreachHas…`, `ifThenHas…`, `ifElseHas…`). Edges never cross scopes:
`loadWorkflowDAG` pulls every edge target into the DAG it loads.

---

## 5. The JSON config

`IAnalysisConfigJSON` (`src/interfaces/IAnalysisConfigJSON.ts`); the skill shows it in use.

```json
{
  "contextName": "Confort", "analysisName": "Température moyenne par étage", "description": "…",
  "anchorNodeId": "…", "status": "Inactive", "errorPolicy": "continue",
  "concurrency": { "mode": "BOUNDED", "limit": 10 },
  "reports": { "keep": 5, "keepFailed": 5, "detailed": false },
  "triggers": [{ "id": "hourly", "type": "CRON", "cronExpression": "0 * * * *" }],
  "worknodeResolver": { "outputRef": "Floors", "blocks": [ … ] },
  "executionWorkflow": { "blocks": [ … ] }
}
```

A block:

| Field | |
|-------|-|
| `ref` | Its name, unique in its workflow; what other blocks wire to. |
| `algorithmName` | A block of the catalog. |
| `inputs` | Refs, by input slot: a block, `$node` (the work node — the anchor in the resolver), or the `itemRef` of an enclosing FOREACH / FILTER. Sub-blocks may read any block of an enclosing scope. |
| `parameters` | Static values, by exact name. |
| `parameterInputs` | Parameter name → ref whose output gives it at each run; the static value is the fallback when it gives nothing. Not for a parameter declared `dynamic: false`. |
| `after` | Refs to wait for, without data. |
| `registerAs` | Refused since 3.11.0 (registers are gone: wire blocks directly). An analysis saved before still stores the output in a register. |
| `itemRef`, `subWorkflow { outputRef, blocks }`, `concurrency` | FOREACH / FILTER (FILTER's output block gives a boolean). A FOREACH runs SEQUENTIAL unless its `concurrency` says otherwise. |
| `thenWorkflow`, `elseWorkflow` `{ outputRef, blocks }` | IF, on the boolean of its first input. |
| `macro`, `macroInputs` | MACRO: the macro's name, and input name → ref. A MACRO block has no `inputs`; the macro's parameters go in `parameters` / `parameterInputs`. |

`worknodeResolver.outputRef` names the top-level block whose output is the list of work nodes (§7.2).

---

## 6. Saving: `AnalysisFactoryService`

`validateConfig(config)` returns every error, without touching the graph; `createFromJSON` and
`updateFromJSON` refuse a config it rejects (the simulation runs it too, so a simulation refuses
what a creation refuses). It checks:

- **Names and refs**: context and analysis names; duplicate refs; every input, `after` and
  `parameterInputs` ref resolves (block, `$node`, itemRef); an `itemRef` is not a block ref; a
  container has its sub-workflow(s) and their `outputRef`.
- **Parameters**, against the algorithm's declaration: unknown name (with « did you mean »),
  required left empty, a value outside `options`, text where a number or a boolean is expected.
- **Parameter formats** (`IAlgorithmParameter.format`): a static `regex` must compile (with the
  block's static `regexFlags`), a `nodePath` must be readable. The message is the one the block
  would fail with at every run: `executionWorkflow.Rooms: invalid "regex" /(/: …`.
- **Inputs**: every required input wired; no more inputs than declared unless the last one is
  variadic; each wired output of a type the input takes — the builder's rule, in `flowTypes.ts`:
  the same type, `any` on either side, or a list into `any[]`. `$node` gives `SpinalNode`, an
  iteration element and a container give `any`; a type no block of the module uses is accepted. A
  node given to a parameter (`parameterInputs`) is refused. Errors name the block, the input's
  position and both types.
- **The resolver's output**: `outputRef` names a top-level block of the resolver; without it, the
  resolver may have one last block only (one no other block waits for — a block read from inside a
  container counts as waited for, since the build orders the container after it).
- **MACRO blocks**, against the macros given (`validateConfig(config, { macros })`; the saves read
  those of the graph, `validateConfigIn` too): the macro exists, each `macroInputs` entry is an input
  of the macro fed by a type it takes, every required input is wired, and its parameters as any
  block's. Its output has the type of the macro's output block. Without `macros`, only its refs.
  MACRO_INPUT and MACRO_PARAMETER are refused outside a macro.
- **Triggers, concurrency, status, errorPolicy, reports.**

The build (`populateAnalysis` → `buildWorkflow` per workflow):
1. Create the block nodes: root blocks under the workflow node, the others as orphans.
2. Build the containers' sub-workflows (after every block of the scope exists, so a sub-block may
   read a block declared later), recording the outer refs each subtree reads.
3. Wire inputs (`addDependency`, by slot; `$node` and itemRefs only in `inputBlockIds`).
4. Order each container after the outer blocks its sub-workflow reads (`applyContainerDeps`).
5. Store `after`, `parameterInputs` and, for the resolver, `outputBlockId`.

A MACRO block is wired like any other: its `macroInputs` are laid out as ordered inputs
(`withOrderedMacroInputs`) and their names kept beside (`applyMacroCall`). The ids of the macros the
analysis calls are written on its node (`usedMacros`).

A failed create removes what it built (and a context it created); a failed update restores the
analysis from a snapshot taken before (`snapshotAnalysis` / `restoreSnapshot`).

`getAnalyticDetails` is the way back: graph → config, round-trippable (container ordering deps
are not emitted as inputs; the resolver's `outputRef` is).

**Migration check** (`AnalysisMigrationService`): the checks above grow stricter over versions, and
an analysis saved before keeps running until someone saves it again — then it is refused.
`checkConfig` runs `validateConfig` on a stored config and proposes fixes that keep the runs as they
were (`effect: "none"`) or say what to look at (`"check"`): a renamed block (`RENAMED_ALGORITHMS` —
add the old name there when a block is renamed), inputs a block never read moved to `after`, unknown
parameters removed, the resolver's `outputRef` set to the block the runs used, and (3.11.0) the input
workflow merged into the execution workflow, registers replaced by links, a COV on a register moved
to the block it held (`registerMigration.ts`, run first). It walks the workflows
with the scope `validateConfig` uses (its `outputTypeOf` / `canFeed` are public for it), then
validates the fixed config: what remains is left to a person. `scripts/check-analytics.cjs` runs it
from the command line on a BOS's API.

---

## 7. Running

### 7.1 The DAG executor (`WorkflowExecutionService.executeDAG`)

- `$node` is pre-seeded; blocks run in topological order (inputs, `after`, parameter sources).
- **Error policy** — `continue` (default): a failed block and what depends on it are skipped,
  recorded in `failures`; independent branches go on. `stop`: the first error aborts the work node.
  The resolver always runs `stop`.
- **Containers**: FOREACH / FILTER run their sub-workflow per element (`runWithConcurrency`, in the
  block's concurrency, results in input order), IF one branch. A run gets a copy of the outputs
  and registers so far; a register set in an IF branch is kept after it, one set in an iteration is
  not. Failures inside are passed up with their place (`within`: element index and label, branch).
- **Registers** (analyses saved before 3.11.0): `registerAs` stores an output; FETCH_INPUT_REGISTER
  reads one.
- **parameterInputs**: `resolveParameters` converts the source block's output to the parameter's
  type (`coerceParameterValue`); no value keeps the static one.
- **Replay and dry run hold-backs**: a block whose behaviour is `state` / `external` does not run
  in a replay; one that writes does not run in a dry run (§8, §9).
- **Traces** (`metadata.trace`): what the blocks inside the containers gave, per run, bounded;
  and the blocks' notes (`blockNotes`, e.g. GET_NODES_BY_PATH's count per step).

`AlgorithmRunContext` gives `run()` the work node, the execution metadata (and through it the run
cache), the number of wired inputs, the block's name and its place — and, traced, `note()`.

### 7.2 The worknode resolver's output

`resolverOutputBlock(dag)` (`workNodes.ts`), shared by the run and by COV binding: the block the
config names (`outputRef`, stored as `outputBlockId`), else the block no other block depends on.
An analysis saved before 3.5.0 with several such blocks keeps running on the last of them in the
order `getAnalyticDetails` lists the blocks (the order the graph holds them, the same at every run);
saving it again needs an `outputRef`. `toWorkNodes` flattens lists, keeps a node once, and refuses
anything but nodes.

### 7.3 One run at a time per analysis

The organ fires a trigger without waiting for the run it started before. `executeAnalysis` /
`executeAnalysisForWorkNode` take an in-process lock (`tryStartRun`, keyed by the analysis node id):

- a run on all the work nodes overlaps any run of the same analysis;
- a COV run on one work node overlaps a full run, or a run on the same work node; runs on two
  different work nodes go on side by side.

A run that would overlap does not happen: its report (when asked for) has the status `skipped` and
the error `skipped: the previous run is still in progress`, and `AnalysisRunSkippedError` is thrown
with that message. Dry runs and replays do not take the lock. The lock is per process: the organ
and the api-server do not see each other's runs.

### 7.4 Per-run cache

Each run gets a `RunCache` (`metadata.runCache`): values computed once and shared by every block of
the run, every work node and iteration — the first call computes, the calls meanwhile wait for it,
a failure is forgotten. CREATE_TICKET finds its ticket context and process through it, once per run
instead of once per FOREACH element.

### 7.5 Loads from the hub

A block given a list of nodes (GET_NODE_CHILDREN, GET_NODE_PARENTS, FIND_IN_CONTEXT, each level of
GET_NODES_BY_PATH) loads `NODE_LOAD_CONCURRENCY` (20) nodes at a time (`loadForEachNode`), output
in input order. GET_NODES_BY_PATH loads only the named relations of the nodes kept at each step.

---

## 8. Triggers

`TRIGGER_TYPE`: `INTERVAL_TIME` (`intervalTimeMs`), `CRON` (`cronExpression`), `COV` (`blockRef`,
optional `threshold`); `id` is a label. A COV's `blockRef` is a top-level block of the execution
workflow, or `$node`, that gives an endpoint node (its current value is watched), a value model or an
attribute model; the blocks it depends on must only read (checked on save). A COV saved before 3.11.0
names an input register (`inputRegister`) instead; `getTriggerConfig` gives a `blockRef` trigger an
`inputRegister` equal to it, so an organ that only reads that field keeps binding. They are stored as JSON on the Trigger node;
`TRIGGER_TYPE_DEFINITIONS` describes their fields for a builder form.

The organ (spinal-organ-analysis, not in this repository) syncs every `UPDATE_ANALYTIC_QUEUE_TIMER`:
it sets up the Active analyses assigned to it (all of them when its assignment is off), again when
their `lastUpdate` changes, and stops the others. Per trigger:
- INTERVAL_TIME: `setInterval` → `executeAnalysis`;
- CRON: a `cron` job → `executeAnalysis`, its reference time the slot it fired for
  (`cronScheduledTime`), so a replay of the slot lands on the same point;
- COV: `resolveCOVWorkNodes` (anchor → resolver), then `resolveCOVBindings` runs, on each work node,
  only the named block and the blocks it depends on (`upstreamBlocks`, in `covTarget.ts`), writing
  nothing (a dry run), and takes the model of what it gave (`bindableModelOf`: an endpoint node's
  current value, or the model given); the organ binds it. A trigger saved with a register runs the
  input workflow instead. A change beyond the threshold runs `executeAnalysisForWorkNode` on that
  work node. Each sync binds new work nodes and unbinds the ones gone.

## 9. Runs that write nothing, and replays

- **Dry run** — `executeAnalysis(node, { dryRun: true })`: blocks whose dry-run behaviour is `held`
  (derived from `replay`: `state` / `external`) do not run and report what they would have been
  given; `listed` blocks (timeseries writes) only list their points (`result.dryRun.writes`).
- **Simulation** — `spinalAnalysisSimulationService.simulate(config, { anchorTarget })`: the config is
  built by the same factory in a private graph never sent to the hub, run as a dry run, then
  removed from `SpinalGraphService`'s index.
- **Replay** — `spinalAnalysisReplayService`: every time the CRON / INTERVAL_TIME triggers would have
  fired between two dates, the analysis runs with that reference time. `preview` writes nothing and
  lists the points; `write` writes them, overwriting the same points when run again. Blocks
  declare their `replay` behaviour: `history` (dated points), `state` and `external` (never run),
  `present` (today's value, a warning), `rewind` (ENDPOINT_NODE_CURRENT_VALUE reads the history).
  At most 2 000 runs; COV triggers cannot be replayed; the graph is today's.

## 10. Reports

`AnalysisReportService` keeps, per analysis, its last `keep` runs and its last `keepFailed` runs in
error or partial (5 and 5; 0 to 50), in a fixed set of slots under the analysis (relation
`analysisNodeHasanalysisExecutionReports`, outside its context; kept by an update). Each slot holds a
small summary and, behind a pointer loaded on demand, the report, shrunk to about 100 kB
(`REPORT_LIMITS`). Statuses: `success`, `partial`, `error`, and `skipped` (a run that did not happen,
§7.3 — `keepFailed` does not count it). `executeAnalysis(node, { report: { kind, name } })` keeps the
report of the run, whether it runs, throws or is skipped; saving never fails the run. `detailed`
also traces the organ's runs. A dry run and a replay keep nothing.

---

## 11. The algorithm catalog

- **Definition** (`createAlgorithm`): `inputs` (`IAlgorithmInput`: `name`, `types`, `required`,
  `variadic` on the last one), `outputType`, `parameters` (`IAlgorithmParameter`: `type`,
  `required`, `options`, `default` — documentation, `run()` applies it —, `multiline`,
  `dynamic: false` for a parameter that must stay static, `format` for one checked on save:
  `regex`, `regexFlags`, `nodePath`), `replay` / `dryRun` behaviours, `category` when not its
  family's, `keywords`.
- **Catalog** (`catalog.ts`): the families map to user-facing categories (`ALGORITHM_CATEGORIES`),
  localized by `src/i18n` (a missing French text falls back to English).
- **Skill reference**: `npm run build` generates `.claude/skills/…/reference/blocks.md` and one file
  per category from the built catalog, and the list below.

<!-- catalog:start — generated by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->
163 blocks in 16 categories, spinal-model-analysis 3.12.0:

| Category | Blocks |
|---|---|
| Nodes & graph (`NODE`) | `FIRST_NODE`, `MERGE_NODES`, `GET_CONTEXT`, `GET_NODE_SERVER_ID`, `GET_NODE_BY_SERVER_ID`, `SET_NODE_INFO`, `SET_NODE_INFO_PARAM`, `GET_NODE_CHILDREN`, `GET_NODE_PARENTS`, `FIND_IN_CONTEXT`, `GET_NODE_INFO`, `GET_NODE_CHILD`, `GET_NODES_BY_PATH`, `GET_NODE_PARENT`, `FILTER_NODE`, `FIND_NODE`, `CREATE_NODE`, `LINK_NODES`, `UNLINK_NODES`, `SHARE_VALUE`, `CURRENT_NODE` |
| Attributes (`NODE_ATTRIBUTES`) | `GET_ATTRIBUTE`, `SET_ATTRIBUTE`, `SET_ATTRIBUTE_PARAM`, `GET_ALL_ATTRIBUTES`, `GET_ATTRIBUTE_MODEL`, `GET_ALL_ATTRIBUTE_MODELS` |
| Endpoints (`ENDPOINT`) | `ENDPOINT_NODE_CURRENT_VALUE`, `ENDPOINT_NODE_CURRENT_VALUE_MODEL`, `SET_ENDPOINT_VALUE`, `SET_ENDPOINT_VALUE_PARAM`, `PUSH_ENDPOINT_VALUE` |
| Timeseries (`TIMESERIES`) | `GENERATE_TIMESTAMPS`, `GET_ENDPOINT_TIMESERIES`, `TIMESERIES_FIRST`, `TIMESERIES_LAST`, `TIMESERIES_DELTA`, `TIMESERIES_FILTER_RANGE`, `TIMESERIES_DESPIKE`, `TIMESERIES_TIME_WEIGHTED_AVERAGE`, `TIMESERIES_MIN`, `TIMESERIES_MAX`, `TIMESERIES_AVERAGE`, `TIMESERIES_SUM`, `TIMESERIES_COUNT`, `INSERT_TIMESERIES`, `TIMESERIES_RESAMPLE` |
| Predictive maintenance (`PREDICTIVE`) | `TIMESERIES_TREND`, `TIMESERIES_FORECAST`, `TIMESERIES_TIME_TO_THRESHOLD`, `TIMESERIES_ANOMALY_SCORE`, `LOAD_PREDICTIVE_MODEL`, `SAVE_PREDICTIVE_MODEL`, `LEARN_BASELINE`, `LEARN_REGRESSION`, `MODEL_ANOMALY_SCORE`, `MODEL_EXPECTED_VALUE` |
| Energy & savings (IPMVP) (`ENERGY`) | `TIMESERIES_CONSUMPTION`, `TIMESERIES_DEGREE_DAYS`, `TIMESERIES_DAY_TYPE`, `IPMVP_LEARN_BASELINE`, `IPMVP_BASELINE_STATISTICS`, `IPMVP_ADJUSTED_BASELINE`, `IPMVP_TRACK_SAVINGS`, `IPMVP_SAVINGS` |
| Numbers (`NUMBER`) | `COPY_FIRST_NUMBER`, `SUM_NUMBERS`, `COMPACT_NUMBERS`, `SUBTRACT`, `RANDOM_NUMBER`, `CONSTANT_NUMBER`, `ADD_PARAM`, `SUBTRACT_PARAM`, `MULTIPLY_PARAM`, `DIVIDE_PARAM`, `POLYNOMIAL`, `AVERAGE_NUMBERS`, `MIN_NUMBERS`, `MAX_NUMBERS`, `ROUND`, `ABS`, `CLAMP` |
| Logic & comparison (`BOOLEAN`) | `GREATER_THAN`, `LESS_THAN`, `BETWEEN`, `NOT_BETWEEN`, `DIFFERENCE_THRESHOLD`, `AND`, `OR`, `NOT`, `EXISTS`, `EQUALS`, `EQUALS_PARAM`, `MATCHES_REGEX` |
| Text & conversion (`TEXT`) | `PARSE_NUMBER`, `BOOLEAN_TO_NUMBER`, `NUMBER_TO_BOOLEAN`, `FORMAT_STRING` |
| Lists (`LIST`) | `CREATE_LIST`, `LIST_PUSH`, `LIST_PUSH_PARAM`, `LIST_POP`, `LIST_SHIFT`, `LIST_UNSHIFT`, `LIST_CONCAT`, `LIST_GET`, `LIST_LENGTH`, `LIST_INCLUDES`, `LIST_INDEX_OF`, `LIST_SLICE`, `LIST_REVERSE`, `LIST_FLATTEN`, `LIST_UNIQUE`, `COUNT` |
| Objects (JSON) (`OBJECT`) | `CREATE_OBJECT`, `GET_PROPERTY`, `SET_PROPERTY`, `SET_PROPERTY_DYNAMIC`, `DELETE_PROPERTY`, `MERGE_OBJECTS`, `HAS_PROPERTY`, `GET_KEYS` |
| Flow & execution (`FLOW`) | `DELAY`, `IF`, `LOG`, `GET_EXECUTION_REFERENCE_TIME`, `GET_CURRENT_DATE`, `GET_EXECUTION_TRIGGER_TYPE`, `GET_EXECUTION_TRIGGER_ID`, `GET_EXECUTION_TRIGGER_BLOCK`, `GET_EXECUTION_TRIGGER_THRESHOLD`, `ELEMENT`, `FOREACH`, `FILTER`, `ALERT_DEBOUNCE`, `ALERT_STATE` |
| Macros (`MACRO`) | `MACRO`, `MACRO_INPUT`, `MACRO_PARAMETER` |
| Tickets (`TICKET`) | `CREATE_TICKET`, `GET_TICKETS_FROM_NODE`, `MOVE_TICKET_TO_NEXT_STEP` |
| Excel (`EXCEL`) | `LOAD_EXCEL`, `GET_EXCEL_VARIABLES`, `GET_EXCEL_SHEETS`, `GET_EXCEL_CELL`, `GET_EXCEL_COLUMN`, `GET_EXCEL_RANGE`, `GET_EXCEL_ROWS`, `COLUMNS_TO_TIMESERIES`, `SET_EXCEL_VARIABLES`, `SET_EXCEL_CELLS`, `SET_EXCEL_RANGE`, `SET_EXCEL_COMMENTS`, `ADD_EXCEL_SHEET`, `RENAME_EXCEL_SHEET`, `DELETE_EXCEL_SHEET`, `SAVE_EXCEL_TO_NODE`, `EXCEL_TO_BASE64` |
| Mail & network (`COMMUNICATION`) | `CURL_REQUEST`, `SEND_MAIL`, `PING`, `SEND_WEBHOOK` |
<!-- catalog:end -->

Blocks the executor runs itself: FOREACH, FILTER and IF (containers), MACRO (§14), and FETCH_INPUT_REGISTER (reads a
register). A block with `deprecated` is not in the catalog and a save refuses it, but the analyses
saved with it still run: SET_INPUT_REGISTER (passes its input on, `registerAs` stores it),
FETCH_INPUT_REGISTER and GET_EXECUTION_TRIGGER_INPUT_REGISTER (registers, gone in 3.11.0).
CURRENT_NODE and ELEMENT remain for old configs (`$node` and the `itemRef` replace them).

### Adding a block

1. Add its `createAlgorithm({...})` to the array of its family in `src/algorithms/definitions/`
   (a new family: export the array, add it to `ALGORITHM_DEFINITIONS` and to `FAMILY_CATEGORIES`).
2. Declare its inputs and output with the types the other blocks use, so saves check its wiring;
   mark regex or path parameters with `format`; set `replay` when it writes or reads the present.
3. Use `parameterRegex` for a regex from a parameter, `loadForEachNode` for loads over a list,
   `withKeyLock` for a check-then-write, `context.execution.runCache` for a lookup the same in every
   iteration.
4. Add its French label and texts to `src/i18n/fr.ts`, keywords if users would search other words.
5. `npm test` (it rebuilds `dist/`, the declarations and the skill reference); bump `package.json`
   when blocks change.

---

## 12. Design decisions and gotchas

- **Orphan blocks.** Dependent blocks are created unattached and parented to their source block by
  `addDependency`; parenting them to the workflow node too caused double parenting.
- **`$node` and itemRefs are virtual ids** (`__WORK_NODE__`, `__ITEM_<ref>__`): no edge, pre-seeded
  in the outputs.
- **Container ordering.** A container that reads outer blocks from inside lists them after its slot
  0; `getAnalyticDetails` does not emit them, or a re-import would wire them twice.
- **Outputs by name.** `executionOutputs` is keyed by block name, not id; only top-level blocks.
- **Info fields are JSON strings** (`parameters`, `inputBlockIds`…): spinal models of plain values.
- **The resolver fails fast** and its output is never "the anchor" by accident: nothing gives no
  work node.
- **Check-then-write under parallel iterations**: get-or-create blocks (CREATE_NODE, CREATE_TICKET
  with `ifExists`, LINK_NODES…) serialize per key with `withKeyLock`.
- **Mail credentials** come from the organ's environment, never from an analytic.
- **The connector keeps every model it loads**: reports reuse fixed slots rather than creating a
  model per run.

## 13. Build, test, package

- Dependencies: `spinalcom-utils i` (the `spinal*` packages come from `spinalDependencies`).
- `npm run build`: stamps `src/version.ts` from `package.json`, `tsc` to `dist/` and `declarations/`
  (ES2015, CommonJS, strict), generates the skill reference and this guide's block list, packs
  `dist/skill/spinal-analysis-workflow.zip`. The generated files are committed.
- `npm test`: builds, then `node --test test/*.test.js` against `dist/`. Tests run the real factory,
  executor and graph in memory; `test/helpers.js` swaps blocks for stand-ins where a test needs it.

---

## 14. Macros

A macro is a workflow defined once in a BOS (`IMacroConfigJSON`: `name`, `description`, `outputRef`,
`blocks`) and run by the MACRO blocks that call it. Its interface is read from its own top-level
blocks — MACRO_INPUT (an input: `name`, `type`, `optional`, `position`) and MACRO_PARAMETER (a
parameter: `name`, `type`, `default`, `choices`, `required`) — by `macroInterface.ts`, the one reading
the save, the load and the two blocks share.

**Stored** (`constants/analysisMacro.ts`, graph in §4): one macro context per graph; a macro node
keeps its `signature` (`IMacroSignature`: inputs, parameters, output type, `writes`, `uses` — what a
MACRO block is checked against, written at each save) and `usedMacros`; its blocks hang under a body
node, built by the factory like a workflow (`buildMacroBody`). `AnalysisMacroService.writeBody` builds
the new body first, attaches it, then drops the old one: a load meanwhile reads a whole body.

**Found** (`macroLibrary.ts`): a MACRO block keeps the macro node's id. `resolveMacroNode` gives the
node when the process knows it, else looks for it in the macros of the graph the workflow hangs from
(`graphsOf`), else of the process's graph (`SpinalGraphService.getGraph`, which the organ sets). A
graph that is given is the only one read: two BOS in one process never mix. A deleted macro is
marked (`info.deleted`), so a process that still holds the node reads it as gone.

**Loaded** with the workflow that calls it: `loadWorkflowDAG` gives each MACRO block its macro as it
is now (`block.macro.definition`: blocks, output block, inputs, parameters), the macros it calls in
turn included — each read once per load, nothing kept between loads, so a saved macro is what the
next run reads. A macro that cannot be loaded (deleted, a cycle) leaves `block.macro.error`.

**Run** (`executeMacro`): the macro's blocks run in a context of their own — no block of the caller,
the same work node and execution metadata. What the block wired is bound by input name
(`macroInputNames`), its parameters resolved like any block's (`resolveParameters`, static or given
by a block); MACRO_INPUT and MACRO_PARAMETER read them from `AlgorithmRunContext.macro`. Failures
inside go up with the macro as their place (`RunStep.macro`), traces too. When the macro's output
block gave nothing, the MACRO block gives nothing: held when a replay or a run that writes nothing
held the output block or a block before it, skipped otherwise — and its dependents are skipped. Macros
nest up to `MAX_MACRO_DEPTH`; a macro that would call itself, directly or through others, is refused
at save (`validateMacro`).

**Read back** (`macroCallToConfig`): the call by the macro's current name, its inputs by name in the
macro's order. What it gives to an input or parameter the macro no longer has is left out, the block
still waiting for its source (`after`). A macro that is gone: the call as saved.

**Changed.** `checkMacroChange` validates each caller's stored config against the macro's signature
as it would become, and reports what is new compared to now. `touchCallers` bumps `lastUpdate` on the
analyses bound on a change of value that reach the macro, so the organ binds them again.

## 15. Export and import between BOS

`AnalysisExportService` (the README shows the bundle). Export: `getAnalyticDetails`, the closure of
the macros called (`getMacroConfig`), and the targets — the anchor, and every parameter whose
`format` is `serverId` or `contextName`, in the analysis and in the macros, each with the places
that hold it (`uses`: workflow or macro, path of refs, parameter). A node is described by
`describeNode`: ids, name, type and, for up to four of its contexts, the nodes from the context down
to it (`getParentsInContext`); analysis and macro contexts are left out (an anchor is linked in its
analysis's context).

Plan: the bundle's macros are checked in call order against this BOS's library plus those before
them (`validateMacro`, `macroSignature`), the analysis with `validateConfig`; a macro is `same` when
its blocks and output are the same as the stored one's. `findCandidates` walks each path of a node
down from the contexts of the same name (`getChildrenInContext`, same name and type at each step);
a candidate with the description's own id is the very node (`by: "staticId"`).

Import: targets are written back where `uses` say (`applyParameter`), macros are created in call
order — a `different` one under a new name by default, the calls to it rewritten (`renameCalls`) —
then `createFromJSON`. A failure removes the macros this import created.

