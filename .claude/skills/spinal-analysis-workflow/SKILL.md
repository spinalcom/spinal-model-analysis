---
name: spinal-analysis-workflow
description: Design analytics for a SpinalCom BOS (the spinal-model-analysis module) and load them into the analytics builder web app. Use when the user wants to create, change, explain or debug an analytic / analysis workflow ("analyse", "analytique") — for example "flag the rooms that are too hot", "average the temperature of each floor every hour", "create tickets from an Excel file" — or mentions the analysis module's blocks, triggers, work nodes, the builder's canvas, or replaying an analytic over a past period (« Rejouer », catch-up).
---

# Building a SpinalCom analytic

An analytic is one JSON config. **Write the JSON, validate it, then load it into the builder** — the
builder turns it into blocks and wires on the canvas for the user to review. Do not build a workflow
by clicking blocks and dragging wires in the browser: it is slow, and the builder takes the JSON as is.

## How an analytic runs

1. The **anchor** is one node of the building graph (a building, a floor, a context…), chosen by the user.
2. The **worknodeResolver** runs once, from the anchor, and returns the **work nodes**: the nodes the
   analytic works on (e.g. every room of the floor) — the output of its last block, the one no other
   block uses. Without a resolver the anchor is the only work node.
3. For **each work node**, the **executionWorkflow** runs (it reads, computes, decides and acts).
4. **Triggers** say when all this happens: on a schedule, or when a watched value changes.

In every workflow `$node` is the node it works on: the anchor in the resolver, the current work node
in the executionWorkflow.

## The config

```json
{
  "contextName": "Confort",
  "analysisName": "Température moyenne par étage",
  "description": "What it does, for the next person.",
  "anchorNodeId": "…",
  "status": "Inactive",
  "triggers": [{ "id": "EveryHour", "type": "CRON", "cronExpression": "0 * * * *" }],
  "worknodeResolver": { "blocks": [ … ] },
  "executionWorkflow": { "blocks": [ … ] }
}
```

- `contextName`, `analysisName` — required. The context groups analytics; it is created when missing.
- `anchorNodeId` — the id of the anchor node. Leave it out unless the user gave it: the builder has an
  entity picker for it.
- `status` — `"Inactive"` (default: saved but not running) or `"Active"`. Leave it `Inactive`; the user
  activates it.
- `triggers` — any number of:
  - `{ "type": "INTERVAL_TIME", "intervalTimeMs": 60000 }`
  - `{ "type": "CRON", "cronExpression": "0 * * * *" }`
  - `{ "type": "COV", "blockRef": "Sensor", "threshold": 0.5 }` — runs on a work node when the value
    the block gives changes (by more than `threshold`, optional); see "COV triggers" below. `id` is an
    optional label on any trigger.
- `errorPolicy` — `"continue"` (default: a failed block skips only what depends on it) or `"stop"`.
- `concurrency` — `{ "mode": "BOUNDED", "limit": 10 }` (default), `"FULL"` or `"SEQUENTIAL"`: how many
  work nodes run at once.
- `reports` — `{ "keep": 5, "keepFailed": 5, "detailed": false }` (default): the execution reports kept —
  the last runs, and the last runs in error or partial. `detailed` also keeps, for the organ's runs, what
  the blocks inside loops gave. Leave it out unless the user asks.
- Both workflows are optional; an analytic that does something has an `executionWorkflow`. There is no
  `inputWorkflow` any more (refused since 3.11.0), nor registers (`registerAs`, SET_INPUT_REGISTER,
  FETCH_INPUT_REGISTER): wire blocks to each other directly.
- `worknodeResolver.outputRef` — the ref of the resolver block whose output is the work nodes, as a
  sub-workflow names its output. Needed only when several blocks of the resolver are used by no other
  block: such a resolver is refused on save without it. Prefer a resolver that ends on one block — a
  builder that does not know `outputRef` drops it when the config is pasted.

### A block

```json
{ "ref": "Too hot", "algorithmName": "GREATER_THAN", "inputs": ["Temperature"], "parameters": { "threshold": 26 } }
```

- `ref` — the block's name: unique in its workflow, and what other blocks wire to. It is shown on the
  canvas and in the execution results, so write it for a human ("Rooms with a sensor", not "b3").
