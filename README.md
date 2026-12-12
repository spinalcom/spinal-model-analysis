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

Triggers skipped in a row are kept as one report that counts them (`skippedCount`, from `startedAt`
to `finishedAt`): a trigger that fires faster than its run takes one slot, and does not push the
real runs out of the reports kept. `wouldRunOverlap(analysisId, workNodeId?)` tells, without marking
anything, whether a run would be skipped — for a caller that would rather wait: the organ holds a
COV change that arrives during a run and runs it once that run is over, since the change does not
come again. `isAnalysisRunning(analysisId)` tells whether any run of the analysis is in progress.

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

## Run health

The reports are the last few runs in detail. `spinalAnalysisHealthService` tells whether each analysis
runs as it should, from what stays true over months.

- **Run statistics.** Beside its reports, an analysis keeps one small record (`runStats`), rewritten
  at every run that asks for a report — whatever the reports kept, `keep: 0` included: the totals by
  status, the last run, the last success, the last failure and its first error in words, the last
  skip, the last run that wrote something, and its last 60 runs (end, duration, status, work nodes,
  writes). `spinalAnalysisReportService.getRunState(node)` reads it, `resetRunStats(node)` starts over.
- **What a run wrote.** A live run counts how many times its blocks that write ran to their end, by
  kind (`result.effects`, `RunEffects`): `history` (a timeseries point), `state` (a current value, an
  attribute, a node, a link, a file), `external` (a mail, a ticket, an HTTP call that changes
  something), `learn` (a model, a ledger). A block in a FOREACH counts once per element. It says the
  block ran, not what it changed. A dry run and a replay count nothing.
- **Run in progress.** The time a run started is noted while it lasts (`getRunState(node).runningSince`),
  so a run that never ended shows — a block that hangs, or a process that stopped in the middle.
- **The organs' signs of life.** An organ writes a heartbeat in its assignment record at each sync
  (`touchOrganHeartbeat`); `listOrganStatuses()` gives every organ with what it runs and whether it
  is alive (no heartbeat for 4 of its intervals, 2 minutes at least: not alive; an organ that never
  wrote one: unknown).
- **The diagnosis** (`diagnoseRunHealth`, a pure function; thresholds in `HEALTH_THRESHOLDS`). An
  Inactive analysis has no problem. For an Active one, the most serious first:

| Code | Severity | When |
|------|----------|------|
| `stuck` | error | a run is in progress since more than 20 × its longest recent run, and more than 1 h |
| `organ-down` | error | every organ that runs it stopped giving signs of life |
| `unassigned` | error | the organs run only what they are assigned, and none is assigned this analysis |
| `failing` | error | its last run is in error |
| `late` | error | INTERVAL_TIME: no run (or skipped trigger) since 2 intervals plus a grace; CRON: none since its last due time plus the grace. The grace is 2 minutes, or 3 × the 95th percentile of its durations. Nothing is due before its last update or activation, nor while a run is in progress |
| `no-trigger` | warning | it is Active and nothing triggers it |
| `no-work-node` | warning | its last run found no work node |
| `stopped-writing` | warning | its last 3 runs wrote nothing, after at least 3 runs in a row that wrote — an analysis that writes now and then (a ticket on an anomaly) is left alone |
| `partial` | warning | its last run had blocks in error or skipped |
| `overlapping` | warning | 3 triggers or more skipped over its last 10 runs: its runs outlast its interval |
| `never-ran` | info / warning | no run counted yet (a warning when nothing tells since when it should run) |

`checkAnalyses(graph, { contexts? })` gives the health of every analysis — `{ moduleVersion, now,
organs, counts, analytics }`, the most serious first — and `checkAnalysis(node)` of one. Each entry
has its `state` (`ok`, `inactive` or the code of its most serious problem), `severity`, `problems`
(code, message, and the figures behind it in `data`), `schedule` (the time trigger it is expected by,
its last and next due times), `stats`, `durations` (last, average, 95th percentile, max), `runningSince`,
`organs` and `lastReport`. It loads no report and no workflow. The api-server serves it at
`GET /api/v1/analysis/health` (`?contextId=`) and `GET /api/v1/analysis/analytics/:id/health`; the
builder's « Santé des exécutions » shows it.

Limits: the statistics count from the first run after 3.12.0. The organ and the api-server each
rewrite the record: two runs of the same analysis ending at the same moment in two processes can
lose one count. An organ on an older module keeps reports but no statistics: its newest report still
counts as a run, so the analysis is not told late.

