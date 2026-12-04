# spinal-model-analysis
Describe and register the models necessary for the whole analysis stack

## Architecture

To get a deeper understanding of how the Analysis module works, refer to the following schematics:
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
the builder's « Rejouer » button, next to « Simuler », drives it.