- `algorithmName` — a block of the reference, exactly.
- `inputs` — refs, **in the order of the block's inputs**: `"inputs": ["Sensor", "Point"]` wires `Sensor`
  to the first input and `Point` to the second. Besides refs of the same workflow, a ref can be `$node`,
  or the `itemRef` of an enclosing FOREACH / FILTER.
- `parameters` — static settings, by exact name. Numbers as numbers, booleans as booleans.
- `parameterInputs` — parameters given by other blocks: `{ "processName": "Process of the row" }`
  sets `processName` from the output of the `Process of the row` block at each run, converted to the
  parameter's type and checked against its choices. Same refs as `inputs`. The static value in
  `parameters` stays as the fallback when the output is null or blank; a required parameter given this
  way may be left out of `parameters`. Use it when a setting comes from data (an Excel column, an
  attribute, a computed text): any parameter of any block.
- `after` — refs that must run before this block when no data flows between them (rare).

A block whose name ends in `_PARAM` takes its value from a parameter; the same name without it takes
the value from a wire (SET_ATTRIBUTE_PARAM writes a fixed text, SET_ATTRIBUTE writes a computed value).

### Loops and conditions

```json
{ "ref": "Temperatures", "algorithmName": "FOREACH", "inputs": ["Rooms"], "itemRef": "room",
  "subWorkflow": { "outputRef": "Temperature", "blocks": [
    { "ref": "Sensor", "algorithmName": "GET_NODE_CHILD", "inputs": ["room"], "parameters": { "regex": "^hasBmsEndpoint$", "regexFilter": "Temp" } },
    { "ref": "Temperature", "algorithmName": "ENDPOINT_NODE_CURRENT_VALUE", "inputs": ["Sensor"] }
  ] } }
```

- **FOREACH** runs `subWorkflow` once per element of its input list. Inside, the element is wired by
  its `itemRef`. The block outputs the list of what the `outputRef` block returned, in input order.
- **FILTER** is the same shape, but `outputRef` must return a boolean: the output is the input elements
  for which it was true.
- **IF** takes the condition as its first input and has `thenWorkflow` and/or `elseWorkflow`, each
  `{ "outputRef": …, "blocks": [ … ] }`. Leave out a branch that does nothing — never an empty one.
- Blocks inside a container can wire to any block outside it and to the `itemRef` of every enclosing
  loop. An `itemRef` must differ from every block ref. Containers nest.

### Macros

A macro is a workflow kept once in the BOS and called like a block from any analytic. Reach for one
when the same group of blocks would otherwise be written several times, in one analytic or in many:
fixing the macro then fixes every call, at their next run, without saving the analytics again.

```json
{ "name": "Moyenne d'un endpoint", "description": "…", "outputRef": "Moyenne", "blocks": [
  { "ref": "Nœud", "algorithmName": "MACRO_INPUT", "parameters": { "name": "Nœud", "type": "SpinalNode" } },
  { "ref": "Heures", "algorithmName": "MACRO_PARAMETER", "parameters": { "name": "heures", "type": "number", "default": "24" } },
  { "ref": "Endpoint", "algorithmName": "GET_NODE_CHILD", "inputs": ["Nœud"], "parameters": { "regex": "^hasBmsEndpoint$", "regexFilter": "Température" } },
  { "ref": "Série", "algorithmName": "GET_ENDPOINT_TIMESERIES", "inputs": ["Endpoint"], "parameterInputs": { "lastHours": "Heures" } },
  { "ref": "Moyenne", "algorithmName": "TIMESERIES_AVERAGE", "inputs": ["Série"] }
] }
```

- The macro is **not part of the analytic's config**: it is its own JSON, saved in the BOS's macro
  library (see « Loading it into the builder »). Its `name` is unique in the BOS.
- Its inputs and parameters are its own top-level blocks: a `MACRO_INPUT` per input (`name`; `type`
  among any, number, string, boolean, SpinalNode, SpinalNode[], SpinalDateValue[], object, any[];
  `optional`; `position` to order them), a `MACRO_PARAMETER` per parameter (`name`; `type` string,
  number or boolean; `default`; `choices` "a, b, c"; `required`). The other blocks wire to them by
  their ref: an input feeds `inputs`, a parameter usually feeds a `parameterInputs`.