## Version history

`spinalAnalysisVersionService` keeps the definition of an analysis at each save, so two saves can be
compared and an earlier one put back.

- **What a version is.** What `getAnalyticDetails` gives right after the save — the workflows, the
  triggers, the settings — without the `status` (Active / Inactive is switched while the analysis
  lives: it is not part of a definition, and a restore never changes it) nor the `analysisId`. The
  anchor is kept beside it: node id, server id, name. Each version has a number (1, 2, 3… per
  analysis, never used twice), its `origin`, the analysis's revision once saved, the module version,
  and — when the caller of the save said — an `author` and a `comment`.
- **When.** `createFromJSON` keeps version 1 (`create`), `updateFromJSON` one per save (`update`), a
  restore one more (`restore`, with `restoredFrom`). An analysis that has no version yet — saved
  before 3.13.0 — gets, at its first update, a `baseline` version first: what was there before, so that
  change too can be compared and undone. A save that changes nothing adds no version. A save that
  fails and is rolled back keeps none. Keeping a version never fails the save: an error is logged.
  Both saves take `{ version: { author, comment } }` (`skip: true` keeps none).
- **Not versions.** `patchAnalysis` — a rename, a setting, the status. A patch shows in the next
  save's version; `diffVersions(node, id, 'current')` compares a version with the analysis as it is
  now, patches included.
- **Where.** Under the analysis node (relation `analysisNodeHasanalysisVersions`, outside its
  context), kept by an update, in a fixed set of at most 20 slots (`MAX_VERSIONS_KEPT`) overwritten in
  place — beyond, the oldest version goes. Each slot holds a small summary, and behind pointers loaded
  on demand the definition and the layout. Same reason as the execution reports: the hub keeps every
  model it receives.
- **The layout.** A client may attach a text of its own to a version (`annotateVersion(node, id,
  { layout })`, at most 1 000 000 characters). The module only stores it. The builder puts its canvas
  layout there after a save — the blocks' places, the groups, the notes — so a restore brings them
  back. `annotateVersion` also sets a `comment` or an `author` afterwards.
- **Comparing.** `diffVersions(node, fromId, toId)` — each a version id, `latest` or `current` —
  gives `settings` (each field that differs, with before and after; the anchor by its name),
  `triggers` (added, removed, changed) and `blocks`, with their `counts` and `identical`. The diff
  itself is `diffAnalysisConfigs(before, after)`, a pure function of two configs:
  - blocks are matched by ref, scope by scope: a workflow, the sub-workflow of a FOREACH / FILTER, the
    `then` and the `else` of an IF. Each change has the `path` of the block: the workflow, then the
    containers it is in;
  - `changed` lists the fields that differ: `algorithmName`, `inputs`, `after`, `parameters.<name>`,
    `parameterInputs.<name>`, `outputRef` (of its sub-workflow), and any other key;
  - a block whose ref alone changed is one `renamed` change (same algorithm, same parameters, as many
    inputs), and the blocks, triggers and output refs that name it are not changed for naming it by
    its new ref;
  - the order of the blocks is no change; a block moved into a container is a removal and an addition;
  - a top-level field the diff does not know is a setting all the same.
- **Restoring.** `restoreVersion(node, id, { author, comment, resolveAnchor })` updates the analysis
  with that version's definition through `updateFromJSON` — the status stays as it is now, the reports
  and the versions are kept — and keeps the result as a new version, so a restore can be undone by
  restoring the version before it. The restored version's layout goes to the new one. It throws, the
  analysis untouched, when today's checks refuse that definition (the errors are in the message) or
  when its anchor node cannot be found: the current anchor when it is the same node, else a node the
  process holds, else what `resolveAnchor(serverId)` loads.
- **Reading.** `listVersions(node)` gives the summaries, newest first, with what changed from the
  version before (`changes`, as counts) and `current` on the version the analysis is at;
  `getVersion(node, id)` one version in full; `clearVersions(node)` empties the history.

The api-server serves it at `/api/v1/analysis/analytics/:id/versions` (list, `/:versionId`,
`/:versionId/diff?from=`, `POST /:versionId/restore`, `PUT /:versionId` to annotate, `DELETE`), and
takes `versionComment` / `versionAuthor` with a save. The builder's « Historique des versions » shows
it.

Limits: 20 versions per analysis. The versions of an analysis start at its first save after 3.13.0.
An update made by a process on an older module keeps no version: the next tracked save then holds
both changes, and no version is `current` in between.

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
