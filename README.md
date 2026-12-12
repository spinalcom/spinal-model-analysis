# spinal-model-analysis
Describe and register the models necessary for the whole analysis stack

## Architecture

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the module as the code stands: how an analysis
is saved and run, the file map, the graph structure, and the design decisions. The schematics below
give the first picture:
- **Analytic Global Architecture**: [View Schematic](docs/schematics/Analytic_global_architecture.pdf)
- **Analytic Input documentation**: [View Schematic](docs/schematics/Analytic_input_architecture.pdf)
- **Analytic Config Documentation**: [View Schematic](docs/schematics/Analytic_config_architecture.pdf)
- **Analytic Organ Workflow**: [View Schematic](docs/schematics/Analytic_organ_workflow.pdf)
- **Analytic Execution**: [View Schematic](docs/schematics/Analytic_exec.pdf)

## API Documentation
https://spinalcom.github.io/spinal-model-analysis/

## Assistant skill

`.claude/skills/spinal-analysis-workflow` teaches an AI assistant (Claude) to write analytics for this
module and load them into the builder. Claude Code uses it when working in this repository.

For someone who only has the builder — for example Claude in Chrome's side panel next to the BOS —
share `dist/skill/spinal-analysis-workflow.zip`, made by `npm run build`: add it to the Claude account's
skills (an organisation admin can share it with every member). Share it again after each release: it
describes the blocks of the version it was built from, and the builder's canvas shows, bottom left, the
version a BOS runs (« Module d'analyse … »). Bump the version in `package.json` when blocks change, so the
two can be compared.

## Checks on save

`validateConfig` — run by every create, update and simulation — refuses a config with its reasons,
each naming the block (`executionWorkflow.Too hot: …`). Besides refs, parameter names, choices and
types, it checks:

- **Inputs.** Every required input is wired, and no more inputs than the block takes (unless its
  last input takes several). Each input is fed an output of a type it takes, with the builder's rule:
  the same type, `any` on either side, or a list into `any[]` — e.g. a `SpinalNode[]` into an input
  that takes one `SpinalNode` is refused. `$node` is a `SpinalNode`; a FOREACH / FILTER / IF output
  and an iteration element are `any`; a type no block of the module uses is accepted. A node cannot
  give a parameter (`parameterInputs`).

  ```
  executionWorkflow.Sensor: GET_NODE_CHILD's input 1 "node" takes SpinalNode, but "Rooms" gives SpinalNode[]
  executionWorkflow.Value: ENDPOINT_NODE_CURRENT_VALUE's input 1 "endpoint" (SpinalNode) is not wired
  ```
- **Regexes.** A static parameter declared as a regex (`format: "regex"` in the catalog: `regex`,
  `regexFilter`, `pattern`), regex flags or a GET_NODES_BY_PATH path must be valid. The message is
  the one the block fails with at run time, when the regex comes from a block:
  `GET_NODE_CHILDREN: invalid "regex" /(/: Invalid regular expression: /(/: Unterminated group`.
- **The work node resolver's output** (below).

An analysis saved by an older version that breaks one of these rules keeps running as before; it is
refused when it is saved again, with the reason. The migration check (below) lists them beforehand.

## COV triggers: what they watch

Since 3.11.0 a COV trigger names the block whose value it watches — `{ "type": "COV", "blockRef":
"Sensor", "threshold": 0.5 }` — instead of an input register: a top-level block of the execution
workflow (or `"$node"`) that gives an endpoint node (its current value is watched),
ENDPOINT_NODE_CURRENT_VALUE_MODEL or GET_ATTRIBUTE_MODEL. To bind each work node, the organ runs only
that block and the blocks it depends on, writing nothing; a save refuses a block that depends on one
that writes or acts, or that gives a value that cannot be watched (a number, a list…). The input
workflow and its registers are gone with it: an analysis saved with them still runs and binds, and the
migration check below moves it to one execution workflow.

## Migration check

Which stored analytics a save would now refuse, and the change that makes each one pass — before
someone opens one in the builder and cannot save it. Nothing is written: the fixed config is for a
person to review, then save.

- `spinalAnalysisMigrationService.checkConfig(config, { locale })` — one config, pure.
- `checkStoredAnalytics(graph, { locale, contexts })` / `checkStoredAnalytic(analysisNode)` — the
  analytics as `getAnalyticDetails` reads them. api-server: `GET /api/v1/analysis/migration-check`
  (`?contextId=`, `?locale=fr`) and `GET /api/v1/analysis/analytics/:id/migration-check`.
- `node scripts/check-analytics.cjs <API URL | file.json> [--token T] [--out DIR] [--json]` — the
  same check run by this build of the module on another BOS's analytics (read through its API):
  what an upgrade to this version would refuse, before the upgrade.

Each analytic gets a verdict — `ok`, `fixable` (the fixes make it pass), `manual` (`remainingErrors`
need a person), `unreadable` — with its `errors`, its `fixes` and the `fixedConfig`. A fix is
proposed only when its effect on the runs is known, and says so (`effect`): `none` (the analytic runs
exactly as before) or `check` (the block may now receive something else):

| Refusal | Fix | Effect |
|---|---|---|
| A block renamed (`LOAD_EXCEL_TEMPLATE` → `LOAD_EXCEL`, `RENAMED_ALGORITHMS`) | the new name | none |
| Inputs past the ones a block takes | unwired, kept in `after` so the block still waits for them | none |
| The last, optional input fed a type it does not take | unwired, kept in `after` | check (none for CURL_REQUEST's `curl`, which falls back on its parameter) |
| A parameter the block does not declare | renamed when only its case differs (check), else removed (none) | |
| `parameterInputs` naming a parameter the block does not have | unbound, its source kept in `after` | none |
| Several last blocks in the resolver, no `outputRef` | `outputRef` = the last of them, the one the runs used | none |
| `outputRef` on the input / execution workflow | removed (ignored by the runs) | none |
| A trigger number written as text (`"30000"`) | the number | none |
| An input workflow (refused since 3.11.0) | its blocks go first in the execution workflow (a ref both have is renamed in the input blocks) | none |
| A register read (FETCH_INPUT_REGISTER), set (SET_INPUT_REGISTER, `registerAs`) | a direct link from what the register held; SET_INPUT_REGISTER replaced by its input; `registerAs` removed | none |
| A COV trigger on a register (`inputRegister`) | `blockRef` = the block whose value the register was given | none |
| GET_EXECUTION_TRIGGER_INPUT_REGISTER | GET_EXECUTION_TRIGGER_BLOCK (gives the watched block's ref) | check |

Anything else — a required input of the wrong type, a block that no longer exists, a required
parameter left empty, a register set inside a FOREACH / IF and read after it, or set in two places —
is left to a person. On BOS-DEMO (3.7.0): « Test CurL » (the work node wired
into CURL_REQUEST) and « Building Excel Report » (LOAD_EXCEL_TEMPLATE) are `fixable`, the 8 others `ok`.

FILTER_NODE, FIND_NODE, GET_NODE_CHILD, GET_NODE_PARENT and FIND_IN_CONTEXT match a number or a
boolean by its text (`level` = 2 matches `^2$`); they used to skip it.

## The work node resolver's output

The work nodes are the output of one block of the resolver: the one `worknodeResolver.outputRef`
names, as a sub-workflow names its output, or else the one block no other block uses.

```json
"worknodeResolver": { "outputRef": "Floors", "blocks": [
  { "ref": "Floors", "algorithmName": "GET_NODES_BY_PATH", "inputs": ["$node"], "parameters": { "path": "hasGeographicFloor" } },
  { "ref": "Wings", "algorithmName": "GET_NODES_BY_PATH", "inputs": ["$node"], "parameters": { "path": "hasWing" } }
] }
```

Several blocks used by no other and no `outputRef` are refused on save. A block read from inside a
FOREACH / FILTER / IF is used by it. `outputRef` is stored on the resolver node (`outputBlockId`) and
`getAnalyticDetails` gives it back. An analysis saved before 3.5.0 with several last blocks keeps
running on the last of them, in the order `getAnalyticDetails` lists them.

## Overlapping runs

A trigger that fires while a run of the same analysis is still in progress, in the same process, is
skipped: an interval shorter than the run, a CRON slot while the night's run goes on. A run on all
the work nodes is skipped while any run of the analysis goes on; a COV run on one work node is
skipped beside a full run or a run on the same work node, but runs beside a run on another work
node. The skipped run's report has the status `skipped` and the error
`skipped: the previous run is still in progress`; `executeAnalysis` throws `AnalysisRunSkippedError`
with that message. Dry runs and replays are never skipped, and do not hold back other runs.

## Alerts that notify once

An analytic runs at every trigger: an IF on a condition that holds sends its mail, ticket or webhook
at every run. `ALERT_DEBOUNCE` `[condition, node]` keeps, per node and alert, whether the alert is
raised, and is true only when to notify:

- **raised** — after `raiseAfter` runs in a row with the condition true (default 1);
- **cleared** — after `clearAfter` runs with it false, when `notifyOnClear` (and only if the raise was
  notified);
- **reminder** — every `repeatEvery` (`"1d"`) while it lasts;
- `cooldown` (`"1h"`) — the least time between two notifications: a flapping condition notifies once,
  and a raise it postpones is notified when it is over, if the alert still holds.

The state is a small JSON in an attribute of the node (« Alertes analytiques » / `alertName`), written
only when it changes. A simulation or a dry run computes from the stored state and writes nothing; a
replay does not run the block (`replay: "state"`, `dryRun: "run"`). `ALERT_STATE` gives
`{ active, since, event, lastNotified }`, `event` being what this run notified — also in a simulation.
The logic is `stepAlert` (pure, exported).

`SEND_WEBHOOK` posts to a chat webhook (`format` text: `{"text": message}` — Teams, Slack, Mattermost,
Google Chat; `textField` "content" for Discord) or JSON to any service (`format` json: a JSON template
filled with JSON values, or the first input as the body). Errors and dry runs never show the URL past
its host (it holds the webhook's secret). Example: the skill's `room-overheat-alert-once.json`.

## Going down several levels

GET_NODES_BY_PATH reaches nodes several levels away in one block, following a path, one step per line:

```
hasGeographicFloor [name ~ ^Étage 2$]
hasGeographicRoom [type = geographicRoom] [name ~ ^Bureau]
hasBimObject
```

A step is the relation to follow (its exact name, `/regex/`, or `*` for all; `^` in front to go up
to the parents) and filters: `[type = X]`, `[<info key> = value]`, `!=`, `~ regex`, `!~ regex`, and
`[first]` to keep the first node only. At each level, only the named relations of the nodes kept so
far are loaded, and filters apply before the next step: never more than the equivalent chain of
GET_NODE_CHILDREN, and far less than FIND_IN_CONTEXT, which loads everything under its start.
`contextName` follows only the relations of a context; `output: "first"` gives one node.

### Costly blocks

A block that costs far more than its neighbours when it runs says so in its definition, and the
catalog serves it (`cost`, translated like the rest):

```json
"cost": {
  "level": "high",
  "reason": "walks the whole context under its start node, at any depth, and loads every node before filtering",
  "alternative": { "name": "GET_NODES_BY_PATH", "when": "to go down a few known levels (floors, rooms, equipment…): …" }
}
```

`level` is `high` for a block that walks a whole part of the graph and loads each node before keeping
any: today FIND_IN_CONTEXT only. `alternative` names a block of the catalog that does the same for less
when it fits. Blocks without `cost` are ordinary. The builder marks costly blocks in its palette and
parameters panel, and the skill's block reference says it on their line.

## Parameters given by blocks

Any parameter of any block can take its value from another block at each run, instead of a fixed
value. In the JSON config, `parameterInputs` maps a parameter name to a ref, the same refs as `inputs`
(a block, an `itemRef`, `$node`):

```json
{ "ref": "Ticket", "algorithmName": "CREATE_TICKET", "inputs": ["equipment", "row"],
  "parameters": { "contextName": "Maintenance", "processName": "Général", "ifExists": "reuse" },
  "parameterInputs": { "processName": "Process of the row" } }
```

- **The value.** The block's output is converted to the parameter's declared type: a number (or a
  numeric text), true / false, or a text (a list of values is joined by ", ", an object becomes JSON).
  A parameter with choices must get one of them. Otherwise the block fails, with the parameter named.
- **The fallback.** When the output is null, undefined or blank, the static value of `parameters`
  applies. A required parameter given by a block may be left out of `parameters`.
- **Order.** The block runs after the blocks that give its parameters, and is skipped when one of
  them failed, as for an input.
- **Static only.** A parameter declared with `dynamic: false` cannot be given by a block: one read
  before any run (FETCH_INPUT_REGISTER's `registerName`, for the analyses saved before 3.11.0).

In the graph, the sources are stored on the block node as `parameterBlockIds`, and
`getAnalyticDetails` gives `parameterInputs` back.

## Macros

A macro is a workflow defined once in the BOS and called from any analysis — in its resolver or its
execution workflow, inside a FOREACH / FILTER / IF, or from another macro. Saving a macro again
changes what every block that calls it runs, at their next run: the analyses are not saved again.

```json
{ "name": "Moyenne d'un endpoint", "description": "…", "outputRef": "Moyenne", "blocks": [
  { "ref": "Nœud", "algorithmName": "MACRO_INPUT", "parameters": { "name": "Nœud", "type": "SpinalNode" } },
  { "ref": "Heures", "algorithmName": "MACRO_PARAMETER", "parameters": { "name": "heures", "type": "number", "default": "24" } },
  { "ref": "Endpoint", "algorithmName": "GET_NODE_CHILD", "inputs": ["Nœud"], "parameters": { "regex": "^hasBmsEndpoint$", "regexFilter": "Température" } },
  { "ref": "Série", "algorithmName": "GET_ENDPOINT_TIMESERIES", "inputs": ["Endpoint"], "parameterInputs": { "lastHours": "Heures" } },
  { "ref": "Moyenne", "algorithmName": "TIMESERIES_AVERAGE", "inputs": ["Série"] }
] }
```

called by:

```json
{ "ref": "Moyenne 24 h", "algorithmName": "MACRO", "macro": "Moyenne d'un endpoint",
  "macroInputs": { "Nœud": "$node" }, "parameters": { "heures": 24 } }
```

- **Its interface is its own blocks.** Each top-level `MACRO_INPUT` is an input (its `name`, `type`,
  `optional`, `position` on the block); each `MACRO_PARAMETER` a parameter (`name`, `type`, `default`,
  `choices`, `required`). `outputRef` names the block whose output is the MACRO block's — optional when
  one block only is used by no other.
- **A call wires by name.** `macroInputs` maps an input name to a ref (a block, `$node`, an `itemRef`);
  the macro's parameters go in `parameters`, or `parameterInputs` for one a block gives. A MACRO block
  has no `inputs`. By name, so a macro whose inputs are reordered, or that gains an optional one,
  changes nothing for its callers.
- **A scope of its own.** The macro's blocks read its inputs, its parameters and the work node
  (`$node`), never the blocks around the MACRO block. Macros nest (16 deep at most); a macro that
  would end up calling itself is refused.
- **Checked on save.** `validateConfig(config, { macros })` checks a MACRO block against its macro:
  an unknown macro or input, a required input not wired, a link of the wrong type, the parameters as
  any block's. `createFromJSON` / `updateFromJSON` read the macros of the graph themselves;
  `validateConfigIn(config, graph)` does the same without saving. A MACRO block's output has the type
  of the macro's output block, so what it feeds is checked too.
- **When it runs.** A block of the macro that fails is reported with the macro as its place
  (`within: [{ blockName, macro }]`); the MACRO block then gives nothing and what waits for it is
  skipped. In a run that writes nothing the macro's blocks that write are held, like any block. A
  traced run keeps what the macro's blocks gave (`subWorkflows`, with `macro`).

`spinalAnalysisMacroService` keeps the library: `listMacros(graph)`, `createMacro`, `updateMacro`
(a new name is followed by the blocks that call it), `deleteMacro` (refused while it is called, unless
`force`), `getMacroConfig`, `getMacroUsage` (the analyses and macros that call it), and
`checkMacroChange(graph, macroNode, config)`: what saving a config over the macro would break in its
callers — an input it now requires, a link whose type no longer fits — before it is saved.

**When a macro's interface changes.** What a call gives to an input or a parameter the macro no
longer has is no longer read: the analysis reads back without it (the block still waits for what fed
it, as `after`) and saves as before. An input the macro now requires fails the calls that do not wire
it — at their next run, with a message that says so, and at their next save; the migration check
lists them.

In the graph: a context `AnalysisMacros` (type `analysisMacroContext`) holds the macro nodes; each has
one body node holding its blocks like a workflow. An update builds a new body, then swaps. A MACRO
block keeps the macro node's id, so a rename costs nothing; analysis nodes and macro nodes keep the
ids of the macros they call (`info.usedMacros`).

## Export and import between BOS

`spinalAnalysisExportService` takes an analysis from one BOS to another.

- `exportAnalysis(analysisNode, { layout? })` gives a bundle: `{ format: "spinal-analysis-export",
  version, moduleVersion, exportedAt, analysis, macros, targets, layout? }` — the config (Inactive,
  without its id), the macros it calls and those they call, and its **targets**: what the config
  points at in this BOS. A target is the anchor (`kind: "anchor"`), a node named by a server id in a
  parameter (`"node"`) or a context named in a parameter (`"context"`); a node is described by its
  name, type, ids and the names along its path from a context. `layout` is carried as given: the
  builder's canvas layout, with its notes.
- `planImport(bundle, graph)` reads a bundle against the BOS it would be imported in, creating
  nothing: `problems` (not a bundle, a block this module does not know, a config a save refuses),
  `warnings`, for each macro whether this BOS has it (`missing`, `same`, `different`), and for each
  target the nodes that match — found by the same names and types from a context of the same name —
  with a `status`: `matched`, `ambiguous` or `missing`.
- `importAnalysis(bundle, graph, { contextName, analysisName?, targets?, macros?, allowUnresolved? })`
  creates the macros that are missing, then the analysis, Inactive. `targets` says what each target
  is here (a node, or a context name); one left out takes the plan's match when there is exactly one,
  else the import is refused. A macro this BOS already has with other blocks is imported under
  another name (`rename`, the default), or reused, or replaced. What a failed import created is
  removed.

A block's parameter says what it points at with its `format`: `serverId` (GET_NODE_BY_SERVER_ID) or
`contextName` (GET_CONTEXT, FIND_IN_CONTEXT, CREATE_TICKET…). Names of relations, attributes or
processes are the building's vocabulary and are not re-targeted: simulate the analysis after an
import.

## Execution reports

`executeAnalysis(node, metadata)` returns, per work node, the outputs of the top-level blocks
(`executionOutputs`) and the blocks that failed or were skipped (`blockFailures`).

- **Inside loops.** A failure inside a FOREACH / FILTER / IF says where it happened, in `within`: the
  element's index and a short label of it (a node's name), or the IF branch, for each level. For
  example: `Par étage #2 « Étage 2 » › Par salle #2 « Salle 202 »` (`describeFailurePlace`).
- **Traced runs.** With `metadata.trace`, each work node also gets `subWorkflows`: per FOREACH /
  FILTER / IF, its runs (the element, or the branch taken), with what each block inside gave. Nested
  loops are kept in the run they ran in. A FOREACH keeps its first 50 runs, plus up to 50 more where a
  block failed; set the limit with `trace: { maxRuns }`. Every failure stays in `blockFailures`.
- **Block notes.** A traced work node also gets `blockNotes`: what blocks said about their run besides
  their output (`AlgorithmRunContext.note`), with the block and its place (`within`). GET_NODES_BY_PATH
  notes each step of its path and how many nodes it kept (`pathSteps`: `hasGeographicFloor` 2 →
  `hasGeographicRoom [name ~ ^Bureau]` 4): what tells a path that finds too much from one that stops
  early. Inside a loop, as many runs as the trace keeps.
- **Cost.** Tracing is off by default. A scheduled run reports to no one, and a trace would hold the
  outputs in memory until the run ends. A replay never traces.

The api-server's `POST /api/v1/analysis/analytics/:id/execute` traces, unless its body says
`"trace": false`. The builder's « Exécuter » and « Simuler » show the result on every block, inside
loops too. `serializeExecutionResult` makes it JSON-safe.

## Running without writing

An execution can run on the building's real nodes and write nothing.
- **A dry run of an analysis.** Call `executeAnalysis(node, { dryRun: true })`.
- **A simulation of a config that is not created.** Call `spinalAnalysisSimulationService.simulate(config, { anchorTarget })`.

In both:

- **What does not run.** A block runs unless it writes. Its `dryRun` behaviour (derived from
  `replay`, see `dryRunBehaviourOf`) says so:
  - `held`: a block that changes data (attributes, current values, nodes, links, files) or acts
    outside (mails, tickets, HTTP other than GET) does not run. Its failure, reason `dryRun`, gives
    what it would have received: its input, made JSON-safe and short, and its parameters. What
    depends on it is skipped.
  - `listed`: PUSH_ENDPOINT_VALUE and INSERT_TIMESERIES run but only list their points, in
    `result.dryRun.writes`.
  - PING and an HTTP GET run: they change nothing.
- **Inside loops.** A block held back inside a FOREACH has its place in `within`, and so do the
  points listed.
- **Not kept.** A dry run is never saved in the analysis's history, and cannot be a replay.
- **A simulation.** It is built by the same factory as a creation, so it gives the same checks and
  the same errors (`AnalysisConfigError.errors`). The build happens in a private graph that is never
  sent to the hub. The anchor is not linked: the target is given to the run, so the building's node
  is not touched. Triggers are not checked. Afterwards, the private nodes are removed from
  `SpinalGraphService`'s index.

The api-server serves them at:
- `POST /api/v1/analysis/simulate`: the config, with `anchorNodeId` as a server id;
- `POST /api/v1/analysis/analytics/:id/dry-run`.

The builder's « Simuler » simulates the canvas as it is; « Exécuter » runs the saved version for real.

## Execution history

`spinalAnalysisReportService` keeps reports of an analysis's runs, so they can be read later: who ran
it (the organ on a trigger, or the API), when, how long it took, its status, and what it gave.

- **What is kept.** Each analysis keeps its last `keep` runs, plus its last `keepFailed` runs in error
  or partial (`reports` in the config: 5 and 5 by default, 0 to 50). An error stays readable after
  newer runs. A skipped run (see « Overlapping runs ») is kept among the last runs, never as a failed one. `detailed: true` also traces the organ's runs (their FOREACH / FILTER / IF, 20 runs per
  loop).
- **Who saves.** `executeAnalysis(node, { report: { kind, name } })` saves the run's report, whether it
  runs, throws or is skipped. Saving never fails the run. The organ passes `{ kind: 'organ', name: ORGAN_NAME }`;
  the api-server's execute route passes `{ kind: 'api' }`. A replay saves nothing.
- **Where.** The reports are stored in the graph, under the analysis node (relation
  `analysisNodeHasanalysisExecutionReports`, outside its context). An update of the analysis keeps
  them; each report records the analysis's revision, so `outdated` marks a run of an older version.
- **Size.** Reports are stored in a fixed set of slots, at most `keep + keepFailed`, overwritten in
  place. A process does not create a new model per run: the connector keeps every model it loads, and
  the hub keeps every model it receives. Each slot holds a small summary, and the report behind a
  pointer that is loaded only when the report is read. A report is shrunk to about 100 kB
  (`REPORT_LIMITS`):
  - failing work nodes are kept first, up to 50 work nodes;
  - long arrays are stored as `{ _truncatedArray: { length, items } }`, and long texts are cut;
  - if the report is still too big, traces, outputs and extra failures are dropped;
  - `trimmed` lists what was left out.
- **Reading.**
  - `listReports(node)` returns the summaries, newest first, without loading any report;
  - `getReport(node, id)` returns one report in full;
  - `getLatestSummary(node)` returns the newest summary;
  - `clearReports(node)` empties the history.

The api-server serves them at `/api/v1/analysis/analytics/:id/reports` (list, `/:reportId`, `DELETE`)
and `/api/v1/analysis/contexts/:id/analytics/reports/latest`. The builder's « Historique » button
shows them, and each analysis card shows its last run.

## Replaying the past

`spinalAnalysisReplayService` runs an analysis again at past times: every time its CRON / INTERVAL_TIME
triggers would have fired between two dates, it runs as if it were that time. The run's
`referenceTime` is that time, so `GET_ENDPOINT_TIMESERIES` reads the window before it, and
`PUSH_ENDPOINT_VALUE` dates its point at it. Example: an hourly "consumption of the past hour" analytic,
replayed over the last 3 days, writes the 72 points it would have written.

- `planReplay(node, { from, to })`: the runs, the blocks that behave differently, and the problems.
  It runs nothing.
- `replay(node, { from, to, mode })`: runs the replay and resolves at the end. `startReplay` /
  `getReplayJob` / `cancelReplay` do the same in the background, for an HTTP API.
- **Modes.** `preview` writes nothing and lists the points a catch-up would write. `write` writes
  them; replayed again over the same period, it overwrites the same points.
- **Blocks.** Each one declares what it does in a replay (`replay` on its definition, shown in the
  catalog):
  - `history`: writes dated points (runs).
  - `state`: changes the present — attributes, current values, nodes, files. Never runs, and neither
    do its dependents.
  - `external`: mail, HTTP other than GET, tickets, PING. Never runs, and neither do its dependents.
  - `present`: reads something with no history, so every past run gets today's value. A warning.
  - `rewind`: `ENDPOINT_NODE_CURRENT_VALUE` reads the endpoint's timeseries at the run's time.
  - `learn`: `SAVE_PREDICTIVE_MODEL` keeps what the runs learned (a model, an IPMVP ledger), which each
    run only adds to. A catch-up runs it, run after run in time order, so a model created today
    learns from the history the building already has; a preview holds it.
    [docs/VALIDATION.md](docs/VALIDATION.md): a year of IPMVP baseline learned in one catch-up.
- **Live points.** The organ stamps a CRON run with the time it was scheduled for
  (`cronScheduledTime`), not the moment its timer fired, so a catch-up of the same slot overwrites
  the same point. A point written before that change (a few ms after its slot) is found within ±30 s
  and overwritten too, not doubled.
- **Current value.** It moves only when the written point is the newest of the history.
- **Retention.** A point outside the endpoint's history window (its `timeSeries maxDay` attribute,
  category `default`, 2 days by default) is not written, and the result says so.
- **Limits.** A replay works on today's graph: work nodes, attributes and files are today's. COV
  triggers cannot be replayed. INTERVAL_TIME runs fall on whole multiples of the interval.
- **CRON.** Expressions are read with `cron-parser` in the process's time zone, like the organ's
  `cron` jobs. The only difference: the night clocks go back, the replay runs the repeated hour twice;
  the organ runs it once.
- **Load.** At most 2000 runs per replay. The replay yields to the event loop between runs, so a
  server stays responsive.

The api-server serves it at `/api/v1/analysis/analytics/:id/replay` (`plan`, start, poll, cancel), and
the builder's « Rejouer » button, next to « Exécuter », drives it.

## Predictive maintenance

Validated on months of realistic history with a known truth, replayed: see
[docs/VALIDATION.md](docs/VALIDATION.md).

The « Maintenance prédictive » category (`PREDICTIVE`) holds blocks that tell, from the history of a
measure, what comes next. They are plain TypeScript, with no machine-learning library: a run costs what
it reads, and a model is a few kB of JSON.

**On a window, nothing to learn.** They read a series (`GET_ENDPOINT_TIMESERIES`) and give a number.

| Block | Gives |
|---|---|
| `TIMESERIES_RESAMPLE` (listed with the timeseries) | One point per regular interval: mean, min, max, sum, first, last or count. Days start at midnight, weeks on a Monday. |
| `TIMESERIES_TREND` | The slope per hour, day or week. `theil-sen` (default) ignores a few aberrant readings; `least-squares` is the usual line. |
| `TIMESERIES_FORECAST` | The value of the trend `horizon` after the run's time. |
| `TIMESERIES_TIME_TO_THRESHOLD` | Remaining useful life: the time before the trend reaches a limit (`rising` or `falling`). 0 once reached; `maxHorizon` (365) when it is not reached in that time, or the fit is poorer than `minR2`, so that `LESS_THAN` always answers. |
| `TIMESERIES_ANOMALY_SCORE` | How unusual the last readings (`recent`, e.g. `1h`) are next to the rest of the window, in standard deviations: median and MAD by default. |

**Learned models.** A model learns an equipment's normal behaviour run after run, and is kept in an
attribute of a node (category « Maintenance prédictive » by default).

| Block | Does |
|---|---|
| `LEARN_BASELINE` | The usual value and spread of a measure for each hour of the week (default), of the day, or overall. |
| `LEARN_REGRESSION` | An expected-behaviour model: target ≈ a + b₁·measure₁ + … (e.g. a fan's power from its speed), and the usual spread of the residual. |
| `MODEL_ANOMALY_SCORE` | The actual value (a number, or a series) against what the model expects, in standard deviations, signed. 0 while the model does not know yet. |
| `MODEL_EXPECTED_VALUE` | What the model expects now (baseline), or for these measures (regression). |
| `LOAD_PREDICTIVE_MODEL` / `SAVE_PREDICTIVE_MODEL` | Read the model kept in an attribute (null before the first save) / keep it there, written only when it changed. |

- **Learning is incremental.** The points are averaged per `interval` (15 min by default). Only the
  intervals over at the run's time and after the last one learned (`lastDate`) are taken, so a run
  that reads an overlapping window learns nothing twice. Learning night after night gives the same
  model as learning the whole history at once.
- **The models forget slowly.** An interval weighs half as much after `halfLifeDays` (30), so the
  normal follows the seasons. In a baseline, a value more than `clampZ` (4) standard deviations from
  its hour's normal is learned as if it were at that distance, so a fault does not become the norm.
- **Warm-up.** An hour of the week is known after about 10 intervals: 2 to 3 weeks of history at
  15 minutes. Until then the score is 0. The first run learns from whatever its window reads.
- **Training and inference.** Learn in one analytic (every night: `LOAD_PREDICTIVE_MODEL` →
  `LEARN_BASELINE` → `SAVE_PREDICTIVE_MODEL`) and detect in another (every 15 minutes:
  `LOAD_PREDICTIVE_MODEL` → `MODEL_ANOMALY_SCORE`). A model is written at most once per learning run,
  and only when it changed. Both can also live in one analytic: score with the loaded model, then
  learn.
- **History.** An endpoint keeps the days of history its `timeSeries maxDay` attribute (category
  `default`) says, 2 by default. A trend over weeks needs more: set it on the endpoints it reads. A
  learned model does not need it: it keeps what it learned.
- **Simulations and replays.** `SAVE_PREDICTIVE_MODEL` is held in a simulation and never runs in a
  replay; `LOAD_PREDICTIVE_MODEL` reads today's model.
- **Why not TensorFlow.** `@tensorflow/tfjs` has had no release since January 2025 (4.22.0), and the
  prebuilt binaries of `tfjs-node` stop at N-API 8. It would add hundreds of MB to every process that
  loads this module, and training in the organ's event loop would hold back its other analytics. For
  the slow, low-dimensional measures of a building, these statistical models do the job and stay
  explainable. A deep model, if one is ever needed, belongs in a separate service, called with
  `CURL_REQUEST`.

The skill's examples show the four patterns: `endpoint-normal-behaviour-learn` and
`endpoint-anomaly-detect` (a baseline, learned every night and scored every 15 minutes),
`filter-clogging-forecast` (the days before a filter clogs), `fan-expected-power` (a regression, scored
then learned every hour).

## Energy and savings (IPMVP)

The « Énergie et économies (IPMVP) » category (`ENERGY`) measures and verifies energy savings the way
the IPMVP (EVO) and ASHRAE Guideline 14 describe: a **baseline** learned over a reference period says
how the energy depends on its variables (the weather, the working days, a production); applied to the
conditions of the reporting period it gives the **adjusted baseline**, what the building would have used
without the improvement; the **avoided energy** is the adjusted baseline minus what was measured. Plain
TypeScript again: the baseline is a regression learned from sums, one interval at a time, kept as JSON
in an attribute.

**From the building's measures, one point per interval** (a day by default; also `1h`, `1w`, `month`).
An interval is given only when the readings cover it, so the partial days at the edges of a window are
left out and the next run gives them whole.

| Block | Gives |
|---|---|
| `TIMESERIES_CONSUMPTION` | The energy of each interval from a meter: `index` (a counter, each step shared out over its time; a reset counts as a restart from 0) or `power` (integrated: kW gives kWh). |
| `TIMESERIES_DEGREE_DAYS` | Heating (or cooling) degree-days from the outdoor temperature, base 18 °C: from the day's time-weighted mean, `minmax` (Météo-France), or `hourly`. |
| `TIMESERIES_DAY_TYPE` | 1 on working days, 0 otherwise — French public holidays and other days off available; with an `interval`, the number of working days in it. |

**The baseline and the savings.**

| Block | Does |
|---|---|
| `IPMVP_LEARN_BASELINE` | Energy ≈ a + b₁·variable₁ + …, learned only from the intervals wholly within `baselineStart` – `baselineEnd`. Learning every night from the last 2 days gives the model learned at once; after the period it no longer changes. |
| `IPMVP_BASELINE_STATISTICS` | R², adjusted R², RMSE, CV(RMSE), NMBE, each coefficient's standard error and t-statistic, the lag-1 autocorrelation of the residuals, the checks and `valid`. Limits: CV(RMSE) ≤ 15 % and \|NMBE\| ≤ 5 % monthly, 30 % and 10 % for shorter intervals (Guideline 14); R² ≥ 0.75 and \|t\| ≥ 2 (common practice). |
| `IPMVP_ADJUSTED_BASELINE` | Per interval: the adjusted baseline, the measure, or the savings — for a chart or a total over a window. |
| `IPMVP_TRACK_SAVINGS` | A ledger of the reporting period: each interval's adjusted baseline and measure, replaced (never added) when tracked again, so cumulative savings stay right however often it runs. |
| `IPMVP_SAVINGS` | Totals of the ledger: savings, %, adjusted baseline, measure, uncertainty — all, the last interval, this or last month or year. |

- **Options.** B (retrofit isolation, all parameters measured) and C (whole facility): the same
  analytic on a sub-meter of the equipment improved, or on the building's main meters. A (key parameter
  measured, the others stipulated): no baseline regression — e.g. a lighting retrofit, power measured
  before and after, hours agreed: (P before − P after) × hours with `SUBTRACT` and `MULTIPLY_PARAM`. D
  (calibrated simulation) is out of scope.
- **Uncertainty.** Guideline 14, Annex B (Reddy and Claridge): ΔE = t × 1.26 × CV(RMSE) ×
  √((n/n′)·(1 + 2/n′)/m) × adjusted baseline, with n′ = n·(1 − ρ)/(1 + ρ) for the autocorrelation of
  daily or hourly residuals, m the reporting intervals, t Student's t with n − p degrees of freedom.
  The guideline asks for less than 50 % of the savings at 68 % confidence. ρ is told from sums kept
  while learning, so the model keeps no residuals.
- **Non-routine adjustments.** `nonRoutineAdjustment` adds a fixed energy to each interval's adjusted
  baseline (a floor added, a new use); it can come from an attribute through `parameterInputs`.
- **Monthly baselines** need whole months in a window: on the 1st, read the last 35 days, from endpoints
  whose `timeSeries maxDay` keeps them. A daily baseline learns from the last 2 days, every night.
- **Where they are kept.** `LOAD_PREDICTIVE_MODEL` / `SAVE_PREDICTIVE_MODEL` keep the baseline and the
  ledger too (category « IPMVP » in the examples); a ledger of daily intervals grows by about 13 kB a year.

The skill's examples: `ipmvp-baseline-and-savings-track` (every night: the energy of each day, the
degree-days, the working days; learn the baseline over its period, then keep the ledger) and
`ipmvp-savings-report` (every day: cumulative savings in kWh and %, their uncertainty at 90 %, last
month's savings, the baseline's CV(RMSE) and R²).