- `outputRef` names the block whose output the call returns. Inside, `$node` is the work node of the
  analytic that calls it; the macro reads nothing else of the caller. A macro can call other macros,
  never itself.

The call, in an analytic (or in another macro):

```json
{ "ref": "Moyenne 24 h", "algorithmName": "MACRO", "macro": "Moyenne d'un endpoint",
  "macroInputs": { "Nœud": "$node" }, "parameters": { "heures": 24 } }
```

`macroInputs` maps each input **name** to a ref — a MACRO block has no `inputs`. The macro's
parameters go in `parameters` (or `parameterInputs`). The save checks the call against the macro:
its name, each input and its type, the parameters. `reference/examples/macro-endpoint-average.json`
and `room-average-with-macro.json` are a macro and an analytic that calls it.

Before adding an input or a parameter to a macro that analytics already call, make it `optional` (or
give the parameter a `default`): a new required input fails every call that does not wire it.
`POST /api/v1/analysis/macros/{id}/check` with the new JSON lists the calls a change would break.

### COV triggers

A COV trigger watches a value and runs the analytic on the work node whose value changed. `blockRef`
names a **top-level block of the executionWorkflow** that gives what to watch:

- the **endpoint node** (e.g. a GET_NODE_CHILD that finds the sensor): its current value is watched;
- ENDPOINT_NODE_CURRENT_VALUE_MODEL or GET_ATTRIBUTE_MODEL (an attribute's changes);
- `"$node"` when the work nodes are the endpoints themselves.

To bind, the organ runs only that block and the blocks it depends on, writing nothing: they must only
read (a block before it that writes is refused on save). The same blocks run again in each COV run, so
the rest of the workflow wires to them as usual. Several COV triggers can tell which one fired with
GET_EXECUTION_TRIGGER_ID (their `id`) or GET_EXECUTION_TRIGGER_BLOCK.

## Method

1. **Pin down the need**: what starts it, which nodes it works on, what it reads, what it decides,
   what it writes. Ask when one of these is unclear — do not fill the gap with a guess.
2. **Learn the building's vocabulary** (next section). Relation names, node types, endpoint names,
   attribute categories and labels are data, different in every building.
3. **Choose the blocks.** Read `reference/blocks.md` (one line per block), then the
   `reference/blocks/<CATEGORY>.md` of the blocks you will use, for their exact inputs and parameters.
   `reference/examples/` holds analytics that are tested to run; start from the closest.
4. **Write the config** to a file — or, working from the browser only, write it out to paste it
   (see « Working from the browser only »).
5. **Validate**: `node scripts/validate.cjs <file.json>` (path relative to this skill). It runs the
   module's own checks — the ones the builder runs on save — and adds warnings for mistakes that only
   show at run time. Fix every error; read every warning. If the module is not on this machine, skip
   this: the builder lists the same errors when saving. The module checks each block's inputs: every
   required input wired, no more than the block takes, and each of a type it takes (`SpinalNode[]`
   into a `SpinalNode` input is refused; `any` passes); and every regex parameter must compile.
6. **Load it into the builder**, let the user look at it, then save (below).
7. **Report**: what it does in one or two sentences, what you assumed, and what it will write.

## The building's vocabulary

Never invent a relation name, a node type, an endpoint name or an attribute. Ask the user, read it in
the builder — « Graphe », on the canvas toolbar, explores the building's graph and gives the exact names
of relations, nodes, types and attributes; the entity picker shows the tree too — or add a LOG block
and run once.

Names that are the same in every SpinalCom BOS:

- Spatial tree — relations `hasGeographicBuilding`, `hasGeographicFloor`, `hasGeographicRoom`,
  `hasGeographicZone`, `hasBimObject` (room → equipment); types `geographicBuilding`,
  `geographicFloor`, `geographicRoom`, `geographicZone`, `BIMObject`.
- BMS network — relations `hasBmsNetwork`, `hasBmsDevice`, `hasBmsEndpointGroup`, `hasBmsEndpoint`;
  types `BmsNetwork`, `BmsDevice`, `BmsEndpointGroup`, `BmsEndpoint`. An endpoint's live value is the
  `currentValue` of its element — read it with ENDPOINT_NODE_CURRENT_VALUE.
- Groups — a group context holds categories (`hasCategory`, type `groupingCategory`), a category its
  groups (`hasGroup`, type `<element type>Group`, e.g. `BIMObjectGroup`), a group its elements
  (`groupHas<element type>`, e.g. `groupHasBIMObject`, `groupHasgeographicRoom`). The BOS keeps an
  element in one group per category.

How a room reaches its endpoints (directly, through an equipment, through control points…) is NOT
standard: find out before writing the path.

## Loading it into the builder

The builder is the "analysis" app of the BOS portal (French interface). Analytics live in contexts;
on a context's page each analytic is a card. **The analytic goes into the context whose page is
open**, whatever `contextName` the file holds — open (or create) the right context first.

- **A new analytic**: « Importer une analyse » opens a dialog. Paste the config in its text area
  (« JSON de l’analyse à importer »); under it, the builder names the analytic and counts its blocks,
  or says why the JSON is wrong. Then press « Importer » (or Ctrl+Entrée). « Choisir un fichier… » in
  the same dialog imports a `.json` file at once. Either way a new card appears first in the list,
  marked « Non enregistré ». An older builder has no dialog: « Importer une analyse » only opens a file
  chooser — then « Créer une analyse », and « Modifier JSON » on the new card.
- **An existing analytic**: the « Modifier JSON » icon of a card opens a text area holding that
  analytic's whole config. Replace its content with yours and press « Enregistrer »; the card is then
  marked « Modification non validée ».

Either way the config is now a **local draft**: nothing is on the server yet. Then:

1. A card has four steps, each with « Modifier »: « Définition de l'entité » (the anchor — the user
   picks it when the config has no `anchorNodeId`), « Worknode resolver », « Construction de
   l'algorithme » (the input and execution workflows, on one canvas) and « Paramétrage du
   déclenchement » (the triggers).
2. Open « Construction de l'algorithme » so the user sees the blocks and wires, and let them check.
3. Save with « Créer l'analyse » (new) or « Valider la modification » (existing). If the server
   refuses, a dialog lists the reasons with the block concerned: fix the JSON and load it again.
   A refusal such as `FILTER block must have "itemRef"` for a FILTER that does have one means the
   builder is an old version that drops the content of FILTER blocks on import: tell the user.
   An analytic saved by an older module can be refused when it is saved again, unchanged (the
   checks grow stricter): the migration check lists those and the fix for each
   (`GET /api/v1/analysis/migration-check?locale=fr`, module 3.8.0 and later). Apply the fix it
   proposes rather than reworking the analytic, and say what it changes (`effect` "check").

Two buttons on the canvas run the analytic on its work nodes:
- **« Simuler » writes nothing.** It runs the canvas as it is, saved or not, on the real nodes. The
  blocks that write or act outside do not run: attributes, current values, nodes, links, files,
  mails, tickets, and HTTP calls other than GET. Their bubble reads « Non exécuté » and gives what
  they would have received. The timeseries blocks only list their points, and « Voir ce qui aurait
  été écrit » lists it all. Use it freely to test an analytic, saved or not.
- **« Exécuter » runs the saved version for real**: the blocks that write do write. It asks first,
  listing those blocks. Run it, or set the analytic Active, only when the user asks.

The recap of either run puts a bubble on each block, inside a FOREACH / FILTER / IF too. An inner block's bubble reads,
for example, « 5 itérations : 4 OK, 1 en erreur ». « Voir les itérations » lists each element (« 2 › 2 »,
« Étage 2 › Salle 202 ») with what the block gave or why it failed. In « Incidents d'exécution », an
error inside a loop names its element. Read these to find which element breaks an analytic.

« Historique », next to « Rejouer », lists the reports the analytic kept: the last 5 runs and the last 5
in error or partial, by default. Each run is shown with its date, who ran it (the organ and its trigger,
or « Exécuter ») and its status; a simulation writes nothing and is not kept. « Ouvrir » shows a report in the same recap, with the same bubbles. « Version
précédente » marks a run of the analytic before its last modification: its blocks may have changed.
Each analytic's card shows how it last ran. When the user asks why an analytic did nothing, or failed
overnight, read its history before running anything. A run reading « skipped: the previous run is still
in progress » did not happen: its trigger fired while the run before was still going — the interval is
shorter than a run takes. Suggest a longer interval, or a lighter analytic. (A builder that predates
this status shows it without a label, with that text.)

### Reading the canvas

- **What the save would refuse shows first.** « Simuler » checks the canvas as the save does: when it
  would be refused, « Simulation impossible » lists why, and each block concerned is marked « Refusé »
  in red — hover it, or open its parameters, for the reason. The mark leaves a block once it is edited.
- **An IF's branches are not boxes.** A block is in an IF's « then » because a link reaches it from
  the IF's TRUE output (FALSE for the « else »), and so is what follows it. With an IF inside another
  IF's branch, a builder that predates a fix of December 2026 can move a block of the inner branch
  into the outer one when that block also reads a block of the outer branch: on save the inner IF
  loses its « then », and its TRUE link is gone when the analytic is opened again. After saving such an
  analytic, check the inner IF's `thenWorkflow` in « Modifier JSON »; if the block moved, tell the user
  the builder needs updating. The module is not at fault: it runs nested branches as written.
- **A parameter given by a block** (`parameterInputs`): « Brancher », beside the parameter in the
  block's panel, puts a ◆ handle for it on the block, and the block that gives the value is wired
  there. A second click unplugs it. A node or a list of nodes cannot feed a parameter.
- **The resolver's output** (`worknodeResolver.outputRef`): on the resolver's canvas, right-click the
  block → « Sortie du resolver ». Saving asks for it when two blocks of the resolver are used by no
  other.
- **GET_NODES_BY_PATH is « Suivre un chemin ».** « Explorer » on its `path` writes the path a level at
  a time from the graph explorer. A chain of graph blocks (GET_NODE_CHILDREN, GET_NODE_CHILD,
  GET_NODE_PARENTS, FILTER_NODE), selected, becomes one « Suivre un chemin » by right-click →
  « Fusionner en chemin » (Ctrl+Z gives the chain back). After a run the block shows how many nodes
  each step kept: the first step at 0 is the line to fix.
- **The order of a block's inputs** is the order of its `inputs`. A right-click on a link shows
  « Entrée n° … », its place among the inputs of the block it enters, and moves it.
- **Port colours are types.** Each port is coloured by what it gives or takes — Nombre, Booléen, Texte,
  Nœud, Nœuds, Série temporelle (`SpinalDateValue[]`), Objet, Classeur Excel, Liste; a port that takes
  several types shows each colour. The legend, bottom left, lists the canvas's types; a port's tooltip
  names them. A link between two colours that do not fit is greyed out while drawn and refused.
- **After a run, « Pas à pas »** in the recap walks the blocks in the order they ran, for the work
  node chosen in the recap's list (« Premier nœud en erreur » jumps to the first that failed): each
  block marked on the canvas, with what it received from each input and what it gave, or its error.
  Read a failing analytic this way before changing it.
- **Macros, not copies.** To repeat a chain of blocks (one per tank, per meter), select it, right-click
  → « Enregistrer comme macro… », then « Macros » → « Insérer… » under an instance's name: the blocks
  come in with « Citerne 2 · Delta » refs (not `_COPY_COPY`), wired to the blocks chosen for the macro's
  inputs, grouped under that name. A macro is a builder shortcut: the analytic holds plain blocks, and
  changing the macro later does not change the copies already inserted. In a pasted JSON, give the
  repeated blocks such refs yourself.
- **« Contrôle de migration »** on the analyses page (builder and module 3.8.0 or later) lists the
  saved analytics that the save would now refuse, why, and the fix proposed; a banner says how many.
  « Appliquer la correction » changes the analytic in the builder only: the user checks it, then saves.

## Replaying the past (« Rejouer »)

« Rejouer », next to « Exécuter », runs the saved analytic at every time its CRON or interval triggers
would have fired over a past period, as if it were that time. GET_ENDPOINT_TIMESERIES windows,
GENERATE_TIMESTAMPS and GET_EXECUTION_REFERENCE_TIME follow that time, and PUSH_ENDPOINT_VALUE dates
its point at it. « Aperçu » writes nothing and lists the values; « Rattrapage » writes them, and
running it again over the same period overwrites the same points. Use it to catch up the runs an
analytic missed (before it was activated, while its organ was down), or to check it on past data
before activating it.

- **Replayable analytics read the past from history:** GET_ENDPOINT_TIMESERIES and the TIMESERIES_*
  blocks, ENDPOINT_NODE_CURRENT_VALUE (in a replay it reads the endpoint's history at the run's time),
  GET_EXECUTION_REFERENCE_TIME. GET_CURRENT_DATE, attributes and files give today's value to every
  past run. Each block's reference says what it does in a replay.
- **What never runs in a replay:** blocks that change the present or act outside (SET_*, CREATE_NODE,
  LINK_NODES, UNLINK_NODES, SHARE_VALUE, tickets, SEND_MAIL, SEND_WEBHOOK, ALERT_DEBOUNCE, PING, any
  HTTP call but a GET), nor what depends on them. SAVE_PREDICTIVE_MODEL runs in a catch-up only: a
  model learns from the past run after run.
- **History has a limit:** a point keeps only its "timeSeries maxDay" days (attribute, category
  « default »; 2 by default). Older points are not written, and the dialog says so.
- **COV triggers cannot be replayed:** they fire on changes, not on a schedule.
- **A catch-up writes to the building.** Start one only when the user asks, and suggest the preview
  first.

## Working from the browser only

Without the module's code at hand — for example in the Claude in Chrome side panel, next to the
builder — the method is the same, with these differences:

- **Check which module this BOS runs.** In « Construction de l'algorithme » (« Modifier » on the third
  step of an analytic), the bottom-left corner of the canvas reads « Module d'analyse <version> · <n>
  blocs ». The top of `reference/blocks.md` gives the version and number of blocks this skill
  describes. When they differ, the BOS does not have the same blocks: before using a block, find it in
  « Ajouter un bloc », and tell the user this skill should be updated. When the canvas shows no such
  line, the builder predates this check: look every block up the same way.
- **Paste the config** — into « Importer une analyse » for a new analytic, into « Modifier JSON »
  for an existing one (see « Loading it into the builder »). Both say under the text area when the
  JSON is wrong.
- **Groups on the canvas**: a card « Groupe · N blocs » stands for blocks folded together, for
  readability only — the analytic and its JSON are the same with or without it. « Déplier » (or a
  double-click on the card) shows its blocks; « Dissocier » removes the group and keeps the blocks.
- **Mouse and keys on the canvas** — « ? » lists them all (« Raccourcis du canevas »); they act only
  with the pointer or the focus on the canvas. A click on a block opens its parameters; Ctrl / Shift +
  click adds it to the selection, or takes it out. A right-drag selects the blocks of a rectangle. A
  right-click without dragging opens the builder's menu on a block, a link or the background. A
  double-click on the background adds a block there; on a block, renames it. While a link is drawn,
  the handles that cannot take it are greyed, and a refused link says why. Paste the JSON rather than
  drawing an analytic: use these to read it, and to fix a detail the user points at.
- **The save is the check**: `scripts/validate.cjs` needs the module, so it cannot run here. When the
  user has seen the analytic and asks to save, a refusal lists its reasons, by block, in a dialog.
- **The builder's messages** appear at the top right of the page. An older builder uses the browser's
  own dialog instead: the page then stops responding until someone presses OK — ask the user to.
- **You act with the user's login.** Saving (« Créer l'analyse », « Valider la modification »),
  « Exécuter », a « Rattrapage » in « Rejouer », deleting an analytic, activating it or assigning it
  an organ change the BOS: do them only when the user says so. « Simuler » and an « Aperçu » write
  nothing: use them to check your work.

## Writing to the building

SET_ATTRIBUTE, SET_ENDPOINT_VALUE, SET_NODE_INFO, CREATE_NODE, LINK_NODES, UNLINK_NODES, SHARE_VALUE,
CREATE_TICKET, MOVE_TICKET_TO_NEXT_STEP, INSERT_TIMESERIES, PUSH_ENDPOINT_VALUE, SAVE_EXCEL_TO_NODE,
SEND_MAIL, SEND_WEBHOOK and CURL_REQUEST (and their `_PARAM` forms) change the real building or reach
the outside. An analytic runs again at every trigger, on every work node, so:

- Say what will be written, and where, before the user saves.
- Make every write safe to repeat: CREATE_NODE and CREATE_TICKET have `ifExists`; setting the same
  value twice is harmless; a mail or a ticket per run is not — put it behind an IF.
- **Notify once, not at every run.** An IF on the condition alone sends a mail, a ticket or a webhook at
  every run while it holds. Put ALERT_DEBOUNCE between them: `[condition, node]` → true only when the
  alert is raised (after `raiseAfter` runs in a row), clears (`notifyOnClear`, after `clearAfter`), or
  as a reminder (`repeatEvery`); `cooldown` stops a flapping condition. Its state is kept per node in
  the attribute « Alertes analytiques » / `alertName` — one name per alert. ALERT_STATE, inside the IF,
  gives `event` ("raised", "cleared", "reminder") and `since` for the message. SEND_WEBHOOK posts
  `{"text": message}` to a Teams / Slack / Mattermost / Google Chat webhook (or JSON to any service);
  ask the user for the URL, which is a secret kept in the analytic. See
  `reference/examples/room-overheat-alert-once.json`.
- **Moving a node into another group.** LINK_NODES adds a link and keeps the others: unlike the BOS
  group panel, it does not take an element out of the group it was in. Follow it with UNLINK_NODES —
  `parent`: the groups it must leave (every group of the category: GET_NODE_CHILDREN of the category,
  regex `^hasGroup$`), `child`: the element, `keep`: the new group. Always wire `keep`: without it the
  element leaves its new group too — or, unlinked before the link, is unlinked and linked again at
  every run.

## Predictive maintenance

The « Maintenance prédictive » blocks (`reference/blocks/PREDICTIVE.md`) tell what the history of a
measure says about what comes next. Pick the pattern that fits the question:

- **"How long before it reaches a limit?"** (a filter clogging, a counter reaching its service
  interval): GET_ENDPOINT_TIMESERIES over weeks → TIMESERIES_RESAMPLE `1d` → TIMESERIES_TIME_TO_THRESHOLD
  → LESS_THAN → IF. A measure that means something only while a machine runs (a filter's pressure
  drop reads a few Pa when its fan stops at night) goes through TIMESERIES_FILTER_RANGE first, or the
  daily mean breaks the trend. The endpoint must keep that much history (its `default / timeSeries
  maxDay` attribute, 2 days unless set): say so to the user. Example: `filter-clogging-forecast.json`.
- **"Is it behaving unusually?"** for a measure with a daily or weekly rhythm: a learned baseline. One
  analytic learns every night (LOAD_PREDICTIVE_MODEL → LEARN_BASELINE → SAVE_PREDICTIVE_MODEL), another
  scores every 15 minutes (LOAD_PREDICTIVE_MODEL → MODEL_ANOMALY_SCORE → ABS → GREATER_THAN). Examples:
  `endpoint-normal-behaviour-learn.json`, `endpoint-anomaly-detect.json`. Without a rhythm, or before
  a model exists, TIMESERIES_ANOMALY_SCORE compares the last hour with the rest of its window.
- **"Does it take more than it should?"** (power for a speed, a load, a weather): LEARN_REGRESSION with
  the target first, then the measures that explain it; MODEL_ANOMALY_SCORE with the same measures in
  the same order. Example: `fan-expected-power.json`.

A model is kept in an attribute (`label` names it): use the same `label` to load and save it, one per
measure or per model. A score is 0 until the model has learned enough (2 to 3 weeks with
`hourOfWeek` at 15 minutes): tell the user. Learning takes only what it has not learned yet, so a
learning analytic may read an overlapping window (the last 2 days, every night).

**A building that already has history learns it at once:** after saving the learning analytic,
« Rejouer » → « Rattrapage » over the past (from the first day the endpoints keep) runs it night after
night and saves the model at each run (SAVE_PREDICTIVE_MODEL runs in a catch-up, not in a preview).
The same goes for an IPMVP baseline and its ledger: a year of baseline in one catch-up. What the
catch-up does not write (attributes) the next nightly run writes.

## Energy savings (IPMVP)

The « Énergie et économies (IPMVP) » blocks (`reference/blocks/ENERGY.md`) measure and verify savings:
a **baseline** learned over a reference period (energy ≈ a + b·degree-days + c·working day…), the
**adjusted baseline** it gives for the reporting period's conditions, and the **avoided energy** =
adjusted baseline − measured.

- **Ask first**: which meter (the building's main meter: option C; a sub-meter of the equipment improved:
  option B), the baseline period (`baselineStart`, `baselineEnd` — usually a year before the works), the
  reporting period (from `baselineEnd` by default), the variables (an outdoor temperature endpoint for
  degree-days, the working days, a production…), and whether the meter is an index or a power. Option A
  (one parameter measured, the others agreed) needs no baseline: number blocks.
- **One point per interval.** Compute the energy (TIMESERIES_CONSUMPTION), the degree-days
  (TIMESERIES_DEGREE_DAYS) and the working days (TIMESERIES_DAY_TYPE, on the energy series) with the
  baseline's `interval`, and wire them in the same order to IPMVP_LEARN_BASELINE, IPMVP_TRACK_SAVINGS and
  IPMVP_ADJUSTED_BASELINE. Read the endpoints with `includeValueAtBegin`: partial days are left out and
  come whole at the next run.
- **Every night, daily**: LOAD_PREDICTIVE_MODEL → IPMVP_LEARN_BASELINE → SAVE_PREDICTIVE_MODEL, and
  LOAD_PREDICTIVE_MODEL (the ledger) → IPMVP_TRACK_SAVINGS → SAVE_PREDICTIVE_MODEL, from the last 2 days.
  A monthly baseline needs whole months in the window (35 days, from endpoints that keep them).
- **Report**: IPMVP_SAVINGS on the ledger (`result`: savings, percent, uncertaintyPercent…; `range`: all,
  previousMonth…), IPMVP_BASELINE_STATISTICS → GET_PROPERTY for R², CV(RMSE), `valid`. Gate the writes on
  IPMVP_SAVINGS `intervals` > 0: before the reporting period the ledger is empty.
- Examples: `ipmvp-baseline-and-savings-track.json` and `ipmvp-savings-report.json`. Tell the user the
  baseline is valid only once its period is over and IPMVP_BASELINE_STATISTICS says `valid`.

## Mistakes to avoid

- **A block that expects one node, given a list.** Check the input types in the reference:
  `SpinalNode` is one node, `SpinalNode[]` a list. Use FIRST_NODE / FIND_NODE to take one, FOREACH to
  work on each. Saving refuses the wire, naming the input and both types.
- **An input left out.** A block's required inputs must all be wired, in their order: SET_ATTRIBUTE
  takes `[node, value]`, not the value alone. Saving refuses a block with a required input missing.
- **A lookup that finds nothing.** FIND_NODE, GET_NODE_CHILD and GET_NODE_PARENT fail when nothing
  matches. To skip what is missing, set `"ifNotFound": "null"` and test the result with EXISTS inside a
  FILTER — see `reference/examples/floor-average-temperature.json`.
- **A chain of children blocks.** To reach a node several levels down (floor → room → equipment →
  endpoint), use one GET_NODES_BY_PATH, one step per line with its filters, rather than a chain of
  GET_NODE_CHILDREN / GET_NODE_CHILD / FILTER_NODE. It loads no more than the chain, and filters at each
  level before going down. Avoid FIND_IN_CONTEXT when the path is known: it loads everything under
  its start. The reference marks such blocks **Costly** (the catalog's `cost`), with the block to use
  instead.
- **Loose regexes.** `regex` on GET_NODE_CHILDREN matches the relation name and `regexFilter` matches a
  property: `"hasGeographicRoom"` also matches `groupHasGeographicRoom`. Anchor them: `"^hasGeographicRoom$"`.
  A regex that does not compile is refused on save, naming the parameter (`invalid "regexFilter" /(/: …`).
  A property holding a number or a boolean is matched by its text: `"^2$"` matches a `level` of 2.
- **Resolver with two ends.** The work nodes are the output of the resolver's last block — the one no
  other block uses. It must be single and return a node or a list of nodes: a resolver with two such
  blocks is refused on save, unless `worknodeResolver.outputRef` names the one to use.
- **Attributes are text.** GET_ATTRIBUTE returns `"21.5"`, not 21.5. The number and comparison blocks
  accept numeric text, so no conversion is needed before them.
- **Averaging a list.** The number blocks (SUM_NUMBERS, AVERAGE_NUMBERS, MIN_NUMBERS, …) take a list
  from one wire — typically the output of a FOREACH.
- **Guessing a parameter name.** Names are exact and case-sensitive (`categoryName`, `regexFilter`);
  the validator suggests the right one.
